"use client";

import { useEffect } from "react";
import Link from "next/link";
import { rememberNotesView, type NotesView } from "@/lib/notesNavigation";
import styles from "./NoteLibrary.module.css";

const VIEWS: { view: NotesView; label: string; href: string }[] = [
  { view: "journal", label: "Journal", href: "/notes" },
  { view: "library", label: "Library", href: "/notes/library" },
];

export default function JournalLibrarySwitch({ current }: { current: NotesView }) {
  useEffect(() => {
    if (current === "library") rememberNotesView("library");
  }, [current]);
  return (
    <nav aria-label="Notes view" className={styles.switch}>
      {VIEWS.map(({ view, label, href }) => (
        <Link
          key={view}
          href={href}
          aria-current={view === current ? "page" : undefined}
          onClick={() => rememberNotesView(view)}
          className={styles.switchItem}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
