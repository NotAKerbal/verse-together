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

const FENCED_CODE = /^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:\n {0,3}\1[^\n]*|$)/gm;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;
const WIKI_LINK = /\[\[([^\[\]\n|]+)(?:\|[^\[\]\n]*)?\]\]/g;
const HASHTAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const MARKDOWN_LINK = /\[([^\]\n]*)\]\(<?(\/browse\/[^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const BROWSE_HREF = /^\/browse\/([^/?#]+)\/([^/?#]+)\/(\d+)(?:\?[^#]*)?(?:#v-([1-9]\d*))?$/;
const MAX_TAG_LENGTH = 64;
const MAX_LINK_LENGTH = 200;

export function wikiLinkKey(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function withoutCode(markdown: string): string {
  return markdown.replace(FENCED_CODE, "\n").replace(INLINE_CODE, " ");
}

export function noteWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const match of withoutCode(markdown).matchAll(WIKI_LINK)) {
    const target = match[1].trim().replace(/\s+/g, " ");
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

function refsFromBrowseLink(href: string, label: string): NoteVerseRef[] {
  const match = BROWSE_HREF.exec(href);
  if (!match) return [];
  const chapter = Number(match[3]);
  if (!Number.isSafeInteger(chapter) || chapter < 1) return [];
  const volume = normalizeScriptureVolume(decodeURIComponent(match[1]).toLowerCase());
  const book = decodeURIComponent(match[2]).toLowerCase();
  const base = { volume, book, chapter, label: label.trim(), href };
  if (!match[4]) return [{ ...base, verseStart: null, verseEnd: null }];
  const first = Number(match[4]);
  const spec = /(\d+):([\d\s,–—-]+)$/.exec(label.trim());
  const verses = spec && Number(spec[1]) === chapter ? parseVerseSpec(spec[2], 999) : null;
  if (verses?.[0] !== first) return [{ ...base, verseStart: first, verseEnd: first }];
  return groupVerseRuns(verses).map(({ start, end }) => ({ ...base, verseStart: start, verseEnd: end }));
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
