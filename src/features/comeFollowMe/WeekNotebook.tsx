"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueries } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { annotationChapter, deviceChapterAnnotations, myAnnotationsByVerse, type ChapterAnnotations, type VerseAnnotation } from "@/features/annotations/verseAnnotations";
import VerseMarkedText from "@/features/annotations/VerseMarkedText";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import { useDeviceStudy } from "@/features/notes/useDeviceStudy";
import { getChapterHref, formatChapterLabel, type ChapterRef } from "@/features/reading/scriptureCatalog";
import type { InsightDraftSummary } from "@/lib/appData";
import type { ChapterRange } from "@/lib/comeFollowMe";
import { weeklyMarkAnchor } from "./guideSections";
import { readGuideHighlight } from "./guideAnchors";
import { loadChapter } from "./PassagePreview";
import type { PassageVerse } from "./passagePreview";
import type { DailyStudyPlan } from "./dailyStudy";
import { lessonHref } from "./lessons";
import { StudyNote } from "./StudyReflection";
import styles from "./weeklyStudy.module.css";

type Props = { notes: InsightDraftSummary[]; loaded: boolean; readings: ChapterRange[]; plan: DailyStudyPlan };

type StudyChapter = { ref: ChapterRef; assigned: boolean; excerpts: Map<number, string> };

function markedChapters(readings: ChapterRange[], plan: DailyStudyPlan) {
  const chapters = new Map<string, StudyChapter>();
  for (const { volume, book, from, to } of readings) {
    for (let chapter = from; chapter <= to; chapter++) {
      chapters.set(`${book}-${chapter}`, { ref: { volume, book, chapter }, assigned: true, excerpts: new Map() });
    }
  }
  for (const passage of plan.days.flatMap((day) => [day.read, day.compare])) {
    const key = `${passage.book}-${passage.chapter}`;
    const entry = chapters.get(key) ?? { ref: passage, assigned: false, excerpts: new Map<number, string>() };
    for (const { verse, text } of passage.verses) entry.excerpts.set(verse, text);
    chapters.set(key, entry);
  }
  return chapters;
}

function MarkedVerses({ entry, rows }: { entry: StudyChapter; rows: VerseAnnotation[] }) {
  const { ref, excerpts } = entry;
  const { volume, book, chapter } = ref;
  const [verses, setVerses] = useState<PassageVerse[]>([]);
  const needed = rows.some((row) => !excerpts.has(row.verse));
  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    void loadChapter(volume, book, chapter, controller.signal).then((result) => {
      if (!controller.signal.aborted && result.status === "ready") setVerses(result.verses);
    });
    return () => controller.abort();
  }, [volume, book, chapter, needed]);
  return rows.map((row) => {
    const text = excerpts.get(row.verse) ?? verses[row.verse - 1]?.text;
    return (
      <Link key={row.id} href={`${getChapterHref(ref)}#v-${row.verse}`} className={styles.note} prefetch={false}>
        <span className={styles.noteLabel}>{formatChapterLabel(ref)}:{row.verse}</span>
        {text ? <span><VerseMarkedText annotation={row} formatText={(value) => value.replace(/--/g, "—")}>{text}</VerseMarkedText></span> : null}
      </Link>
    );
  });
}

export default function WeekNotebook({ notes, loaded, readings, plan }: Props) {
  const { user, ready, loading } = useConvexSignedIn();
  const device = useDeviceStudy();
  const chapters = useMemo(() => markedChapters(readings, plan), [readings, plan]);
  const queries = useMemo(() => {
    const requests: Parameters<typeof useQueries>[0] = {};
    if (ready) {
      for (const [key, { ref }] of chapters) {
        requests[key] = { query: api.annotations.getChapterAnnotations, args: annotationChapter(ref.volume, ref.book, ref.chapter) };
      }
      requests.guide = { query: api.annotations.getGuideHighlights, args: { guide: plan.start } };
    }
    return requests;
  }, [chapters, ready, plan.start]);
  const remote = useQueries(queries);
  const waiting = loading || (user ? ready && Object.keys(queries).some((key) => remote[key] === undefined) : !device.loaded);
  const failed = user ? !ready || Object.values(remote).some((value) => value instanceof Error) : !!device.error;
  const marks: ReactNode[] = [];
  if (!loading) {
    for (const [key, entry] of chapters) {
      const { ref, assigned, excerpts } = entry;
      const data = user ? remote[key] as ChapterAnnotations | Error | undefined
        : deviceChapterAnnotations(device.data.annotations, annotationChapter(ref.volume, ref.book, ref.chapter));
      if (!data || data instanceof Error) continue;
      const rows = Array.from(myAnnotationsByVerse(data).values()).filter((row) =>
        (assigned || excerpts.has(row.verse)) && (row.highlight_color || row.underline || row.text_marks?.length)
      );
      if (rows.length) marks.push(<MarkedVerses key={key} entry={entry} rows={rows} />);
    }
    const spans = user ? (Array.isArray(remote.guide) ? remote.guide : []) : device.data.highlights.filter((row) => row.owner === null);
    for (const record of spans) {
      const span = readGuideHighlight(record);
      if (span?.guide !== plan.start || (!span.highlightColor && !span.underlineColor)) continue;
      marks.push(
        <Link key={span.id} href={`${lessonHref(plan.start)}#${encodeURIComponent(weeklyMarkAnchor(span.part, span.startBlock))}`} className={styles.note} prefetch={false}>
          <span className={styles.noteLabel}>Study guide</span>
          <span>{span.exact}</span>
        </Link>
      );
    }
  }

  return (
    <div className={styles.notebook}>
      <div>
        <h2>Journal notes</h2>
        {loaded && !notes.length ? <p>Save a reflection or add a note to this week’s reading to see it here.</p> : null}
        {notes.map((note) => <StudyNote key={note.id} note={note} />)}
      </div>
      <div>
        <h2>Marked passages</h2>
        {waiting ? <p role="status">Finding your marks…</p> : failed ? <p role="alert">Some marks couldn’t be loaded. Try again when connected.</p>
          : !marks.length ? <p>Select words or a verse number to highlight or underline a passage.</p> : null}
        {marks}
      </div>
    </div>
  );
}
