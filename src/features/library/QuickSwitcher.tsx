"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { resolveWikiLink, switcherMatches, type LibraryNote } from "./noteLibrary";
import { useLibraryBodySearch } from "./useNoteLibrary";
import { MAX_LINK_LENGTH } from "../../../shared/noteLinks";
import styles from "./NoteLibrary.module.css";

const LIMIT = 20;

export default function QuickSwitcher({
  notes,
  onOpenNote,
  onCreate,
  onClose,
  canCreate: indexComplete,
}: {
  notes: LibraryNote[];
  onOpenNote: (id: string) => void;
  onCreate: (title: string) => void;
  canCreate: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const bodySearch = useLibraryBodySearch(query);
  const title = query.trim().replace(/\s+/g, " ");
  const exact = useMemo(() => (title ? resolveWikiLink(notes, title) : null), [notes, title]);
  const matches = useMemo(() => switcherMatches(notes, query, exact, LIMIT, bodySearch.matches), [notes, query, exact, bodySearch.matches]);
  const canCreate = !!title && title.length <= MAX_LINK_LENGTH && indexComplete && !bodySearch.pending && !exact;
  const count = matches.length + (canCreate ? 1 : 0);
  const selected = Math.min(active, Math.max(0, count - 1));

  useEffect(() => {
    document.getElementById(`${listId}-${selected}`)?.scrollIntoView({ block: "nearest" });
  }, [listId, selected, count]);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  const choose = (index: number) => {
    if (index < matches.length) onOpenNote(matches[index].id);
    else if (canCreate) onCreate(title);
    else return;
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label="Open a note"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={count ? `${listId}-${selected}` : undefined}
        aria-label="Note title"
        placeholder="Open or create a note"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!count) return;
            setActive((selected + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(selected);
          }
        }}
      />
      <div id={listId} role="listbox" aria-label="Notes" className={styles.dialogList}>
        {matches.map((note, index) => (
          <button
            key={note.id}
            id={`${listId}-${index}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={index === selected}
            className={styles.dialogItem}
            onMouseEnter={() => setActive(index)}
            onClick={() => choose(index)}
          >
            <span className={styles.resultTitle}>{note.title}</span>
            {note.excerpt ? <span className={styles.resultExcerpt}>{note.excerpt}</span> : null}
          </button>
        ))}
        {canCreate ? (
          <button
            id={`${listId}-${matches.length}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={selected === matches.length}
            className={styles.dialogItem}
            onMouseEnter={() => setActive(matches.length)}
            onClick={() => choose(matches.length)}
          >
            <span className={styles.resultTitle}>Create “{title}”</span>
          </button>
        ) : null}
        {!count ? (
          <p role="status" className={`${styles.status} px-3 py-2`}>
            {bodySearch.pending || !indexComplete ? "Searching…" : title ? "No notes match." : "No notes yet."}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}
