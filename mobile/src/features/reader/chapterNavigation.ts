import { isBibleVolume } from "@/lib/bibleCanon";
import { formatChapterLabel, scriptureCatalog, toScriptureVolumeUrlSlug, type CatalogBook } from "../../shared/web";

const books = scriptureCatalog.datasetVolumes.flatMap((volume) => volume.books);

function destination(entry: CatalogBook | undefined, chapter: number, showLdsContent: boolean) {
  if (!entry || (!showLdsContent && !isBibleVolume(entry.volume))) return null;
  const { volume, book } = entry;
  return {
    volume: toScriptureVolumeUrlSlug(volume),
    book,
    chapter: String(chapter),
    label: formatChapterLabel({ volume, book, chapter }),
  };
}

export function chapterNeighbours(volume: string, book: string, chapter: number, showLdsContent: boolean) {
  const entry = scriptureCatalog.getBook(volume, book);
  if (!entry || !scriptureCatalog.hasChapter(volume, book, chapter)) return { previous: null, next: null };
  const index = books.indexOf(entry);
  const previous = chapter > 1 ? entry : books[index - 1];
  const next = chapter < entry.chapterCount ? entry : books[index + 1];
  return {
    previous: destination(previous, chapter > 1 ? chapter - 1 : previous?.chapterCount, showLdsContent),
    next: destination(next, next === entry ? chapter + 1 : 1, showLdsContent),
  };
}

export type ChapterNeighbours = ReturnType<typeof chapterNeighbours>;
export type ChapterDirection = keyof ChapterNeighbours;

export function isHorizontalSwipe(x: number, y: number) {
  "worklet";
  return Math.abs(x) >= Math.abs(y) * 1.4;
}

export function chapterSwipeDirection(
  x: number,
  y: number,
  velocityX: number,
  hasPrevious: boolean,
  hasNext: boolean
): ChapterDirection | null {
  "worklet";
  const distance = Math.abs(x);
  if (distance < 28 || !isHorizontalSwipe(x, y)) return null;
  const speed = Math.sign(x) * velocityX;
  if (speed <= -700 || (distance < 72 && speed < 700)) return null;
  if (x > 0) return hasPrevious ? "previous" : null;
  return hasNext ? "next" : null;
}
