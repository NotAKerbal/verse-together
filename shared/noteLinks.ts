import { groupVerseRuns, parseVerseSpec } from "./passageShare";
import { normalizeScriptureVolume } from "./scriptureVolumes";

export type NoteVerseRef = {
  volume: string;
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
  label: string;
  href: string;
};

export type NoteLinkIndex = {
  verses: NoteVerseRef[];
  links: string[];
  tags: string[];
};

export type ScriptureSource = {
  kind: string;
  label: string;
  href: string;
  volume?: string;
  book?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
};

const WIKI_LINK = /\[\[([^\[\]\n|]+)(\|[^\[\]\n]*)?\]\]/g;
const HASHTAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const MARKDOWN_LINK = /\[([^\]\n]*)\]\(<?(\/browse\/[^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const ESCAPED_CHARACTER = /\\([!-/:-@[-`{-~])/g;
const MASKED = "\u0000";
const BROWSE_HREF = /^(\/browse\/([^/?#]+)\/([^/?#]+)\/(\d+)(?:\?[^#]*)?)(?:#v-([1-9]\d*))?$/;
const MAX_TAG_LENGTH = 64;
export const MAX_LINK_LENGTH = 1000;
export const MAX_INDEX_ENTRIES = 500;
export function wikiTitleKey(title: string): string {
  return title.replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

type SyntaxNodeRef = { name: string; from: number; to: number };
export type MarkdownSyntax = {
  iterate(spec: { from?: number; to?: number; enter: (node: SyntaxNodeRef) => boolean | void }): void;
};

export function maskWithSyntax(text: string, offset: number, syntax: MarkdownSyntax): string {
  const characters = text.split("");
  const set = (position: number, value: string) => {
    const index = position - offset;
    if (index >= 0 && index < characters.length && characters[index] !== "\n") characters[index] = value;
  };
  syntax.iterate({
    from: offset,
    to: offset + text.length,
    enter: (node) => {
      if (/Code/.test(node.name)) {
        for (let position = node.from; position < node.to; position++) set(position, " ");
        return false;
      }
      if (node.name === "Escape") {
        for (let position = node.from; position < node.to; position++) set(position, MASKED);
        return false;
      }
    },
  });
  return characters.join("");
}

export function unescapeMarkdown(raw: string): string {
  return raw.replace(ESCAPED_CHARACTER, "$1");
}

export function wikiLinkTarget(raw: string): string {
  return unescapeMarkdown(raw).trim();
}

export type WikiLinkMatch = { start: number; end: number; targetEnd: number; target: string; hasAlias: boolean };

export function wikiLinkMatches(masked: string, original: string): WikiLinkMatch[] {
  return Array.from(masked.matchAll(WIKI_LINK), (match) => {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const targetEnd = start + 2 + match[1].length;
    const alias = match[2] ? original.slice(targetEnd + 1, end - 2) : "";
    return { start, end, targetEnd, target: wikiLinkTarget(original.slice(start + 2, targetEnd)), hasAlias: alias.trim() !== "" };
  });
}

export function wikiLinksIn(markdown: string, masked: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const { target } of wikiLinkMatches(masked, markdown)) {
    const key = wikiTitleKey(target);
    if (!key || target.length > MAX_LINK_LENGTH || seen.has(key)) continue;
    seen.add(key);
    links.push(target);
  }
  return links;
}

export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").toLocaleLowerCase();
}

export function hashtagsIn(masked: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of masked.matchAll(HASHTAG)) {
    const tag = normalizeTag(match[2]).replace(/[/-]+$/, "");
    if (!tag || tag.length > MAX_TAG_LENGTH || !/\p{L}/u.test(tag) || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

function verseRefKey(ref: NoteVerseRef): string {
  return [ref.volume, ref.book, ref.chapter, ref.verseStart ?? "", ref.verseEnd ?? ""].join("|");
}

function decoded(segment: string): string | null {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return null;
  }
}

function refsFromBrowseLink(href: string, label: string): NoteVerseRef[] {
  const match = BROWSE_HREF.exec(href);
  if (!match) return [];
  const chapter = Number(match[4]);
  const volume = decoded(match[2]);
  const book = decoded(match[3]);
  if (!Number.isSafeInteger(chapter) || chapter < 1 || !volume || !book) return [];
  const base = { volume: normalizeScriptureVolume(volume), book, chapter, label: label.trim() };
  if (!match[5]) return [{ ...base, href, verseStart: null, verseEnd: null }];
  const first = Number(match[5]);
  const spec = /(\d+):([\d\s,–—-]+)$/.exec(label.trim());
  const verses = spec && Number(spec[1]) === chapter ? parseVerseSpec(spec[2], 999) : null;
  if (verses?.[0] !== first) return [{ ...base, href, verseStart: first, verseEnd: first }];
  return groupVerseRuns(verses).map(({ start, end }) => ({
    ...base,
    href: `${match[1]}#v-${start}`,
    verseStart: start,
    verseEnd: end,
  }));
}

function refFromSource(source: ScriptureSource | null | undefined): NoteVerseRef | null {
  if (!source || source.kind !== "scripture") return null;
  if (source.volume && source.book && source.chapter) {
    return {
      volume: normalizeScriptureVolume(source.volume.toLowerCase()),
      book: source.book.toLowerCase(),
      chapter: source.chapter,
      verseStart: source.verseStart ?? null,
      verseEnd: source.verseEnd ?? source.verseStart ?? null,
      label: source.label,
      href: source.href,
    };
  }
  return refsFromBrowseLink(source.href, source.label)[0] ?? null;
}

export function verseRefsIn(markdown: string, masked: string, source?: ScriptureSource | null): NoteVerseRef[] {
  const refs: NoteVerseRef[] = [];
  const seen = new Set<string>();
  const add = (ref: NoteVerseRef) => {
    const key = verseRefKey(ref);
    if (seen.has(key)) return;
    seen.add(key);
    refs.push(ref);
  };
  const fromSource = refFromSource(source);
  if (fromSource) add(fromSource);
  for (const match of masked.matchAll(MARKDOWN_LINK)) {
    const start = match.index ?? 0;
    const labelStart = start + 1;
    const hrefStart = labelStart + match[1].length + 2 + (match[0][match[1].length + 3] === "<" ? 1 : 0);
    const label = unescapeMarkdown(markdown.slice(labelStart, labelStart + match[1].length));
    refsFromBrowseLink(unescapeMarkdown(markdown.slice(hrefStart, hrefStart + match[2].length)), label).forEach(add);
  }
  return refs;
}

export function linkIndexIn(
  markdown: string,
  masked: string,
  source?: ScriptureSource | null,
  tags: readonly string[] = []
): NoteLinkIndex {
  const allTags = [...tags.map(normalizeTag).filter(Boolean), ...hashtagsIn(masked)];
  return {
    verses: verseRefsIn(markdown, masked, source).slice(0, MAX_INDEX_ENTRIES),
    links: wikiLinksIn(markdown, masked).slice(0, MAX_INDEX_ENTRIES),
    tags: Array.from(new Set(allTags)).slice(0, MAX_INDEX_ENTRIES),
  };
}
