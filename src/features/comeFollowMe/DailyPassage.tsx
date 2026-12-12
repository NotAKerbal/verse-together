"use client";

import Link from "next/link";
import { useMemo, useRef } from "react";
import { getBookLabel, getChapterHref } from "@/features/reading/scriptureCatalog";
import type { StudyPassage } from "./dailyStudy";
import { useScriptureAnnotations } from "./useScriptureAnnotations";
import reader from "./studyCompanion.module.css";
import styles from "./weeklyStudy.module.css";

export default function DailyPassage({ passage }: { passage: StudyPassage }) {
  const { volume, book: slug, chapter, first, label, verses } = passage;
  const book = useMemo(() => ({ volume, slug, label: getBookLabel(volume, slug) }), [volume, slug]);
  const chapters = useMemo(() => [chapter], [chapter]);
  const ref = useRef<HTMLOListElement>(null);
  const marks = useScriptureAnnotations(book, chapters, ref);
  return (
    <div className={styles.passage}>
      <Link href={`${getChapterHref(passage)}#v-${first}`} className={styles.reference}>
        {label}
      </Link>
      <ol ref={ref} className={`${reader.verses} ${styles.verses}`} start={first} aria-label={label}>
        {verses.map(({ verse, text }) => (
          <li key={verse} value={verse} data-cfm-selection="scripture" {...marks.verseAttributes(chapter, verse)}>
            <span className={reader.verseNumber} {...marks.verseNumberProps(chapter, verse, verse === first)}>{verse}</span>
            <span className="sr-only">Verse {verse} </span>
            {marks.verseText(chapter, verse, text, (value) => value.replace(/--/g, "—"))}
          </li>
        ))}
      </ol>
      {marks.layer}
    </div>
  );
}
