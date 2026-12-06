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
const WIKI_LINK = /\[\[([^\[\]\n|]+)(\|[^\[\]\n]*)?\]\]/g;
const HASHTAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const MARKDOWN_LINK = /\[([^\]\n]*)\]\(<?(\/browse\/[^)\s>]+)>?(?:\s+"[^"]*")?\)/g;
const ESCAPED_CHARACTER = /\\([!-/:-@[-`{-~])/g;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const MASKED = "\u0000";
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

function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function maskFences(markdown: string): string {
  let fence: { char: string; length: number; depth: number; indent: number } | null = null;
  const kept = markdown.split("\n").map((raw) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const { depth, rest } = quoteDepth(line);
    if (fence && depth < fence.depth) fence = null;
    if (fence && fence.indent > 0 && rest.trim() && indentOf(rest) < fence.indent) fence = null;
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
      if (close.test(stripQuotes(line, fence.depth).slice(Math.min(fence.indent, indentOf(stripQuotes(line, fence.depth)))))) fence = null;
      return blank(raw);
    }
    const item = LIST_MARKER.exec(rest);
    const content = item ? rest.slice(item[1].length) : rest;
    const open = FENCE_OPEN.exec(content);
    if (open && !(open[1][0] === "`" && content.slice(open[0].length).includes("`"))) {
      fence = { char: open[1][0], length: open[1].length, depth, indent: item ? item[1].length : 0 };
      return blank(raw);
    }
    return raw;
  });
  return kept.join("\n");
}

function backtickRuns(text: string): Map<number, number[]> {
  const runs = new Map<number, number[]>();
  for (let index = 0; index < text.length; ) {
    if (text[index] !== "`") {
      index += 1;
      continue;
    }
    let length = 1;
    while (text[index + length] === "`") length += 1;
    const starts = runs.get(length);
    if (starts) starts.push(index);
    else runs.set(length, [index]);
    index += length;
  }
  return runs;
}

function firstAfter(starts: number[] | undefined, after: number): number {
  if (!starts) return -1;
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (starts[middle] < after) low = middle + 1;
    else high = middle;
  }
  return low < starts.length ? starts[low] : -1;
}

const BLOCK_START = /^\s*(?:#{1,6}(?:\s|$)|[-*+]\s|\d{1,9}[.)]\s|(?:[-*_]\s*){3,}$)/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
const QUOTED = /^ {0,3}>/;

function blockBreaks(text: string): number[] {
  const breaks: number[] = [];
  const lines = text.split("\n");
  let offset = 0;
  for (let index = 0; index < lines.length - 1; index++) {
    offset += lines[index].length;
    const next = lines[index + 1];
    const quoteStarts = QUOTED.test(next) && !QUOTED.test(lines[index]);
    const quoteEnds = QUOTED.test(lines[index]) && !QUOTED.test(next);
    const inner = stripQuotes(next, quoteDepth(next).depth);
    if (!inner.trim() || quoteStarts || quoteEnds || BLOCK_START.test(inner) || HEADING.test(stripQuotes(lines[index], quoteDepth(lines[index]).depth))) {
      breaks.push(offset);
    }
    offset += 1;
  }
  return breaks;
}

export function maskMarkdown(markdown: string, options: { code?: boolean } = {}): string {
  const code = options.code ?? true;
  const text = code ? maskFences(markdown) : markdown;
  const runs = code ? backtickRuns(text) : new Map<number, number[]>();
  const breaks = code ? blockBreaks(text) : [];
  const out: string[] = [];
  for (let index = 0; index < text.length; ) {
    const character = text[index];
    if (character === "\\" && index + 1 < text.length && ESCAPABLE.test(text[index + 1])) {
      out.push(MASKED, MASKED);
      index += 2;
      continue;
    }
    if (code && character === "`") {
      let length = 1;
      while (text[index + length] === "`") length += 1;
      const close = firstAfter(runs.get(length), index + length);
      const blockEnd = firstAfter(breaks, index);
      if (close !== -1 && (blockEnd === -1 || close < blockEnd)) {
        out.push(blank(text.slice(index, close + length)));
        index = close + length;
        continue;
      }
      out.push(text.slice(index, index + length));
      index += length;
      continue;
    }
    out.push(character);
    index += 1;
  }
  return out.join("");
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

export function noteWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const { target } of wikiLinkMatches(maskMarkdown(markdown), markdown)) {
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
  for (const match of maskMarkdown(markdown).matchAll(HASHTAG)) {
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
  for (const match of maskMarkdown(markdown).matchAll(MARKDOWN_LINK)) {
    const start = match.index ?? 0;
    const labelStart = start + 1;
    const hrefStart = labelStart + match[1].length + 2 + (match[0][match[1].length + 3] === "<" ? 1 : 0);
    const label = unescapeMarkdown(markdown.slice(labelStart, labelStart + match[1].length));
    refsFromBrowseLink(unescapeMarkdown(markdown.slice(hrefStart, hrefStart + match[2].length)), label).forEach(add);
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
