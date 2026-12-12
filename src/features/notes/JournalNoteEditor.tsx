"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { journalSourceLink } from "../comeFollowMe/dailyStudy";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faBookOpen, faFeather, faTrashCan, faXmark } from "@fortawesome/free-solid-svg-icons";
import { DRAFT_FOCUS_TARGET, useInsightBuilder, useNoteOutboxEntry } from "@/features/insights/InsightBuilderProvider";
import type { OutboxEntry } from "./journalOutbox";
import {
  formatDayHeading,
  formatShortDayHeading,
  formatTime,
  isSafeSourceHref,
  localDateKey,
  sourceKindLabel,
  type JournalNoteDocument,
  type NoteSource,
} from "./journal";
import LazyMarkdownEditor from "./LazyMarkdownEditor";
import { EntryDraftProblem, followEntrySource, withLiveHref, type EntrySaveState } from "./entryDraft";
import { useConvexSignedIn } from "./useConvexSignedIn";
import ReadingChip, { type ReadingOption } from "./ReadingChip";
import { useJournalEntryActions } from "./useJournalEntryActions";
import NoteMarkdown from "./NoteMarkdown";

// 44px touch targets below lg (the phone sheet and journal), the compact size beside the desktop reader.
const SMALL_BUTTON_CLASS =
  "surface-button inline-flex h-11 items-center rounded-full border-2 px-4 text-sm font-bold lg:h-8 lg:px-3 lg:text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] disabled:opacity-50";
const DELETE_CONFIRM_CLASS =
  "inline-flex h-11 items-center rounded-full border-2 border-[color:var(--accent-rubric)] bg-[color:var(--accent-rubric)] px-4 text-sm font-bold lg:h-8 lg:px-3 lg:text-xs text-[color:var(--surface-button-active-text)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--surface-card)] aria-disabled:cursor-wait aria-disabled:opacity-70";

const SOURCE_LINK_CLASS =
  "inline-flex min-h-11 min-w-0 items-center gap-1.5 font-semibold wrap-anywhere text-[color:var(--ink)] underline decoration-[color:var(--rule-strong)] underline-offset-2 hover:decoration-[color:var(--accent-rubric)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:min-h-0";
const OPEN_SOURCE_CLASS =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--foreground-muted)] hover:bg-[color:var(--surface-button-hover)] hover:text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:h-9 lg:w-9";

/**
 * Where the note came from, named once. With a reading the chip already names the passage, so this is just a way
 * there; without one it is the passage's link, or says the note is personal.
 */
function NoteSourceLink({ source, compact }: { source: NoteSource | null; compact: boolean }) {
  if (!source || !isSafeSourceHref(source.href)) {
    return compact ? null : <span className="text-xs italic text-[color:var(--foreground-muted)]">Personal note</span>;
  }
  const label = `${sourceKindLabel(source)}: ${source.label}`;
  if (compact) {
    return (
      <Link {...journalSourceLink(source)} aria-label={`Open ${source.label}`} title={`Open ${label}`} className={OPEN_SOURCE_CLASS}>
        <FontAwesomeIcon icon={faArrowRight} className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-[color:var(--foreground-muted)]">
      From
      <Link {...journalSourceLink(source)} title={label} className={SOURCE_LINK_CLASS}>
        <FontAwesomeIcon icon={source.kind === "guide" ? faFeather : faBookOpen} className="h-2.5 w-2.5" aria-hidden="true" />
        {source.label}
      </Link>
    </span>
  );
}

type DeleteStep = "idle" | "confirming" | "deleting" | "failed";

/**
 * "Delete note" and its confirmation. Nothing is deleted until the second, explicit choice; while the request
 * runs the controls hold their place, and a failure keeps the note (and its text) open with a way to retry.
 */
function DeleteNoteControl({ onDelete, logsReading }: { onDelete: () => Promise<void>; logsReading: boolean }) {
  const [step, setStep] = useState<DeleteStep>("idle");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const focusTrigger = useRef(false);
  const titleId = useId();
  const deleting = step === "deleting";

  useEffect(() => {
    if (step === "confirming") cancelRef.current?.focus();
    if (step === "idle" && focusTrigger.current) {
      focusTrigger.current = false;
      triggerRef.current?.focus();
    }
  }, [step]);

  const cancel = () => {
    if (deleting) return;
    focusTrigger.current = true;
    setStep("idle");
  };

  const confirm = async () => {
    if (deleting) return;
    setStep("deleting");
    try {
      await onDelete();
      // Deleted: the surface closes the note, which unmounts this.
    } catch {
      setStep("failed");
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    // Handled here, so a surrounding sheet doesn't close on the same key.
    event.preventDefault();
    cancel();
  };

  if (step === "idle") {
    return (
      <button ref={triggerRef} type="button" onClick={() => setStep("confirming")} className={`${SMALL_BUTTON_CLASS} gap-1.5`}>
        <FontAwesomeIcon icon={faTrashCan} className="h-3 w-3" aria-hidden="true" />
        Delete note
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-busy={deleting}
      onKeyDown={onKeyDown}
      className="w-full space-y-2 rounded-[1rem] border-2 border-[color:var(--surface-border)] bg-[color:var(--surface-card)] p-3 text-sm"
    >
      <p id={titleId} className="font-semibold">
        Delete this note?
      </p>
      <p className="text-xs text-[color:var(--foreground-muted)]">
        {logsReading
          ? "It and its reading will be removed from your notes, calendar and reading history. Chapters you marked read stay read. This can't be undone."
          : "It will be removed from your notes and calendar. This can't be undone."}
      </p>
      {step === "failed" ? (
        <p role="alert" className="text-xs font-semibold text-[color:var(--accent-rubric)]">
          The note couldn&apos;t be deleted. Your text is still here; check your connection and try again.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {/* aria-disabled rather than disabled keeps focus on it while the request runs. */}
        <button type="button" aria-disabled={deleting} onClick={() => void confirm()} className={DELETE_CONFIRM_CLASS}>
          {deleting ? "Deleting…" : step === "failed" ? "Try again" : "Delete note"}
        </button>
        <button ref={cancelRef} type="button" disabled={deleting} onClick={cancel} className={SMALL_BUTTON_CLASS}>
          Cancel
        </button>
      </div>
      <p role="status" className="sr-only">
        {deleting ? "Deleting note…" : ""}
      </p>
    </div>
  );
}

function SaveState({
  entry,
  onRetry,
  onCopy,
  copyNotice,
}: {
  entry: OutboxEntry | undefined;
  onRetry: () => void;
  onCopy: () => void;
  copyNotice: string | null;
}) {
  if (!entry) return null;
  if (entry.status === "saved") {
    return (
      <p role="status" className="text-xs text-[color:var(--foreground-soft)]">
        Saved{entry.savedAt ? ` at ${formatTime(new Date(entry.savedAt).toISOString())}` : ""}
      </p>
    );
  }
  if (entry.status === "pending") {
    return (
      <p role="status" className="text-xs text-[color:var(--foreground-soft)]">
        Unsaved changes
      </p>
    );
  }
  if (entry.status === "saving") {
    return (
      <p role="status" className="text-xs text-[color:var(--foreground-soft)]">
        Saving…
      </p>
    );
  }
  if (entry.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-[color:var(--accent-rubric)]">Not saved: {entry.error}</span>
        <button type="button" onClick={onRetry} className={SMALL_BUTTON_CLASS}>
          Retry
        </button>
        <button type="button" onClick={onCopy} className={SMALL_BUTTON_CLASS}>
          Copy my text
        </button>
        {copyNotice ? <span>{copyNotice}</span> : null}
      </div>
    );
  }
  return null;
}

const SAVE_FAILED = "Your entry wasn't saved. Your text is still here; check your connection and try again.";
const DELETED_ELSEWHERE =
  "This entry was deleted in another window. Your text is still here: save again to keep it as a new entry.";
const CHANGED_ELSEWHERE =
  "This entry was changed in another window after it was first saved, so what's here wasn't added to it. Your text is still here: save it as a new entry, or open the saved one to compare.";
const KEPT_CHANGES =
  "Your entry was saved. Changes made while it was saving weren't included and are still here: save them as a new entry, or open the saved one.";
const PRIMARY_BUTTON_CLASS =
  "inline-flex h-11 shrink-0 items-center rounded-full border-2 border-[color:var(--surface-border)] bg-[color:var(--surface-button-active)] px-5 text-sm font-bold text-[color:var(--surface-button-active-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] disabled:opacity-50 lg:h-9 lg:px-4";
const STATUS_CLASS = "text-xs text-[color:var(--foreground-soft)]";

function draftNotice(save: EntrySaveState): string | null {
  switch (save.status) {
    case "failed":
      return SAVE_FAILED;
    case "deleted":
      return DELETED_ELSEWHERE;
    case "conflict":
      return CHANGED_ELSEWHERE;
    case "kept":
      return KEPT_CHANGES;
    default:
      return null;
  }
}

function useFocusRequest(target: string): number | undefined {
  const { editorFocus } = useInsightBuilder();
  const [mountedAt] = useState(() => Date.now());
  return editorFocus.token > 0 && editorFocus.target === target && editorFocus.at >= mountedAt - 3000
    ? editorFocus.token
    : undefined;
}

export default function JournalNoteEditor({
  note,
  showDate = true,
  onClose,
  onDeleted,
  onDateChange,
  onSaved,
  readingOptions = [],
  followPage = false,
  autoFocus = false,
  heading,
}: {
  note: JournalNoteDocument | null;
  authorLabel?: string;
  showDate?: boolean;
  onClose?: () => void;
  onDeleted?: (noteId: string) => void;
  onDateChange?: (journalDate: string) => void;
  onSaved?: (id: string, journalDate: string) => void;
  readingOptions?: ReadingOption[];
  followPage?: boolean;
  autoFocus?: boolean;
  heading?: ReactNode;
}) {
  const {
    journalOutbox,
    deleteDraft,
    entryDraft: draft,
    updateEntryDraft,
    saveEntryDraft,
    entrySave,
    openSavedEntry,
    registerDraftEditor,
    isDraftEditorLive,
    navigationEpoch,
  } = useInsightBuilder();
  const { setEntryReading } = useJournalEntryActions();
  const { user, ready: cloudReady, loading } = useConvexSignedIn();
  const accountReady = !loading && (!user || cloudReady);
  const noteId = note?.id ?? null;
  const focusToken = useFocusRequest(noteId ?? DRAFT_FOCUS_TARGET);
  const isDraft = note === null;
  const [authority] = useState(() => ({}));
  useEffect(() => (isDraft ? registerDraftEditor(authority) : undefined), [isDraft, authority, registerDraftEditor]);
  const entry = useNoteOutboxEntry(journalOutbox, noteId);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const readOnly = !!note && note.status !== "draft";
  const canDelete = !!note && note.status !== "published";
  const serverIsNewer = !!note && entry?.status === "saved" && note.markdown_revision > entry.baseRevision;
  const text = note ? (entry && !serverIsNewer && !readOnly ? entry.text : note.markdown_body) : draft.text;
  const strandedText = readOnly && entry !== undefined && entry.status !== "saved" && entry.text !== note?.markdown_body;

  useEffect(() => {
    if (noteId && serverIsNewer) journalOutbox.discard(noteId);
  }, [serverIsNewer, journalOutbox, noteId]);

  const revisionRef = useRef(note?.markdown_revision ?? 0);
  useEffect(() => {
    revisionRef.current = note?.markdown_revision ?? 0;
  }, [note?.markdown_revision]);

  useEffect(() => {
    if (!noteId) return;
    return () => journalOutbox.flush(noteId);
  }, [journalOutbox, noteId]);

  const pageSource = !note && followPage ? (readingOptions[0]?.source ?? null) : null;
  useEffect(() => {
    if (!pageSource) return;
    updateEntryDraft((current) =>
      followEntrySource(current, withLiveHref(pageSource, window.location), window.location.pathname)
    );
  }, [pageSource, updateEntryDraft]);

  const onChange = useCallback(
    (value: string) => {
      if (noteId) {
        journalOutbox.edit(noteId, value, revisionRef.current);
        return;
      }
      updateEntryDraft((current) => ({ ...current, text: value }));
    },
    [journalOutbox, noteId, updateEntryDraft]
  );

  const copyText = useCallback(async () => {
    const value = noteId ? journalOutbox.get(noteId)?.text ?? "" : draft.text;
    try {
      await navigator.clipboard.writeText(value);
      setCopyNotice("Copied.");
      setCopyFailed(false);
    } catch {
      setCopyNotice("Copy failed; select the text in the editor and copy it.");
      setCopyFailed(true);
    }
  }, [journalOutbox, noteId, draft.text]);

  const deleteNote = useCallback(async () => {
    if (!noteId) return;
    await deleteDraft(noteId);
    onDeleted?.(noteId);
  }, [deleteDraft, noteId, onDeleted]);

  const draftSaving = !note && entrySave.status === "saving";
  const detached = entrySave.status === "conflict" || entrySave.status === "kept" || entrySave.status === "deleted";

  async function saveDraft() {
    if (draftSaving) return;
    const started = navigationEpoch();
    if (!accountReady) {
      setProblem("Still connecting to your account. Try again in a moment.");
      return;
    }
    setProblem(null);
    try {
      const result = await saveEntryDraft();
      const stillHere = isDraftEditorLive(authority) && navigationEpoch() === started;
      if (result.id && !result.promoted && stillHere) onSaved?.(result.id, result.journalDate);
    } catch (cause) {
      setProblem(cause instanceof EntryDraftProblem ? cause.message : SAVE_FAILED);
    }
  }

  function openSaved() {
    const saved = openSavedEntry();
    if (saved) onSaved?.(saved.id, saved.journalDate);
  }

  const reading = note
    ? note.reading_at && note.source
      ? { source: note.source, journalDate: note.journal_date }
      : null
    : draft.logReading && draft.source
      ? { source: draft.source, journalDate: draft.journalDate }
      : null;
  const source = note ? note.source : draft.source;
  const journalDate = note ? note.journal_date : draft.journalDate;
  const showChip = !readOnly || !!reading;
  const chipOptions = source ? [{ source }, ...readingOptions] : readingOptions;

  let dayLine: ReactNode = showDate ? <time dateTime={journalDate}>{formatDayHeading(journalDate)}</time> : null;
  if (note) {
    const created = new Date(note.created_at).toISOString();
    const createdDay = localDateKey(new Date(note.created_at));
    dayLine = (
      <>
        {dayLine}
        {dayLine ? <span aria-hidden="true">·</span> : null}
        <time dateTime={created} className="whitespace-nowrap">
          {createdDay === note.journal_date
            ? formatTime(created)
            : `Written ${formatShortDayHeading(createdDay)}, ${formatTime(created)}`}
        </time>
      </>
    );
  }

  const notice = note ? null : problem ?? draftNotice(entrySave);
  let draftAction: string | null = null;
  if (!note) {
    if (draftSaving) draftAction = "Saving…";
    else if (entrySave.status === "failed") draftAction = "Try again";
    else if (detached) draftAction = "Save as new entry";
    else if (reading && !draft.text.trim()) draftAction = "Log reading";
  }
  const draftStatus =
    !note && entrySave.status === "autosaving"
      ? "Saving…"
      : !note && (entrySave.status === "autosaved" || entrySave.status === "promoted")
        ? "Saved"
        : null;

  return (
    <article className="flex min-w-0 flex-1 flex-col gap-3 font-sans" aria-label={note?.title || "Note"}>
      {heading}
      <header className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            {dayLine ? (
              <p className="flex flex-wrap items-baseline gap-x-1.5 pt-0.5 text-xs font-bold uppercase tracking-[0.08em] text-[color:var(--accent-rubric)]">
                {dayLine}
              </p>
            ) : null}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {showChip ? (
                <ReadingChip
                  value={reading}
                  options={chipOptions}
                  defaultDate={journalDate}
                  disabled={note ? readOnly || (entry !== undefined && entry.status !== "saved") : draftSaving}
                  canRemove={!note || !!text.trim()}
                  onChange={async (next) => {
                    if (!note) {
                      updateEntryDraft((current) =>
                        next
                          ? { ...current, source: next.source, journalDate: next.journalDate, logReading: true, edited: true }
                          : { ...current, logReading: false, edited: true }
                      );
                      return;
                    }
                    await setEntryReading(note.id, next);
                    if (next && next.journalDate !== note.journal_date) onDateChange?.(next.journalDate);
                  }}
                />
              ) : null}
              {note || !reading ? <NoteSourceLink source={source} compact={!!reading} /> : null}
            </div>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close note"
              title="Close note"
              className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 lg:h-9 lg:w-9 items-center justify-center rounded-full text-[color:var(--foreground-muted)] hover:bg-[color:var(--surface-button-hover)] hover:text-[color:var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)]"
            >
              <FontAwesomeIcon icon={faXmark} className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {readOnly && note ? (
          <p className="inline-flex rounded-full border-2 border-[color:var(--surface-border)] bg-[color:var(--accent-mint)] px-3 py-1 text-xs font-bold">
            {note.status === "published" ? "Published · read-only" : "Archived · read-only"}
          </p>
        ) : null}
        {note && !readOnly && !note.markdown_canonical ? (
          <p className="text-xs text-[color:var(--foreground-soft)]">
            This older note is shown as text. Editing it saves it as text; its original pieces are kept.
          </p>
        ) : null}
      </header>

      {strandedText && noteId ? (
        <div
          role="alert"
          className="space-y-2 rounded-[1rem] border-2 border-[color:var(--surface-border)] bg-[color:var(--accent-note)] p-3 text-sm"
        >
          <p className="font-semibold">This note became read-only before your latest changes were saved.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyText()} className={SMALL_BUTTON_CLASS}>
              Copy my text
            </button>
            <button type="button" onClick={() => journalOutbox.discard(noteId)} className={SMALL_BUTTON_CLASS}>
              Discard my changes
            </button>
            {copyNotice && !copyFailed ? <span className="self-center text-xs">{copyNotice}</span> : null}
          </div>
          {copyFailed && entry ? (
            <textarea
              readOnly
              value={entry.text}
              aria-label="Your unsaved text"
              onFocus={(event) => event.currentTarget.select()}
              className="soft-input min-h-32 w-full p-2 font-serif text-sm"
            />
          ) : null}
        </div>
      ) : null}

      {entry?.status === "conflict" && noteId && !readOnly ? (
        <div
          role="alert"
          className="space-y-2 rounded-[1rem] border-2 border-[color:var(--surface-border)] bg-[color:var(--accent-note)] p-3 text-sm"
        >
          <p className="font-semibold">This note was changed somewhere else, so your edits were not saved.</p>
          <p className="text-xs">Your text is still here. Copy it, then load the latest version or save yours over it.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyText()} className={SMALL_BUTTON_CLASS}>
              Copy my text
            </button>
            <button type="button" onClick={() => journalOutbox.discard(noteId)} className={SMALL_BUTTON_CLASS}>
              Load the latest version
            </button>
            {entry.conflictRevision !== null ? (
              <button type="button" onClick={() => journalOutbox.keepMine(noteId)} className={SMALL_BUTTON_CLASS}>
                Save mine over it
              </button>
            ) : null}
            {copyNotice ? <span className="self-center text-xs">{copyNotice}</span> : null}
          </div>
        </div>
      ) : null}

      <div className="flex min-h-48 flex-1 flex-col" onBlur={noteId ? () => journalOutbox.flush(noteId) : undefined}>
        {readOnly ? (
          text.trim() ? (
            <NoteMarkdown markdown={text} />
          ) : (
            <p className="text-sm text-[color:var(--foreground-muted)]">This note is empty.</p>
          )
        ) : (
          <LazyMarkdownEditor
            value={text}
            onChange={onChange}
            readOnly={draftSaving}
            ariaLabel={note?.title || "Note"}
            placeholder={reading ? "Add a note (optional)…" : "Write a note…"}
            autoFocus={autoFocus || focusToken !== undefined}
            focusToken={focusToken}
          />
        )}
      </div>

      {notice ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-sm font-semibold wrap-anywhere text-[color:var(--accent-rubric)]">{notice}</p>
          {!problem && (entrySave.status === "conflict" || entrySave.status === "kept") ? (
            <button type="button" onClick={openSaved} className={SMALL_BUTTON_CLASS}>
              Open saved entry
            </button>
          ) : null}
        </div>
      ) : null}

      {note && readOnly && !canDelete ? null : (
        <footer className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {note && !readOnly ? (
              <SaveState
                entry={entry}
                onRetry={() => noteId && journalOutbox.retry(noteId)}
                onCopy={() => void copyText()}
                copyNotice={copyNotice}
              />
            ) : draftStatus ? (
              <p role="status" className={STATUS_CLASS}>
                {draftStatus}
              </p>
            ) : null}
          </div>
          {canDelete ? <DeleteNoteControl onDelete={deleteNote} logsReading={!!note?.reading_at} /> : null}
          {draftAction ? (
            <button
              type="button"
              onClick={() => void saveDraft()}
              disabled={draftSaving || !accountReady}
              className={PRIMARY_BUTTON_CLASS}
            >
              {draftAction}
            </button>
          ) : null}
        </footer>
      )}
    </article>
  );
}
