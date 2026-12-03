import { decodeFragment, parseScriptureAnchor } from "./cfmAnchors.ts";
import { exactReference, findBookBySlug, findChurchBook } from "./cfmScriptures.mjs";
import { normalizeScriptureVolume, toScriptureVolumeUrlSlug } from "./scriptureVolumes.ts";

export type PassageTarget = {
  volume: string;
  book: string;
  label: string;
  chapter: number;
  first?: number;
  last?: number;
};

export type PassageVerse = { verse: number; text: string };

const MAX_VERSE = 199;

const isVerse = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_VERSE;

export function passageTarget(volume: string, book: string, chapter: number, first?: number, last?: number): PassageTarget | null {
  const found = findBookBySlug(book);
  if (!found) return null;
  const canonical = found.canonicalVolume;
  if (normalizeScriptureVolume(volume) !== canonical) return null;
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > found.chapters) return null;
  const target: PassageTarget = { volume: canonical, book: found.slug, label: found.name, chapter };
  if (first == null) return last == null ? target : null;
  const end = last ?? first;
  if (!isVerse(first) || !isVerse(end) || end < first) return null;
  return { ...target, first, last: end };
}

const BROWSE = /^\/browse\/([a-z]+)\/([a-z0-9]+)\/(\d{1,3})(?:#v-(\d{1,3}))?$/;
const SHARE = /^\/share\/([a-z]+)\/([a-z0-9]+)\/(\d{1,3})\/(\d{1,3})(?:-(\d{1,3}))?$/;

type VerseRange = { first: number; last: number };

const CHURCH_HOSTS = new Set(["www.churchofjesuschrist.org", "churchofjesuschrist.org"]);
const N = "[1-9]\\d{0,2}";
const CHURCH = new RegExp(
  `^https://([a-z.]+)/study/scriptures/([a-z]+(?:-[a-z]+)*)/([a-z0-9]+(?:-[a-z0-9]+)*)/(${N})(?:\\.(${N})(?:-(${N}))?)?(?:\\?([^#]*))?(?:#(.*))?$`
);
const CHURCH_ID = new RegExp(`^p(${N})(?:-p(${N}))?$`);
const CHURCH_ANCHOR = new RegExp(`^p(${N})$`);

function labelReference(label: string) {
  const text = label.replace(/\s+/g, " ").trim();
  const noted = /^(.*\S) \([^()\d]*\)$/.exec(text);
  return exactReference(noted ? noted[1] : text);
}

const verseRange = (first: string, last?: string): VerseRange | null => {
  const range = { first: Number(first), last: Number(last ?? first) };
  return range.last >= range.first ? range : null;
};
const sameRange = (a: VerseRange, b: VerseRange) => a.first === b.first && a.last === b.last;

function churchQuery(query: string | undefined): { id?: string } | null {
  if (query == null) return {};
  const found: { lang?: string; id?: string } = {};
  for (const part of query.split("&")) {
    const pair = /^(lang|id)=([^=]*)$/.exec(part);
    if (!pair) return null;
    const key = pair[1] as "lang" | "id";
    if (found[key] != null) return null;
    found[key] = pair[2];
  }
  if (found.lang != null && found.lang !== "eng") return null;
  return { id: found.id };
}

function churchPassage(href: string, label: string | null): PassageTarget | null {
  const m = CHURCH.exec(href);
  if (!m || !CHURCH_HOSTS.has(m[1])) return null;
  const book = findChurchBook(m[2], m[3]);
  if (!book) return null;
  const chapter = Number(m[4]);
  const query = churchQuery(m[7]);
  if (!query) return null;
  let inPath: VerseRange | null = null;
  if (m[5] != null) {
    inPath = verseRange(m[5], m[6]);
    if (!inPath) return null;
  }
  let inId: VerseRange | null = null;
  if (query.id != null) {
    const id = CHURCH_ID.exec(query.id);
    inId = id ? verseRange(id[1], id[2]) : null;
    if (!inId) return null;
  }
  let anchor: number | null = null;
  if (m[8] != null) {
    const fragment = CHURCH_ANCHOR.exec(m[8]);
    if (!fragment) return null;
    anchor = Number(fragment[1]);
  }
  if (inPath && inId && !sameRange(inPath, inId)) return null;
  const explicit = inPath ?? inId;
  if (explicit && anchor != null && anchor !== explicit.first) return null;
  let selection: VerseRange | null = explicit ?? (anchor != null ? { first: anchor, last: anchor } : null);
  const named = label == null ? null : labelReference(label);
  if (named) {
    if (!named.valid || named.book.slug !== book.slug || named.chapter !== chapter) return null;
    if (named.first != null) {
      const fromLabel = { first: named.first, last: named.last ?? named.first };
      if (explicit ? !sameRange(explicit, fromLabel) : anchor != null && anchor !== fromLabel.first) return null;
      selection = fromLabel;
    }
  }
  return passageTarget(book.canonicalVolume, book.slug, chapter, selection?.first, selection?.last);
}

export function passageFromLink(
  href: string | null,
  rangeEnd: string | null,
  guideBook?: { slug: string; volume: string },
  label: string | null = null
): PassageTarget | null {
  if (!href) return null;
  if (rangeEnd != null && !/^\d{1,3}$/.test(rangeEnd)) return null;
  if (href.startsWith("https:")) return rangeEnd == null ? churchPassage(href, label) : null;
  const end = rangeEnd != null ? Number(rangeEnd) : undefined;
  if (href.startsWith("#")) {
    if (!guideBook || end != null) return null;
    const anchor = decodeFragment(href);
    const target = anchor == null ? null : parseScriptureAnchor(anchor, guideBook.slug);
    return target ? passageTarget(guideBook.volume, guideBook.slug, target.chapter, target.first, target.last) : null;
  }
  const browse = BROWSE.exec(href);
  if (browse) {
    const first = browse[4] != null ? Number(browse[4]) : undefined;
    if (first == null && end != null) return null;
    return passageTarget(browse[1], browse[2], Number(browse[3]), first, end);
  }
  const share = SHARE.exec(href);
  if (share && end == null) {
    return passageTarget(share[1], share[2], Number(share[3]), Number(share[4]), share[5] != null ? Number(share[5]) : undefined);
  }
  return null;
}

const LESSON_ANCHOR = /^\/come-follow-me\/\d{4}-\d{2}-\d{2}(#.+)$/;

export function resourcePassageFromLink(
  href: string | null,
  rangeEnd: string | null,
  lessonBook: { slug: string; volume: string },
  label: string | null = null
): PassageTarget | null {
  const lesson = href ? LESSON_ANCHOR.exec(href) : null;
  if (lesson) return passageFromLink(lesson[1], null, lessonBook);
  return passageFromLink(href, rangeEnd, undefined, label);
}

export function passageTitle(target: PassageTarget): string {
  const chapter = `${target.label} ${target.chapter}`;
  if (target.first == null) return chapter;
  const last = target.last ?? target.first;
  return `${chapter}:${target.first}${last > target.first ? `–${last}` : ""}`;
}

export function chapterHref(target: PassageTarget, atVerse = true): string {
  const path = `/browse/${toScriptureVolumeUrlSlug(target.volume)}/${target.book}/${target.chapter}`;
  return atVerse && target.first != null ? `${path}#v-${target.first}` : path;
}

export function chapterKey(target: PassageTarget): string {
  return `${target.volume}/${target.book}/${target.chapter}`;
}

export function passageKey(target: PassageTarget): string {
  return target.first == null ? chapterKey(target) : `${chapterKey(target)}:${target.first}-${target.last ?? target.first}`;
}

export function chapterVerses(data: unknown, chapter: number): PassageVerse[] | null {
  if (!data || typeof data !== "object") return null;
  const { verses, reference } = data as { verses?: unknown; reference?: unknown };
  if (reference != null && (typeof reference !== "string" || !reference.endsWith(` ${chapter}`))) return null;
  if (!Array.isArray(verses) || verses.length === 0) return null;
  const out: PassageVerse[] = [];
  for (const [index, entry] of verses.entries()) {
    if (!entry || typeof entry !== "object") return null;
    const { verse, text } = entry as { verse?: unknown; text?: unknown };
    if (verse !== index + 1 || typeof text !== "string" || !text.trim()) return null;
    out.push({ verse: index + 1, text });
  }
  return out;
}

export type PassageSelection = { ok: true; verses: PassageVerse[] } | { ok: false; count: number };

export function selectPassage(target: PassageTarget, verses: readonly PassageVerse[]): PassageSelection {
  if (target.first == null) return { ok: true, verses: verses.slice() };
  const last = target.last ?? target.first;
  if (last > verses.length) return { ok: false, count: verses.length };
  return { ok: true, verses: verses.slice(target.first - 1, last) };
}

export const PREVIEW_STATE_KEY = "cfmPassagePreview";

export function previewState(current: unknown, target: PassageTarget): Record<string, unknown> {
  const base = current && typeof current === "object" ? (current as Record<string, unknown>) : {};
  const { volume, book, chapter, first, last } = target;
  return { ...base, [PREVIEW_STATE_KEY]: first == null ? { volume, book, chapter } : { volume, book, chapter, first, last } };
}

export function previewFromState(state: unknown): PassageTarget | null {
  if (!state || typeof state !== "object") return null;
  const value = (state as Record<string, unknown>)[PREVIEW_STATE_KEY];
  if (!value || typeof value !== "object") return null;
  const { volume, book, chapter, first, last } = value as Record<string, unknown>;
  if (typeof volume !== "string" || typeof book !== "string" || typeof chapter !== "number") return null;
  if ((first != null && typeof first !== "number") || (last != null && typeof last !== "number")) return null;
  const verse = (entry: unknown) => (typeof entry === "number" ? entry : undefined);
  return passageTarget(volume, book, chapter, verse(first), verse(last));
}
