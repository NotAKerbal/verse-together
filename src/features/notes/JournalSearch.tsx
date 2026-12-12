"use client";

import { useId } from "react";
import Link from "next/link";
import { journalSourceLink } from "../comeFollowMe/studyLinks";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faXmark } from "@fortawesome/free-solid-svg-icons";
import { formatShortDayHeading, isSafeSourceHref } from "./journal";
import type { JournalSearchHit, SourceGroup } from "./journalSearch";

const FIELD_CLASS =
  "soft-input h-11 min-w-0 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:h-9 lg:text-sm";

export function JournalSearchBar({
  query,
  onQuery,
  group,
  onGroup,
  groups,
}: {
  query: string;
  onQuery: (query: string) => void;
  group: string;
  onGroup: (group: string) => void;
  groups: SourceGroup[];
}) {
  const inputId = useId();
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[10rem] flex-1">
        <label htmlFor={inputId} className="sr-only">
          Search notes
        </label>
        <FontAwesomeIcon
          icon={faMagnifyingGlass}
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--foreground-muted)]"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              event.preventDefault();
              onQuery("");
            }
          }}
          placeholder="Search notes"
          autoComplete="off"
          className={`${FIELD_CLASS} w-full pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden`}
        />
        {query ? (
          <button
            type="button"
            onClick={() => onQuery("")}
            aria-label="Clear search"
            className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[color:var(--foreground-muted)] hover:text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:h-7 lg:w-7"
          >
            <FontAwesomeIcon icon={faXmark} className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {groups.length > 1 ? (
        <select
          aria-label="Filter by book or source"
          value={group}
          onChange={(event) => onGroup(event.target.value)}
          className={`${FIELD_CLASS} max-w-[11rem] px-2`}
        >
          <option value="">All notes</option>
          {groups.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

export function JournalSearchResults({
  hits,
  loading,
  failed = false,
  partial = null,
  selectedId,
  onOpenNote,
}: {
  hits: JournalSearchHit[];
  loading: boolean;
  failed?: boolean;
  partial?: string | null;
  selectedId: string | null;
  onOpenNote: (noteId: string, journalDate: string) => void;
}) {
  return (
    <section aria-label="Search results" className="space-y-2">
      <p role="status" className="text-sm text-[color:var(--foreground-muted)]">
        {loading && hits.length === 0
          ? "Searching…"
          : hits.length === 0
            ? "No notes match."
            : `${hits.length} ${hits.length === 1 ? "note" : "notes"}`}
        {failed ? " Searching inside notes isn't available right now; these match titles and previews." : null}
        {partial ? ` ${partial}` : null}
      </p>
      <ul className="space-y-1">
        {hits.map(({ entry, snippet }) => {
          const content = (
            <>
              <span className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 truncate font-serif text-[1.02rem] text-[color:var(--ink)]">
                  {entry.kind === "note" ? entry.title || "Untitled note" : entry.source.label}
                </span>
                <time dateTime={entry.journal_date} className="shrink-0 text-xs text-[color:var(--foreground-muted)]">
                  {formatShortDayHeading(entry.journal_date)}
                </time>
              </span>
              {snippet ? (
                <span className="mt-0.5 line-clamp-2 block text-sm text-[color:var(--foreground-muted)]">{snippet}</span>
              ) : null}
              {entry.kind === "note" && entry.source ? (
                <span className="mt-0.5 block truncate text-xs text-[color:var(--foreground-soft)]">{entry.source.label}</span>
              ) : null}
            </>
          );
          const className = `block w-full rounded-[0.9rem] px-3 py-2.5 text-left hover:bg-[color:var(--surface-button-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] ${
            entry.kind === "note" && entry.id === selectedId ? "bg-[color:var(--surface-button-hover)]" : ""
          }`;
          return (
            <li key={`${entry.kind}:${entry.id}`}>
              {entry.kind === "note" ? (
                <button
                  type="button"
                  aria-current={entry.id === selectedId ? "true" : undefined}
                  onClick={() => onOpenNote(entry.id, entry.journal_date)}
                  className={className}
                >
                  {content}
                </button>
              ) : isSafeSourceHref(entry.source.href) ? (
                <Link {...journalSourceLink(entry.source)} className={className}>
                  {content}
                </Link>
              ) : (
                <div className={className}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
