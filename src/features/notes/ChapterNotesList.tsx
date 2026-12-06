"use client";

import { useId, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { formatShortDayHeading } from "./journal";
import type { ChapterNote } from "./chapterNotes";

export default function ChapterNotesList({
  notes,
  activeId,
  reference,
  onOpen,
}: {
  notes: ChapterNote[];
  activeId: string | null;
  reference: string;
  onOpen: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const others = notes.filter((note) => note.id !== activeId);
  if (others.length === 0) return null;
  const count = others.length;
  const label =
    others.length < notes.length
      ? `${count} more on ${reference}`
      : `${count} ${count === 1 ? "note" : "notes"} on ${reference}`;

  return (
    <div className="-mt-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[color:var(--foreground-muted)] hover:text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:min-h-8"
      >
        <FontAwesomeIcon
          icon={faChevronDown}
          className={`h-2.5 w-2.5 transition-transform ${open ? "" : "-rotate-90"}`}
          aria-hidden="true"
        />
        {label}
      </button>
      {open ? (
        <ul id={listId} className="mt-1 space-y-0.5">
          {others.map((note) => (
            <li key={note.id}>
              <button
                type="button"
                onClick={() => onOpen(note.id)}
                className="flex min-h-11 w-full items-baseline gap-3 rounded-lg px-2 text-left hover:bg-[color:var(--surface-button-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:min-h-9"
              >
                <span className="min-w-0 flex-1 truncate font-serif text-[0.95rem] text-[color:var(--ink)]">{note.title}</span>
                <time dateTime={note.journalDate} className="shrink-0 text-xs text-[color:var(--foreground-muted)]">
                  {formatShortDayHeading(note.journalDate)}
                </time>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
