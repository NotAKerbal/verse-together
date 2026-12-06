import { passageTarget } from "./passagePreview.ts";
import { toScriptureVolumeUrlSlug } from "./scriptureVolumes.ts";

const LESSON_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const CHAPTER_GUIDE_KEY = /^ai-guide-([a-z]{1,40})-([a-z0-9]{1,40})-(\d{1,3})$/;
const BOOK_ALIASES: Readonly<Record<string, string>> = { sections: "doctrineandcovenants" };

export const FIRST_LESSON_WEEK = "2025-12-29";
export const LAST_LESSON_WEEK = "2026-12-21";
export const LESSON_NOTE_LABEL = "Come, Follow Me";
export const CHAPTER_GUIDE_NOTE_LABEL = "Chapter guide";

export type GuideNoteLink = { kind: "guide" | "page"; href: string; label: string };

function isLessonWeek(key: string): boolean {
  const lesson = LESSON_KEY.exec(key);
  if (!lesson) return false;
  const [, year, month, day] = lesson.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  return date.getUTCDay() === 1 && key >= FIRST_LESSON_WEEK && key <= LAST_LESSON_WEEK;
}

export function guideNoteLink(guide: string): GuideNoteLink | null {
  if (LESSON_KEY.test(guide)) {
    return isLessonWeek(guide) ? { kind: "guide", href: `/come-follow-me/${guide}`, label: LESSON_NOTE_LABEL } : null;
  }
  const chapterGuide = CHAPTER_GUIDE_KEY.exec(guide);
  if (!chapterGuide) return null;
  const [, volume, book, chapter] = chapterGuide;
  const target = passageTarget(volume, BOOK_ALIASES[book] ?? book, Number(chapter));
  if (!target) return null;
  return {
    kind: "page",
    href: `/chapter-guides/${toScriptureVolumeUrlSlug(target.volume)}/${target.book}/${target.chapter}`,
    label: CHAPTER_GUIDE_NOTE_LABEL,
  };
}
