export type ScriptureTarget = { chapter: number; first?: number; last?: number };

export function decodeFragment(fragment: string): string | null {
  try {
    return decodeURIComponent(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  } catch {
    return null;
  }
}

export function scriptureAnchor(slug: string, chapter: number, first?: number, last?: number): string {
  const base = `scripture-${slug}-${chapter}`;
  if (first == null) return base;
  return last != null && last > first ? `${base}-v${first}-${last}` : `${base}-v${first}`;
}

export function scriptureVerseId(slug: string, chapter: number, verse: number): string {
  return scriptureAnchor(slug, chapter, verse);
}

export function parseScriptureAnchor(anchor: string, slug: string): ScriptureTarget | null {
  const match = new RegExp(`^scripture-${slug}-(\\d{1,3})(?:-v(\\d{1,3})(?:-(\\d{1,3}))?)?$`).exec(anchor);
  if (!match) return null;
  const chapter = Number(match[1]);
  if (!match[2]) return { chapter };
  const first = Number(match[2]);
  const last = match[3] ? Number(match[3]) : first;
  return first >= 1 && last >= first ? { chapter, first, last } : null;
}

export function localScriptureTarget(
  href: string | null,
  book: { slug: string; volume: string },
  chapters: readonly number[]
): ScriptureTarget | null {
  if (!href) return null;
  let target: ScriptureTarget | null = null;
  if (href.startsWith("#")) {
    const anchor = decodeFragment(href);
    target = anchor == null ? null : parseScriptureAnchor(anchor, book.slug);
  } else {
    const match = /^\/(share|browse)\/([a-z]+)\/([a-z0-9]+)\/(\d{1,3})(?:\/(\d{1,3})(?:-(\d{1,3}))?)?$/.exec(href);
    if (match && match[2] === book.volume && match[3] === book.slug && (match[1] === "browse") === !match[5]) {
      const chapter = Number(match[4]);
      target = match[5]
        ? { chapter, first: Number(match[5]), last: Number(match[6] ?? match[5]) }
        : { chapter };
    }
  }
  return target && chapters.includes(target.chapter) ? target : null;
}

export type VerseHalf = "a" | "b";

export function passageHalves(label: string): { firstHalf?: VerseHalf; lastHalf?: VerseHalf } {
  const match = /(?:^|\s|:)\d{1,3}([ab])?(?:[–-]\d{1,3}([ab])?)?$/.exec(label);
  if (!match) return {};
  const halves: { firstHalf?: VerseHalf; lastHalf?: VerseHalf } = {};
  if (match[1]) halves.firstHalf = match[1] as VerseHalf;
  const last = match[2] ?? (/[–-]/.test(match[0]) ? undefined : match[1]);
  if (last) halves.lastHalf = last as VerseHalf;
  return halves;
}

export function normalizeTarget(target: ScriptureTarget, verseCount: (chapter: number) => number | undefined): ScriptureTarget | null {
  const count = verseCount(target.chapter);
  if (count == null) return null;
  if (target.first == null) return { chapter: target.chapter };
  if (target.first < 1 || target.first > count) return { chapter: target.chapter };
  return { chapter: target.chapter, first: target.first, last: Math.min(Math.max(target.last ?? target.first, target.first), count) };
}

export function passagesOverlapping<P extends { chapter: number; first: number; last: number }>(
  passages: readonly P[],
  target: ScriptureTarget
): P[] {
  const first = target.first ?? 1;
  const last = target.last ?? target.first ?? Number.MAX_SAFE_INTEGER;
  return passages.filter((passage) => passage.chapter === target.chapter && passage.first <= last && passage.last >= first);
}

export type RangeChapter = { key: number; book: string; slug: string; volume: string; chapter: number };

export const RANGE_BOOK_STRIDE = 1000;

export function rangeKey(bookIndex: number, chapter: number): number {
  return bookIndex * RANGE_BOOK_STRIDE + chapter;
}

export function rangeEntry<E extends RangeChapter>(entries: readonly E[], key: number): E | undefined {
  return entries.find((entry) => entry.key === key);
}

export function rangeBooks<E extends RangeChapter>(entries: readonly E[]): E[][] {
  const books: E[][] = [];
  for (const entry of entries) {
    const current = books[books.length - 1];
    if (current && current[0].slug === entry.slug) current.push(entry);
    else books.push([entry]);
  }
  return books;
}

export function rangeAnchor(entries: readonly RangeChapter[], target: ScriptureTarget): string | null {
  const entry = rangeEntry(entries, target.chapter);
  return entry ? scriptureAnchor(entry.slug, entry.chapter, target.first, target.last) : null;
}

export function rangeVerseId(entries: readonly RangeChapter[], key: number, verse: number): string | null {
  const entry = rangeEntry(entries, key);
  return entry ? scriptureVerseId(entry.slug, entry.chapter, verse) : null;
}

export function parseRangeAnchor(anchor: string, entries: readonly RangeChapter[]): ScriptureTarget | null {
  for (const book of rangeBooks(entries)) {
    const target = parseScriptureAnchor(anchor, book[0].slug);
    if (!target) continue;
    const entry = book.find((item) => item.chapter === target.chapter);
    return entry ? { ...target, chapter: entry.key } : null;
  }
  return null;
}

export function rangeScriptureTarget(href: string | null, entries: readonly RangeChapter[]): ScriptureTarget | null {
  for (const book of rangeBooks(entries)) {
    const target = localScriptureTarget(href, book[0], book.map((item) => item.chapter));
    if (!target) continue;
    const entry = book.find((item) => item.chapter === target.chapter);
    return entry ? { ...target, chapter: entry.key } : null;
  }
  return null;
}

export function rangeLabel(entries: readonly RangeChapter[]): string {
  return rangeBooks(entries)
    .map((book) => {
      const numbers = book.map((entry) => entry.chapter);
      const first = numbers[0];
      const last = numbers[numbers.length - 1];
      const span = numbers.length === 1 ? `${first}` : last - first + 1 === numbers.length ? `${first}–${last}` : numbers.join(", ");
      return `${book[0].book} ${span}`;
    })
    .join("; ");
}
