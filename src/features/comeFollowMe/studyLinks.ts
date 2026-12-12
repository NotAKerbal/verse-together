import { COME_FOLLOW_ME_WEEKS, getComeFollowMeWeekByStart } from "../../lib/comeFollowMe.ts";
import type { NoteSource } from "../notes/journal.ts";

export type StudySection = "daily" | "notebook" | "together";

export function studyHash(date: string, section: StudySection) {
  return `#day-${date}${section === "daily" ? "" : `-${section}`}`;
}

export function studyHref(start: string, date?: string) {
  return `/come-follow-me/${start}/study${date ? studyHash(date, "daily") : ""}`;
}

export function lessonWeekFromSource(href: string) {
  const start = /^\/browse\/[a-z]+\/[a-z0-9]+\/\d+\?cfmWeek=(\d{4}-\d{2}-\d{2})(?:#v-\d+)?$/.exec(href)?.[1];
  return start ? getComeFollowMeWeekByStart(start) : null;
}

export function studySourceHref(source: NoteSource): string | null {
  if (source.kind !== "scripture") return null;
  const lesson = lessonWeekFromSource(source.href);
  if (lesson) return `/come-follow-me/${lesson.start}`;
  const dayMatch = /^\/browse\/[a-z]+\/[a-z0-9]+\/\d+\?cfmDay=(\d{4}-\d{2}-\d{2})(?:&cfmSection=(notebook|together))?(?:#v-\d+)?$/.exec(source.href);
  if (!dayMatch) return null;
  const [, date, section] = dayMatch;
  const week = COME_FOLLOW_ME_WEEKS.find((item) => item.start <= date && date <= item.end);
  if (!week) return null;
  return studyHref(week.start) + studyHash(date, section === "notebook" || section === "together" ? section : "daily");
}

export function isDailyReflection(source: NoteSource | undefined | null, date: string) {
  return source?.kind === "scripture" && source.href.split("#")[0].endsWith(`?cfmDay=${date}`);
}

export function journalSourceLink(source: NoteSource, onStudyOpen?: () => void) {
  const href = studySourceHref(source);
  if (!href) return { href: source.href };
  const [path, fragment] = href.split("#");
  return {
    href,
    onNavigate(event: { preventDefault(): void }) {
      onStudyOpen?.();
      if (!fragment || window.location.pathname !== path) return;
      event.preventDefault();
      window.location.hash = fragment;
    },
  };
}
