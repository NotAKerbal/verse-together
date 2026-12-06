"use client";

// The /notes adapter: device storage when signed out, account journal when signed in, fed into
// the presentational JournalWorkspace. Entries are created (one unsaved entry draft, saved as note, reading or both)
// and opened through InsightBuilderProvider so the reader's panel and this page always agree on which note is
// current. An older reading opens as an editable entry the first time it is chosen (openReadingEntry). Which day and note are in view is
// this page's own state (journalView.ts): closing a note only clears the view, and nothing reactive reopens one.
// An opened note also takes one browser history entry (useJournalHistory), so Back closes it and Forward reopens it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import AccountControl from "@/components/AccountControl";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { useMyReadingLog } from "@/features/reading/useReadingProgress";
import JournalWorkspace from "./JournalWorkspace";
import JournalNoteEditor from "./JournalNoteEditor";
import type { ReadingLogOption } from "./ReadingChip";
import { restartEntryDraft } from "./entryDraft";
import { useJournalEntryActions } from "./useJournalEntryActions";
import {
  localDateKey,
  isUnchangedAutoReading,
  readingEntryFromRow,
  type JournalEntry,
  type JournalReadingEntry,
  type NoteSource,
  type ReadingLogRow,
} from "./journal";
import {
  nextJournalView,
  resolveJournalView,
  type JournalViewAction,
  type JournalViewState,
} from "./journalView";
import { useBelowLg } from "./useBelowLg";
import { useConvexSignedIn } from "./useConvexSignedIn";
import { useJournalHistory } from "./useJournalHistory";
import { DEFAULT_JOURNAL_GOALS } from "@/lib/journalGoals";
import { deviceJournal, deviceStudy } from "./deviceStudy";
import { useDeviceStudy } from "./useDeviceStudy";
import DeviceSyncStatus from "./DeviceSyncStatus";
import JournalLibrarySwitch from "../library/JournalLibrarySwitch";
import UnsavedNoteRecovery from "./UnsavedNoteRecovery";
import { searchTerms } from "../../../convex/noteSearch";
import { JournalSearchBar, JournalSearchResults } from "./JournalSearch";
import { isSearchable, searchJournal, sourceGroups } from "./journalSearch";
import { preloadMarkdownEditor } from "./LazyMarkdownEditor";

const MAX_LOG_CHOICES = 8;

function sourceKey(source: NoteSource) {
  return `${source.kind}|${source.href}|${source.label}`;
}

export default function ConnectedJournalWorkspace() {
  const { user, ready, loading } = useConvexSignedIn();
  const belowLg = useBelowLg();
  const {
    drafts,
    activeDraftId,
    activeNote,
    isLoading,
    switchDraft,
    updateEntryDraft,
    entryDraft,
    entrySave,
    editorKeyFor,
    markNavigation,
    navigationEpoch,
  } = useInsightBuilder();
  const { openReadingEntry } = useJournalEntryActions();
  const device = useDeviceStudy();
  const cloudJournal = useQuery(api.insights.listMyJournal, ready ? { includeAutomatic: true } : "skip") as JournalEntry[] | undefined;
  const journal = useMemo(() => user ? cloudJournal : device.loaded ? deviceJournal(device.data) : undefined, [user, cloudJournal, device.loaded, device.data]);
  const readingLog = useMyReadingLog() as ReadingLogRow[] | undefined;
  const goals = useQuery(api.users.getJournalGoals, ready ? {} : "skip");
  const saveGoals = useMutation(api.users.saveJournalGoals);

  const [today, setToday] = useState(() => localDateKey());
  // Goals follow the local day even when the journal stays open across midnight or a week boundary.
  useEffect(() => {
    const refreshDay = () => setToday(localDateKey());
    const timer = window.setInterval(refreshDay, 60_000);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  const [viewState, setViewState] = useState<JournalViewState>(null);
  // The selected day's New note shows the unsaved entry under it until it is saved or closed.
  const [composing, setComposing] = useState(false);
  const [composedId, setComposedId] = useState<string | null>(null);
  const promotion = entrySave.status === "promoted" ? entrySave : null;
  const [seenPromotion, setSeenPromotion] = useState<string | null>(promotion?.requestId ?? null);
  if ((promotion?.requestId ?? null) !== seenPromotion) {
    setSeenPromotion(promotion?.requestId ?? null);
    if (promotion && composing && activeDraftId === promotion.id) setComposedId(promotion.id);
  }
  if (composedId && activeDraftId !== composedId) {
    setComposedId(null);
    setComposing(false);
  }
  const requestedNoteId = viewState?.stage === "note" ? viewState.noteId : null;
  const [seenRequestedNote, setSeenRequestedNote] = useState(requestedNoteId);
  if (requestedNoteId !== seenRequestedNote) {
    setSeenRequestedNote(requestedNoteId);
    if (requestedNoteId !== null && composing) {
      setComposing(false);
      setComposedId(null);
    }
  }
  const [reflectionPrompt, setReflectionPrompt] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchGroup, setSearchGroup] = useState("");
  const [serverQuery, setServerQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setServerQuery(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  useEffect(() => {
    void preloadMarkdownEditor().catch(() => {});
  }, []);
  const searchQueries = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (user && ready && searchTerms(serverQuery).length > 0) {
      queries.search = {
        query: api.insights.searchMyJournal,
        args: { query: serverQuery, ...(searchGroup ? { group: searchGroup } : {}) },
      };
    }
    return queries;
  }, [user, ready, serverQuery, searchGroup]);
  const searchResult = useQueries(searchQueries).search as
    | { results: { kind: "note"; id: string; snippet: string | null }[]; complete: boolean; limited: boolean }
    | Error
    | undefined;
  const searchFailed = searchResult instanceof Error;
  const serverSearch = searchFailed ? undefined : searchResult?.results;
  const searchPartial = !searchFailed && searchResult?.complete === false;
  const searchLimited = !searchFailed && searchResult?.limited === true;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [createError, setCreateError] = useState<string | null>(null);

  // Arriving fresh shows the calendar on today; the provider's active note opens only when chosen.
  const view = useMemo(
    () => resolveJournalView(viewState, { today, activeNoteId: activeDraftId }),
    [viewState, today, activeDraftId]
  );
  const selectedDate = view.date;

  // Back or Forward onto a note's entry: open it in the provider too, if it is still this person's note.
  // Otherwise nothing is switched and the view falls back to that day's chooser (resolveJournalView).
  const selectFromHistory = useCallback(
    (noteId: string) => {
      if (noteId === activeDraftId || !drafts.some((draft) => draft.id === noteId)) return;
      switchDraft(noteId).catch(() => {});
    },
    [activeDraftId, drafts, switchDraft]
  );
  const showView = useCallback(
    (next: JournalViewState) => {
      markNavigation();
      setViewState(next);
    },
    [markNavigation]
  );
  const go = useJournalHistory(view, { enabled: (ready || !user && device.loaded) && !isLoading, show: showView, select: selectFromHistory });
  // Every action starts from the view on screen, so arriving and then acting never depends on stale state.
  const act = useCallback(
    (action: JournalViewAction) => {
      go((current) => {
        const next = nextJournalView(current, action);
        if (next !== current) markNavigation();
        return next;
      });
    },
    [go, markNavigation]
  );

  // The server's label for the signed-in user, as it appears on their own notes; else their account name.
  const viewerLabel = useMemo(() => {
    const own = journal?.find((entry) => entry.kind === "note");
    if (own && own.kind === "note" && own.author_label) return own.author_label;
    return user?.fullName || user?.email || "You";
  }, [journal, user?.fullName, user?.email]);

  const entries = useMemo<JournalEntry[]>(() => {
    const automaticNotes = new Set((readingLog ?? []).filter((row) => row.note_id && isUnchangedAutoReading(row)).map((row) => row.note_id));
    return [
      ...(journal ?? [])
        .filter((entry) => entry.kind !== "reading")
        .map((entry) => (entry.kind === "note" && automaticNotes.has(entry.id) ? { ...entry, automatic: true } : entry)),
      // A reading that belongs to an entry is that entry, which the journal already lists: counted and shown once.
      ...(readingLog ?? []).filter((row) => !row.note_id).map((row) => readingEntryFromRow(row, viewerLabel)),
    ];
  }, [journal, readingLog, viewerLabel]);

  const searchable = useMemo(
    () =>
      entries
        .filter(isSearchable)
        .filter((entry) => !(entry.kind === "note" && !entry.has_reflection && (entry.automatic || isUnchangedAutoReading(entry)))),
    [entries]
  );
  const groups = useMemo(() => sourceGroups(searchable), [searchable]);
  const terms = useMemo(() => searchTerms(searchQuery), [searchQuery]);
  const searching = terms.length > 0 || searchGroup !== "";
  const deviceBodies = useMemo(
    () => (user ? undefined : new Map(device.data.notes.map((note) => [note.id, note.markdown_body ?? ""]))),
    [user, device.data.notes]
  );
  const serverHits = useMemo(
    () => (serverSearch ? new Map(serverSearch.map((hit) => [`${hit.kind}:${hit.id}`, hit.snippet])) : null),
    [serverSearch]
  );
  const searchHits = useMemo(
    () => (searching ? searchJournal(searchable, { terms, group: searchGroup || null, bodies: deviceBodies, serverHits }) : []),
    [searching, searchable, terms, searchGroup, deviceBodies, serverHits]
  );
  const searchLoading =
    !!user && !searchFailed && terms.length > 0 && (serverSearch === undefined || serverQuery !== searchQuery.trim());

  // Only the note the view names, and only once its document has loaded.
  const openNote = view.noteId !== null && activeNote?.id === view.noteId ? activeNote : null;
  const openNoteLoading = view.noteId !== null && !openNote && isLoading;

  // What can be logged from here: sources this person actually has — the open note's, the selected day's,
  // then their recent reading history. Nothing is suggested that they haven't been to.
  const logOptions = useMemo<ReadingLogOption[]>(() => {
    const seen = new Set<string>();
    const out: ReadingLogOption[] = [];
    function add(source: NoteSource | null | undefined) {
      if (!source || out.length >= MAX_LOG_CHOICES) return;
      const key = sourceKey(source);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ source });
    }
    add(openNote?.source);
    for (const entry of entries) if (entry.journal_date === selectedDate) add(entry.source);
    for (const row of readingLog ?? []) add(row.source);
    return out;
  }, [openNote?.source, entries, selectedDate, readingLog]);

  const onOpenNote = useCallback(
    (noteId: string, journalDate: string) => {
      markNavigation();
      setCreateError(null);
      setComposing(false);
      setComposedId(null);
      act({ type: "openNote", noteId, date: journalDate });
      if (noteId !== activeDraftId) {
        const switching = switchDraft(noteId);
        const epoch = navigationEpoch();
        switching.catch(() => {
          if (mounted.current && navigationEpoch() === epoch) {
            setCreateError("This note couldn't be opened. Check your connection and try again.");
          }
        });
      }
    },
    [act, activeDraftId, switchDraft, markNavigation, navigationEpoch]
  );
  const onSelectDate = useCallback(
    (date: string) => {
      setSearchQuery("");
      setSearchGroup("");
      markNavigation();
      if (composedId) {
        setComposing(false);
        setComposedId(null);
      }
      act({ type: "selectDate", date });
    },
    [act, composedId, markNavigation]
  );
  const onCloseNote = useCallback(() => act({ type: "closeNote" }), [act]);
  const onShowCalendar = useCallback(() => {
    markNavigation();
    act({ type: "showCalendar" });
  }, [act, markNavigation]);
  const changeSearchQuery = useCallback(
    (query: string) => {
      if (searchTerms(query).length > 0) markNavigation();
      setSearchQuery(query);
    },
    [markNavigation]
  );
  const changeSearchGroup = useCallback(
    (group: string) => {
      if (group) markNavigation();
      setSearchGroup(group);
    },
    [markNavigation]
  );
  // A deleted note closes like the X would, stepping back off its history entry, but only if it is still in
  // view: the calendar, a day or another note chosen while it was being deleted stays as it is.
  const onNoteDeleted = useCallback((noteId: string) => act({ type: "noteDeleted", noteId }), [act]);

  // A personal note for the day (it is written on this page, so there is no reading source to claim); an unsaved
  // entry that already holds something is kept as it is.
  const onNewNote = useCallback(
    (journalDate: string, prompt?: string) => {
      markNavigation();
      setCreateError(null);
      setReflectionPrompt(prompt ?? null);
      updateEntryDraft((draft) => restartEntryDraft(draft, { journalDate, source: null }));
      setComposedId(null);
      setComposing(true);
      go({ stage: "day", date: journalDate, noteId: null });
    },
    [updateEntryDraft, go, markNavigation]
  );
  // An untouched entry moves with the selected day.
  useEffect(() => {
    if (composing && !composedId) updateEntryDraft((draft) => restartEntryDraft(draft, { journalDate: selectedDate, source: null }));
  }, [composing, composedId, selectedDate, updateEntryDraft]);

  const onEntrySaved = useCallback(
    (noteId: string, journalDate: string) => {
      setComposing(false);
      setComposedId(null);
      go({ stage: "note", date: journalDate, noteId });
    },
    [go]
  );

  // The first opening makes the reading an editable entry (once, on the server), then it opens like any note.
  const onOpenReading = useCallback(
    async (entry: JournalReadingEntry) => {
      markNavigation();
      const epoch = navigationEpoch();
      setCreateError(null);
      try {
        const { id } = await openReadingEntry(entry.id);
        if (!mounted.current || navigationEpoch() !== epoch) return;
        onOpenNote(String(id), entry.journal_date);
      } catch {
        if (mounted.current && navigationEpoch() === epoch) {
          setCreateError("This reading couldn't be opened. Check your connection and try again.");
        }
      }
    },
    [openReadingEntry, onOpenNote, markNavigation, navigationEpoch]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-sm text-[color:var(--foreground-muted)]">
          Loading notes…
        </p>
        <AccountControl variant="page" />
      </div>
    );
  }

  // Signed in, but Convex finished without accepting the session (offline, or the token was refused).
  if (user && !ready) {
    return (
      <>
        <AccountControl variant="page" />
        <div
          role="alert"
          className="panel-card mx-auto flex max-w-xl flex-col items-center gap-4 rounded-[1.5rem] px-6 py-8 text-center"
        >
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em]">Couldn&apos;t connect to your notes</h1>
            <p className="mt-2 text-sm text-[color:var(--foreground-muted)]">
              You&apos;re signed in, but your account couldn&apos;t be connected to the notes service. Check your
              connection and reload, or sign out and back in from the account menu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center rounded-full border-2 border-[color:var(--surface-border)] bg-[color:var(--surface-button-active)] px-4 text-sm font-bold text-[color:var(--surface-button-active-text)] shadow-[var(--surface-shadow-soft)]"
          >
            Reload
          </button>
        </div>
      </>
    );
  }

  const activeEntry = journal?.find((entry) => entry.kind === "note" && entry.id === activeDraftId);
  const authorLabel = activeEntry && activeEntry.kind === "note" ? activeEntry.author_label : viewerLabel;

  const noteError = createError ? (
    <p role="alert" className="mb-3 text-sm font-semibold text-[color:var(--accent-rubric)]">
      {createError}
    </p>
  ) : null;
  const notePane = openNote ? (
    <>
    {noteError}
    <JournalNoteEditor
      key={openNote.id}
      note={openNote}
      authorLabel={authorLabel}
      showDate={false}
      onClose={onCloseNote}
      onDeleted={onNoteDeleted}
      onDateChange={(date) => onOpenNote(openNote.id, date)}
      readingOptions={logOptions}
    />
    </>
  ) : openNoteLoading ? (
    <p role="status" className="text-sm text-[color:var(--foreground-muted)]">
      Loading note…
    </p>
  ) : view.noteId !== null ? (
    noteError ?? (
      <p role="alert" className="text-sm text-[color:var(--foreground-muted)]">
        This note couldn&apos;t be opened here.
      </p>
    )
  ) : null;

  const historyLoaded = journal !== undefined && readingLog !== undefined;
  const closeComposer = () => {
    markNavigation();
    setComposing(false);
    setComposedId(null);
  };
  const composerHeading = (
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-display text-base font-extrabold tracking-[-0.02em]">New entry</h3>
      <button
        type="button"
        onClick={closeComposer}
        className="surface-button inline-flex h-11 items-center rounded-full border-2 px-4 text-sm font-semibold lg:h-9"
      >
        Close
      </button>
    </div>
  );
  const composedNote = composedId && activeNote?.id === composedId ? activeNote : null;
  const dayActions = composing ? (
    <section aria-label="New entry" className="panel-card rounded-[1.25rem] p-4">
      {reflectionPrompt ? <p className="mb-4 font-serif text-lg text-[color:var(--foreground-muted)]">{reflectionPrompt}</p> : null}
      {composedId ? (
        composedNote ? (
          <JournalNoteEditor
            key={editorKeyFor(composedId)}
            note={composedNote}
            showDate={false}
            readingOptions={logOptions}
            heading={composerHeading}
            onDeleted={closeComposer}
          />
        ) : (
          <p role="status" className="text-sm text-[color:var(--foreground-muted)]">
            Loading note…
          </p>
        )
      ) : (
        <JournalNoteEditor
          key={entryDraft.requestId}
          note={null}
          showDate={false}
          readingOptions={logOptions}
          autoFocus={!belowLg}
          onSaved={onEntrySaved}
          heading={composerHeading}
        />
      )}
    </section>
  ) : null;

  return (
    <>
    <DeviceSyncStatus />
    <UnsavedNoteRecovery
      onRecovered={() => {
        setSearchQuery("");
        setSearchGroup("");
        onNewNote(selectedDate);
      }}
    />
    <JournalWorkspace
      layout={belowLg ? "phone" : "desktop"}
      status={historyLoaded ? "ready" : "loading"}
      entries={entries}
      today={today}
      stage={view.stage}
      selectedDate={selectedDate}
      onSelectDate={onSelectDate}
      selectedKey={view.noteId !== null ? `note:${view.noteId}` : null}
      onOpenNote={onOpenNote}
      onOpenReading={(entry) => void onOpenReading(entry)}
      onCloseNote={onCloseNote}
      onShowCalendar={onShowCalendar}
      onNewNote={onNewNote}
      createError={createError}
      notePane={notePane}
      headerAccessory={<AccountControl variant="page" />}
      modeSwitch={<JournalLibrarySwitch current="journal" />}
      dayActions={view.stage === "note" ? undefined : dayActions}
      search={
        <JournalSearchBar
          query={searchQuery}
          onQuery={changeSearchQuery}
          group={searchGroup}
          onGroup={changeSearchGroup}
          groups={groups}
        />
      }
      results={
        searching ? (
          <>
          {createError ? (
            <p role="alert" className="text-sm font-semibold text-[color:var(--accent-rubric)]">
              {createError}
            </p>
          ) : null}
          <JournalSearchResults
            hits={searchHits}
            loading={searchLoading}
            failed={searchFailed}
            partial={
              [
                searchLimited ? "Matches inside note text stop at 50 notes; add a word to narrow them." : null,
                searchPartial
                  ? searchGroup
                    ? "Only your most recent notes were searched."
                    : "These results may be incomplete."
                  : null,
              ]
                .filter(Boolean)
                .join(" ") || null
            }
            selectedId={view.noteId}
            onOpenNote={onOpenNote}
          />
          </>
        ) : undefined
      }
      goalControls={user
        ? { goals: goals ?? DEFAULT_JOURNAL_GOALS, loading: goals === undefined, onSave: saveGoals }
        : { goals: device.data.journalGoals ?? DEFAULT_JOURNAL_GOALS, loading: !device.loaded,
            saveErrorMessage: "Your goals couldn't be saved on this device. Your changes are still here. Allow browser storage or free some space and try again.",
            onSave: async targets => deviceStudy.saveJournalGoals(targets) }}
    />
    </>
  );
}
