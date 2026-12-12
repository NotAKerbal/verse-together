import type { InsightDraftSummary } from "../../lib/appData";
import type { ScriptureCatalogIndex } from "../../lib/scriptureCatalogIndex";
import { hasReaderNote, sourceMatchesChapter } from "../notes/chapterReadStatus.ts";
import type { NoteSource } from "../notes/journal";
import { COME_FOLLOW_ME_WEEKS, type ChapterRange } from "../../lib/comeFollowMe";
import { toScriptureVolumeUrlSlug } from "../../lib/scriptureVolumes";
import { parseScriptureAnchor, scriptureVerseId } from "../../lib/cfm/cfmAnchors";

export type StudyReference = {
  volume: string;
  book: string;
  chapter: number;
  first: number;
  last: number;
  label: string;
};

export type StudyPassage = StudyReference & {
  verses: { verse: number; text: string }[];
};

export type StudyDay = {
  date: string;
  title: string;
  read: StudyPassage;
  compare: StudyPassage;
  question: string;
};

export type DailyStudyPlan = {
  start: string;
  theme?: string;
  days: StudyDay[];
  family: string;
  discussion: string;
  planAnchor?: string;
};

export function studyReference(text: string, catalog: ScriptureCatalogIndex): StudyReference {
  const match = /^([a-z0-9]+) (\d+):(\d+)(?:-(\d+))?$/.exec(text);
  const book = match && catalog.findBook(match[1]);
  const chapter = Number(match?.[2]);
  const first = Number(match?.[3]);
  const last = Number(match?.[4] ?? first);
  if (!book || !book.verseCounts[chapter - 1] || first < 1 || last < first || last > book.verseCounts[chapter - 1]) {
    throw new Error(`Invalid daily study reference: ${text}`);
  }
  const name = book.volume === "doctrineandcovenants" ? "D&C" : book.label;
  const label = `${name} ${chapter}:${first}${last === first ? "" : `–${last}`}`;
  return { volume: book.volume, book: book.book, chapter, first, last, label };
}

export function dayKey(start: string, offset: number) {
  const day = new Date(start + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

export function guidePosition(anchor: string | null, readings: ChapterRange[], catalog: ScriptureCatalogIndex) {
  if (!anchor) return null;
  for (const range of readings) {
    const target = parseScriptureAnchor(anchor, range.book);
    if (!target?.first || target.first !== target.last || target.chapter < range.from || target.chapter > range.to) continue;
    const book = catalog.findBook(range.book);
    if (!book || book.volume !== range.volume || !(target.first <= book.verseCounts[target.chapter - 1])) continue;
    return {
      anchor: scriptureVerseId(range.book, target.chapter, target.first),
      label: `${book.label} ${target.chapter}:${target.first}`,
    };
  }
  return null;
}

export function studyHref(start: string, date?: string) {
  return `/come-follow-me/${start}/study${date ? `#day-${date}` : ""}`;
}

export type StudySection = "daily" | "notebook" | "together";

export function studyHash(date: string, section: StudySection) {
  return `#day-${date}${section === "daily" ? "" : `-${section}`}`;
}

export function studyLocation(plan: DailyStudyPlan, today: string | null, hash: string) {
  const match = /^#day-(\d{4}-\d{2}-\d{2})(?:-(notebook|together))?$/.exec(hash);
  const selected = plan.days.find((day) => day.date === match?.[1]);
  const day = selected ?? plan.days.find((item) => item.date === today) ?? plan.days[0];
  const suffix = selected && match?.[2];
  const section: StudySection = suffix === "notebook" || suffix === "together" ? suffix : "daily";
  return { day, section };
}

export function reflectionSource(day: StudyDay): NoteSource {
  const { volume, book, chapter, first, last, label } = day.read;
  return {
    kind: "scripture",
    label: `${label} · ${day.title}`,
    href: `/browse/${toScriptureVolumeUrlSlug(volume)}/${book}/${chapter}?cfmDay=${day.date}#v-${first}`,
    volume, book, chapter, verseStart: first, verseEnd: last,
  };
}

export function journalSourceLink(source: NoteSource) {
  const match = source.kind === "scripture" && /^\/browse\/[a-z]+\/[a-z0-9]+\/\d+\?cfmDay=(\d{4}-\d{2}-\d{2})#v-\d+$/.exec(source.href);
  if (!match) return { href: source.href };
  const date = match[1];
  const week = COME_FOLLOW_ME_WEEKS.find((item) => item.start <= date && date <= item.end);
  if (!week) return { href: source.href };
  const path = studyHref(week.start);
  const hash = studyHash(date, "daily");
  return {
    href: path + hash,
    onNavigate(event: { preventDefault(): void }) {
      if (window.location.pathname !== path) return;
      event.preventDefault();
      window.location.hash = hash;
    },
  };
}

export function notesForStudy(
  drafts: readonly InsightDraftSummary[], plan: DailyStudyPlan, readings: ChapterRange[]
) {
  const lesson = `/come-follow-me/${plan.start}`;
  const passages = plan.days.flatMap((day) => [day.read, day.compare]);
  return drafts.filter((draft) => {
    const source = draft.source;
    if (!source || draft.status === "archived" || !hasReaderNote(draft)) return false;
    if (source.kind === "guide") {
      const path = source.href.split(/[?#]/)[0];
      return path === lesson || path === studyHref(plan.start);
    }
    if (source.kind !== "scripture" || !source.volume || !source.chapter) return false;
    const chapter = source.chapter;
    if (readings.some((r) => chapter >= r.from && chapter <= r.to && sourceMatchesChapter(source, { ...r, chapter }))) return true;
    const first = source.verseStart;
    const last = source.verseEnd ?? first;
    return passages.some((p) => sourceMatchesChapter(source, p) &&
      (!first || !last || (Math.min(first, last) <= p.last && Math.max(first, last) >= p.first)));
  }).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
