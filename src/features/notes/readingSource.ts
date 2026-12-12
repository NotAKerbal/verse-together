import { scriptureCatalog } from "../../lib/scriptureCatalog";
import { studySourceHref } from "../comeFollowMe/studyLinks";
import type { NoteSource } from "./journal";

export function chapterSource(source: NoteSource): NoteSource {
  if (source.kind !== "scripture") return source;
  if (source.volume && source.book && source.chapter && studySourceHref(source)) {
    const { volume, book, chapter } = source;
    const label = scriptureCatalog.getBook(volume, book)?.label ?? book;
    return { kind: "scripture", volume, book, chapter, label: `${label} ${chapter}`, href: source.href.split("#")[0] };
  }
  if (source.verseStart === undefined) return source;
  const chapter = { ...source };
  delete chapter.verseStart;
  delete chapter.verseEnd;
  return { ...chapter, label: source.label.replace(/:\d+(?:[-–]\d+)?$/, ""), href: source.href.split("#")[0] };
}

export function readingSource(source: NoteSource, first?: number, last = first): NoteSource {
  const study = studySourceHref(source);
  if (study && source.verseStart === first && (source.verseEnd ?? source.verseStart) === last) return source;
  const chapter = chapterSource(source);
  const suffix = study ? source.label.indexOf(" · ") : -1;
  const context = suffix < 0 ? "" : source.label.slice(suffix);
  if (!first || !last) return context ? { ...chapter, label: chapter.label + context } : chapter;
  return {
    ...chapter,
    label: `${chapter.label}:${first}${last === first ? "" : `-${last}`}${context}`.slice(0, 200),
    href: `${chapter.href}#v-${first}`,
    verseStart: first,
    verseEnd: last,
  };
}
