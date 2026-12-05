"use client";

import Link from "next/link";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import { safeNoteUrl } from "../notes/journal";
import { backlinks, outgoingLinks, verseLabel, type LibraryNote } from "./noteLibrary";
import styles from "./NoteLibrary.module.css";

export function hasLinks(notes: LibraryNote[], note: LibraryNote): boolean {
  return note.verses.length > 0 || note.links.length > 0 || backlinks(notes, note).length > 0;
}

export default function LibraryLinksPanel({
  notes,
  note,
  onOpenNote,
  onOpenTitle,
  canCreate,
}: {
  notes: LibraryNote[];
  note: LibraryNote;
  onOpenNote: (id: string) => void;
  onOpenTitle: (title: string) => void;
  canCreate: boolean;
}) {
  const outgoing = outgoingLinks(notes, note);
  const incoming = backlinks(notes, note);
  return (
    <aside className={styles.links} aria-label="Links">
      {note.verses.length ? (
        <section aria-label="Verses">
          <h2 className={styles.group}>Verses</h2>
          {note.verses.map((ref) => {
            const href = safeNoteUrl(ref.href);
            const book = scriptureCatalog.getBook(ref.volume, ref.book)?.title;
            const text = book ? `${book} ${verseLabel(ref)}` : ref.label || ref.href;
            return href ? (
              <Link key={`${ref.href}|${ref.verseStart}|${ref.verseEnd}`} href={href} className={styles.linkItem}>
                {text}
              </Link>
            ) : (
              <span key={`${ref.href}|${ref.verseStart}|${ref.verseEnd}`} className={styles.linkItem}>
                {text}
              </span>
            );
          })}
        </section>
      ) : null}
      {outgoing.length ? (
        <section aria-label="Links to">
          <h2 className={styles.group}>Links to</h2>
          {outgoing.map(({ title, note: target }) => (
            <button
              key={title}
              type="button"
              className={styles.linkItem}
              data-missing={target ? undefined : "true"}
              disabled={!target && !canCreate}
              onClick={() => (target ? onOpenNote(target.id) : onOpenTitle(title))}
            >
              {title}
              {target ? null : <small>{canCreate ? "Create this note" : "Loading…"}</small>}
            </button>
          ))}
        </section>
      ) : null}
      {incoming.length ? (
        <section aria-label="Linked from">
          <h2 className={styles.group}>Linked from</h2>
          {incoming.map((source) => (
            <button key={source.id} type="button" className={styles.linkItem} onClick={() => onOpenNote(source.id)}>
              {source.title}
              {source.excerpt ? <small>{source.excerpt}</small> : null}
            </button>
          ))}
        </section>
      ) : null}
    </aside>
  );
}
