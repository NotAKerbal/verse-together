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

type ScriptureSource = {
  kind: string;
  label: string;
  href: string;
  volume?: string;
  book?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
};

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const QUOTE_PREFIX = /^(?: {0,3}>\s?)+/;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;
const WIKI_LINK = /\[\[([^\[\]\n|]+)(?:\|[^\[\]\n]*)?\]\]/g;
const HASHTAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const MARKDOWN_LINK = /\[([^\]\n]*)\]\(<?(\/browse\/[^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const BROWSE_HREF = /^(\/browse\/([^/?#]+)\/([^/?#]+)\/(\d+)(?:\?[^#]*)?)(?:#v-([1-9]\d*))?$/;
const MAX_TAG_LENGTH = 64;
const MAX_LINK_LENGTH = 200;
export const WIKI_TITLE_MAX = 120;

export function wikiTitleKey(title: string): string {
  return title.replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function wikiLinkKey(title: string): string {
  const plain = title.replace(/[*_`~]+/g, "").trim().replace(/…$/, "");
  return plain.slice(0, WIKI_TITLE_MAX).replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export function withoutCode(markdown: string): string {
  let fence: { char: string; length: number; quoted: boolean } | null = null;
  const kept = markdown.split(/\r?\n/).map((line) => {
    const quoted = QUOTE_PREFIX.test(line);
    if (fence && fence.quoted && !quoted) fence = null;
    const content = quoted ? line.replace(QUOTE_PREFIX, "") : line;
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
      if ((fence.quoted ? content : line).match(close)) fence = null;
      return "";
    }
    const open = FENCE_OPEN.exec(content);
    if (open && !(open[1][0] === "`" && content.slice(open[0].length).includes("`"))) {
      fence = { char: open[1][0], length: open[1].length, quoted };
      return "";
    }
    return line;
  });
  return kept.join("\n").replace(INLINE_CODE, " ");
}

export function noteWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const match of withoutCode(markdown).matchAll(WIKI_LINK)) {
    const target = match[1].trim();
    const key = wikiLinkKey(target);
    if (!key || target.length > MAX_LINK_LENGTH || seen.has(key)) continue;
    seen.add(key);
    links.push(target);
  }
  return links;
}

export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").toLocaleLowerCase();
}

export function noteHashtags(markdown: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of withoutCode(markdown).matchAll(HASHTAG)) {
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

export function noteVerseRefs(markdown: string, source?: ScriptureSource | null): NoteVerseRef[] {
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
  for (const match of withoutCode(markdown).matchAll(MARKDOWN_LINK)) {
    refsFromBrowseLink(match[2], match[1]).forEach(add);
  }
  return refs;
}

export function noteLinkIndex(markdown: string, source?: ScriptureSource | null, tags: readonly string[] = []): NoteLinkIndex {
  const allTags = [...tags.map(normalizeTag).filter(Boolean), ...noteHashtags(markdown)];
  return {
    verses: noteVerseRefs(markdown, source),
    links: noteWikiLinks(markdown),
    tags: Array.from(new Set(allTags)),
  };
}
