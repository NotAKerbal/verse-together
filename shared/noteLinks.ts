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
const QUOTE_MARKER = /^ {0,3}>\s?/;
const LIST_MARKER = /^( {0,3}(?:[-*+]|\d{1,9}[.)]) {1,4})(?=\S)/;
const INLINE_CODE = /(`+)[\s\S]*?\1/g;
const WIKI_LINK = /\[\[([^\[\]\n|]+)(?:\|[^\[\]\n]*)?\]\]/g;
const HASHTAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const MARKDOWN_LINK = /\[([^\]\n]*)\]\(<?(\/browse\/[^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const ESCAPED_CHARACTER = /\\([!-/:-@[-`{-~])/g;
const PRIVATE_USE_START = 0xe000;
const PRIVATE_USE_BLOCKS = 50;
const PRIVATE_USE_BLOCK = 128;
const BROWSE_HREF = /^(\/browse\/([^/?#]+)\/([^/?#]+)\/(\d+)(?:\?[^#]*)?)(?:#v-([1-9]\d*))?$/;
const MAX_TAG_LENGTH = 64;
export const MAX_LINK_LENGTH = 1000;
export const MAX_INDEX_ENTRIES = 500;
export function wikiTitleKey(title: string): string {
  return title.replace(/[*_`~]+/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function quoteDepth(line: string): { depth: number; rest: string } {
  let depth = 0;
  let rest = line;
  for (let match = QUOTE_MARKER.exec(rest); match; match = QUOTE_MARKER.exec(rest)) {
    depth += 1;
    rest = rest.slice(match[0].length);
  }
  return { depth, rest };
}

function stripQuotes(line: string, levels: number): string {
  let rest = line;
  for (let level = 0; level < levels; level++) {
    const match = QUOTE_MARKER.exec(rest);
    if (!match) break;
    rest = rest.slice(match[0].length);
  }
  return rest;
}

function indentOf(text: string): number {
  return /^ */.exec(text)?.[0].length ?? 0;
}

export function withoutCode(markdown: string): string {
  let fence: { char: string; length: number; depth: number; indent: number } | null = null;
  const kept = markdown.split(/\r?\n/).map((line) => {
    const { depth, rest } = quoteDepth(line);
    if (fence && depth < fence.depth) fence = null;
    if (fence && fence.indent > 0 && rest.trim() && indentOf(rest) < fence.indent) fence = null;
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
      if (close.test(stripQuotes(line, fence.depth).slice(Math.min(fence.indent, indentOf(stripQuotes(line, fence.depth)))))) fence = null;
      return "";
    }
    const item = LIST_MARKER.exec(rest);
    const content = item ? rest.slice(item[1].length) : rest;
    const open = FENCE_OPEN.exec(content);
    if (open && !(open[1][0] === "`" && content.slice(open[0].length).includes("`"))) {
      fence = { char: open[1][0], length: open[1].length, depth, indent: item ? item[1].length : 0 };
      return "";
    }
    return line;
  });
  return kept.join("\n").replace(INLINE_CODE, " ");
}

type IndexableText = { text: string; unescape: (value: string) => string };

function heldEscapeBase(markdown: string): number | null {
  const used = new Set<number>();
  for (const character of markdown) {
    const code = character.codePointAt(0)!;
    const block = Math.floor((code - PRIVATE_USE_START) / PRIVATE_USE_BLOCK);
    if (block >= 0 && block < PRIVATE_USE_BLOCKS) used.add(block);
  }
  for (let block = 0; block < PRIVATE_USE_BLOCKS; block++) {
    if (!used.has(block)) return PRIVATE_USE_START + block * PRIVATE_USE_BLOCK;
  }
  return null;
}

function indexableText(markdown: string): IndexableText {
  const base = heldEscapeBase(markdown);
  if (base === null) return { text: withoutCode(markdown), unescape: wikiLinkTarget };
  const held = markdown.replace(ESCAPED_CHARACTER, (_, character: string) => String.fromCharCode(base + character.charCodeAt(0)));
  const first = base + 0x21;
  const last = base + 0x7e;
  return {
    text: withoutCode(held),
    unescape: (value) =>
      Array.from(value, (character) => {
        const code = character.charCodeAt(0);
        return code >= first && code <= last ? String.fromCharCode(code - base) : character;
      }).join(""),
  };
}

export function wikiLinkTarget(raw: string): string {
  return raw.replace(ESCAPED_CHARACTER, "$1").trim();
}

export function noteWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  const { text, unescape } = indexableText(markdown);
  for (const match of text.matchAll(WIKI_LINK)) {
    const target = unescape(match[1]).trim();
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

export function noteHashtags(markdown: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of indexableText(markdown).text.matchAll(HASHTAG)) {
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
  const { text, unescape } = indexableText(markdown);
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    refsFromBrowseLink(unescape(match[2]), unescape(match[1])).forEach(add);
  }
  return refs;
}

export function noteLinkIndex(markdown: string, source?: ScriptureSource | null, tags: readonly string[] = []): NoteLinkIndex {
  const allTags = [...tags.map(normalizeTag).filter(Boolean), ...noteHashtags(markdown)];
  return {
    verses: noteVerseRefs(markdown, source).slice(0, MAX_INDEX_ENTRIES),
    links: noteWikiLinks(markdown).slice(0, MAX_INDEX_ENTRIES),
    tags: Array.from(new Set(allTags)).slice(0, MAX_INDEX_ENTRIES),
  };
}
