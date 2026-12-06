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
  const end = offset + text.length;
  const parts: string[] = [];
  let kept = offset;
  syntax.iterate({
    from: offset,
    to: end,
    enter: (node) => {
      if (!/Code/.test(node.name)) return;
      const from = Math.max(node.from, kept);
      const to = Math.min(node.to, end);
      if (to > from) {
        parts.push(text.slice(kept - offset, from - offset), text.slice(from - offset, to - offset).replace(/[^\n]/g, " "));
        kept = to;
      }
      return false;
    },
  });
  parts.push(text.slice(kept - offset));
  return maskEscapes(parts.join(""));
}

export function maskEscapes(text: string): string {
  return text.replace(ESCAPED_CHARACTER, MASKED + MASKED);
}

export function unescapeMarkdown(raw: string): string {
  return raw.replace(ESCAPED_CHARACTER, "$1");
}

export function wikiLinkTarget(raw: string): string {
  return unescapeMarkdown(raw).trim();
}

export type WikiLinkMatch = { start: number; end: number; targetEnd: number; target: string; hasAlias: boolean };

export function* wikiLinkMatches(masked: string, original: string): Generator<WikiLinkMatch> {
  for (const match of masked.matchAll(WIKI_LINK)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const targetEnd = start + 2 + match[1].length;
    const alias = match[2] ? original.slice(targetEnd + 1, end - 2) : "";
    yield { start, end, targetEnd, target: wikiLinkTarget(original.slice(start + 2, targetEnd)), hasAlias: alias.trim() !== "" };
  }
}

export function wikiLinksIn(markdown: string, masked: string, limit = Infinity): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const { target } of wikiLinkMatches(masked, markdown)) {
    if (links.length >= limit) break;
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

export function hashtagsIn(masked: string, limit = Infinity): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of masked.matchAll(HASHTAG)) {
    if (tags.length >= limit) break;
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
  const allTags = [...tags.map(normalizeTag).filter(Boolean), ...hashtagsIn(masked, MAX_INDEX_ENTRIES)];
  return {
    verses: verseRefsIn(markdown, masked, source).slice(0, MAX_INDEX_ENTRIES),
    links: wikiLinksIn(markdown, masked, MAX_INDEX_ENTRIES),
    tags: Array.from(new Set(allTags)).slice(0, MAX_INDEX_ENTRIES),
  };
}
