"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAuth } from "@/lib/auth";
import { ReflectionDrafts } from "@/features/comeFollowMe/reflectionDrafts";
import type { InsightDraft, InsightDraftSummary, InsightVisibility } from "@/lib/appData";
import { localDateKey, type JournalNoteDocument, type NoteSource } from "@/features/notes/journal";
import type { JournalOutbox, OutboxEntry } from "@/features/notes/journalOutbox";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import { appendMarkdownChunk } from "../../../convex/noteJournal";
import {
  isPristineEntry,
  latestEntryForPage,
  restartEntryDraft,
  type EntryDefaults,
  type EntryDraft,
  type EntryDraftSaveResult,
  type EntrySaveState,
} from "@/features/notes/entryDraft";
import { useEntryDraftStore, type PromotedEntry } from "@/features/notes/useEntryDraftStore";
import { useJournalMigration } from "@/features/notes/useJournalMigration";
import { queueExcerpt } from "@/features/notes/noteExcerpts";
import { BELOW_LG_QUERY } from "@/features/notes/useBelowLg";
import {
  useJournalRepository,
  type BlockUpdatePatch,
  type DictionaryPayload,
  type NoteSaveStatus,
  type ScriptureBlockPayload,
} from "@/features/notes/useJournalRepository";
import {
  PageSourceProvider,
  usePageSource,
  type ReaderChapter,
  type ReaderChapterRegistration,
  type RegisteredNoteSource,
} from "./PageSourceContext";
import {
  DRAFT_FOCUS_TARGET,
  NotebookShellProvider,
  useNotebookShell,
  type EditorFocusRequest,
  type NotebookPanelView,
} from "./NotebookShellContext";

export {
  DRAFT_FOCUS_TARGET,
  useNotebookShell,
  usePageSource,
  type DictionaryPayload,
  type EditorFocusRequest,
  type NotebookPanelView,
  type NoteSaveStatus,
  type ReaderChapter,
  type ReaderChapterRegistration,
  type RegisteredNoteSource,
};

type InsightBuilderContextValue = {
  canUseInsights: boolean;
  isMobileOpen: boolean;
  isPanelOpen: boolean;
  openBuilder: () => void;
  closeBuilder: () => void;
  toggleMobileBuilder: () => void;
  togglePanel: () => void;
  panelView: NotebookPanelView;
  setPanelView: (view: NotebookPanelView) => void;
  openPanel: (view: NotebookPanelView) => void;
  isSheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  readerChapter: ReaderChapter | null;
  registerReaderChapter: () => ReaderChapterRegistration;
  entryDraft: EntryDraft;
  updateEntryDraft: (change: (draft: EntryDraft) => EntryDraft) => void;
  startEntry: (defaults: EntryDefaults) => void;
  openLog: (source: NoteSource | null, surface: "sheet" | "panel") => void;
  saveEntryDraft: () => Promise<EntryDraftSaveResult>;
  entrySave: EntrySaveState;
  openSavedEntry: () => { id: string; journalDate: string } | null;
  saveStatus: NoteSaveStatus;
  lastSavedAt: number | null;
  drafts: InsightDraftSummary[];
  activeDraftId: string | null;
  activeDraft: InsightDraft | null;
  isLoading: boolean;
  createDraft: (title?: string) => Promise<string | null>;
  switchDraft: (draftId: string) => Promise<void>;
  clearActiveDraft: () => void;
  renameDraft: (draftId: string, title: string) => Promise<void>;
  saveDraftSettings: (payload: { draftId: string; title?: string; tags?: string[]; visibility?: InsightVisibility }) => Promise<void>;
  deleteDraft: (draftId: string) => Promise<void>;
  addTextBlock: (text?: string) => Promise<void>;
  addQuoteBlock: (
    text?: string,
    linkUrl?: string,
    options?: { highlightText?: string; highlightWordIndices?: number[] }
  ) => Promise<void>;
  addDictionaryBlock: (payload: DictionaryPayload) => Promise<void>;
  appendScriptureBlock: (payload: ScriptureBlockPayload) => Promise<void>;
  addExcerptToNote: (markdown: string) => Promise<void>;
  noteOnPassage: (markdown: string, source: NoteSource | null, existing?: string | null | (() => Promise<string | null>)) => Promise<boolean>;
  updateBlock: (blockId: string, patch: BlockUpdatePatch) => Promise<void>;
  removeBlock: (blockId: string) => Promise<void>;
  reorderBlocks: (fromIndex: number, toIndex: number) => Promise<void>;
  publishDraft: (title?: string, summary?: string) => Promise<void>;
  dismissMobile: () => void;
  activeNote: JournalNoteDocument | null;
  currentSource: RegisteredNoteSource | null;
  registerNoteSource: (source: RegisteredNoteSource) => () => void;
  captureCurrentSource: () => NoteSource | null;
  createJournalNote: (options?: { journalDate?: string; source?: NoteSource | null; revealPanel?: boolean }) => Promise<string | null>;
  createJournalEntry: ReturnType<typeof useJournalRepository>["createEntry"];
  reflectionDrafts: ReflectionDrafts;
  journalOutbox: JournalOutbox;
  editorKeyFor: (noteId: string) => string;
  editorFocus: EditorFocusRequest;
  requestEditorFocus: (target: string) => void;
  registerDraftEditor: (token: object) => () => void;
  isDraftEditorLive: (token: object) => boolean;
  markNavigation: () => void;
  navigationEpoch: () => number;
  draftsLoaded: boolean;
};

const InsightBuilderContext = createContext<InsightBuilderContextValue | null>(null);
const ACTIVE_DRAFT_STORAGE_PREFIX = "vt_reader_active_draft_v1";
const PANEL_OPEN_STORAGE_PREFIX = "vt_notebook_panel_open_v1";
const NO_DRAFTS: InsightDraftSummary[] = [];

function InsightBuilderCore({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { ready: convexReady, loading: authLoading } = useConvexSignedIn();
  const userId = user?.id ?? null;
  const reflectionDrafts = useMemo(() => new ReflectionDrafts(userId), [userId]);

  const pageSource = usePageSource();
  const shell = useNotebookShell();
  useJournalMigration();

  const [activeDraftState, setActiveDraftState] = useState<{ key: string; id: string | null }>({
    key: `${ACTIVE_DRAFT_STORAGE_PREFIX}:device`,
    id: null,
  });
  const [provisionalNote, setProvisionalNote] = useState<JournalNoteDocument | null>(null);
  const [entryKeys, setEntryKeys] = useState<ReadonlyMap<string, string>>(() => new Map());

  const activeDraftStorageKey = useMemo(
    () => `${ACTIVE_DRAFT_STORAGE_PREFIX}:${userId ?? "device"}`,
    [userId]
  );
  const panelStorageKey = useMemo(() => `${PANEL_OPEN_STORAGE_PREFIX}:${userId ?? "device"}`, [userId]);

  const activeDraftStorageKeyRef = useRef(activeDraftStorageKey);
  useEffect(() => {
    activeDraftStorageKeyRef.current = activeDraftStorageKey;
  }, [activeDraftStorageKey]);

  const rawActiveDraftId = activeDraftState.key === activeDraftStorageKey ? activeDraftState.id : null;
  const setActiveDraftId = useCallback(
    (next: string | null | ((current: string | null) => string | null)) => {
      if (activeDraftStorageKeyRef.current !== activeDraftStorageKey) return;
      setActiveDraftState((prev) => {
        if (activeDraftStorageKeyRef.current !== activeDraftStorageKey) return prev;
        if (typeof next === "function" && prev.key !== null && prev.key !== activeDraftStorageKey) {
          return prev;
        }
        const current = prev.key === activeDraftStorageKey ? prev.id : null;
        return {
          key: activeDraftStorageKey,
          id: typeof next === "function" ? next(current) : next,
        };
      });
    },
    [activeDraftStorageKey]
  );

  const repo = useJournalRepository({ userId, convexReady, activeDraftId: rawActiveDraftId });
  const {
    deviceLoaded,
    draftRows,
    activeDraft,
    activeDraftResult,
    journalOutbox,
    createNote,
    createEntry,
    markDraftActive,
    deleteDraft: deleteDraftInRepo,
    appendTextBlock: appendTextBlockInRepo,
    appendQuoteBlock: appendQuoteBlockInRepo,
    appendScriptureBlock: appendScriptureBlockInRepo,
    appendDictionaryBlock: appendDictionaryBlockInRepo,
    readStoredLocalNote,
    reorderBlocks: reorderBlocksInRepo,
    publishDraft: publishDraftInRepo,
  } = repo;

  const { captureCurrentSource } = pageSource;
  const {
    panelView,
    isPanelOpen,
    isSheetOpen,
    openBuilder,
    setIsMobileOpen,
    setIsPanelOpen,
    restorePanelOpen,
    panelRequestCount,
    setPanelViewRaw,
    setSheetOpen,
    requestEditorFocus,
    markNavigation,
    navigationEpoch,
    hasLiveDraftEditors,
  } = shell;

  const activeDraftId =
    rawActiveDraftId !== null && (draftRows === undefined || draftRows.some((d) => d.id === rawActiveDraftId))
      ? rawActiveDraftId
      : null;

  const restoredStorageKeyRef = useRef<string | null>(null);
  const panelOpenRef = useRef(isPanelOpen);
  const sheetOpenRef = useRef(isSheetOpen);
  const panelRequestsSeenRef = useRef(0);
  useLayoutEffect(() => {
    panelOpenRef.current = isPanelOpen;
    sheetOpenRef.current = isSheetOpen;
  }, [isPanelOpen, isSheetOpen]);
  useLayoutEffect(() => {
    panelRequestsSeenRef.current = panelRequestCount();
  }, [activeDraftStorageKey, panelRequestCount]);

  const drafts = draftRows ?? NO_DRAFTS;
  const isLoading = draftRows === undefined || (activeDraftId !== null && activeDraft === undefined);

  useEffect(() => {
    if (!activeDraftStorageKey || !panelStorageKey) return;
    if (draftRows === undefined) return;
    if (restoredStorageKeyRef.current === activeDraftStorageKey) return;
    if (typeof window === "undefined") return;

    let restoredDraftId: string | null = null;
    try {
      const raw = window.localStorage.getItem(activeDraftStorageKey);
      const stored = raw?.trim() ?? "";
      if (stored && draftRows.some((d) => d.id === stored)) restoredDraftId = stored;
    } catch {
      restoredDraftId = null;
    }

    const hadNote = Boolean(activeDraftId || restoredDraftId);
    let nextPanelOpen = hadNote;
    try {
      const rawPanel = window.localStorage.getItem(panelStorageKey);
      nextPanelOpen = rawPanel === null ? hadNote : rawPanel === "1";
    } catch {
      nextPanelOpen = hadNote;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      restoredStorageKeyRef.current = activeDraftStorageKey;
      if (!activeDraftId && restoredDraftId) setActiveDraftId(restoredDraftId);
      const acted = panelRequestCount() !== panelRequestsSeenRef.current;
      panelRequestsSeenRef.current = panelRequestCount();
      restorePanelOpen(acted ? panelOpenRef.current : nextPanelOpen);
      if (!acted) return;
      try {
        window.localStorage.setItem(panelStorageKey, panelOpenRef.current ? "1" : "0");
      } catch {
        return;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeDraftStorageKey, panelStorageKey, draftRows, activeDraftId, setActiveDraftId, restorePanelOpen, panelRequestCount]);

  useEffect(() => {
    if (!activeDraftStorageKey || restoredStorageKeyRef.current !== activeDraftStorageKey || typeof window === "undefined") return;
    try {
      if (activeDraftId) window.localStorage.setItem(activeDraftStorageKey, activeDraftId);
      else window.localStorage.removeItem(activeDraftStorageKey);
    } catch {
      return;
    }
  }, [activeDraftId, activeDraftStorageKey]);

  useEffect(() => {
    if (!panelStorageKey || restoredStorageKeyRef.current !== activeDraftStorageKey || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(panelStorageKey, shell.isPanelOpen ? "1" : "0");
    } catch {
      return;
    }
  }, [shell.isPanelOpen, panelStorageKey, activeDraftStorageKey]);

  const activeNote = useMemo<JournalNoteDocument | null>(() => {
    if (!activeDraft) {
      const loading = !!user && activeDraftResult === undefined;
      return loading && provisionalNote && provisionalNote.id === activeDraftId ? provisionalNote : null;
    }
    const draft = activeDraft as InsightDraft & Partial<JournalNoteDocument>;
    if (typeof draft.markdown_body !== "string" || typeof draft.markdown_revision !== "number") return null;
    return {
      id: draft.id,
      title: draft.title,
      status: draft.status,
      markdown_body: draft.markdown_body,
      markdown_revision: draft.markdown_revision,
      markdown_canonical: draft.markdown_canonical ?? false,
      journal_date: draft.journal_date ?? draft.created_at.slice(0, 10),
      source: draft.source ?? null,
      reading_at: draft.reading_at ?? null,
      created_at: draft.created_at,
      updated_at: draft.updated_at,
    };
  }, [activeDraft, user, activeDraftResult, provisionalNote, activeDraftId]);

  const createJournalNote = useCallback(
    async (options?: { journalDate?: string; source?: NoteSource | null; revealPanel?: boolean }) => {
      const source = options?.source === undefined ? captureCurrentSource() : options.source;
      const id = await createNote({ journalDate: options?.journalDate, source: source ?? undefined });
      if (activeDraftStorageKeyRef.current !== activeDraftStorageKey) return id;
      setActiveDraftId(id);
      if (options?.revealPanel !== false) {
        setPanelViewRaw("notes");
        setIsPanelOpen(true);
      }
      await markDraftActive(id);
      return id;
    },
    [
      activeDraftStorageKey,
      captureCurrentSource,
      createNote,
      markDraftActive,
      setActiveDraftId,
      setIsPanelOpen,
      setPanelViewRaw,
    ]
  );

  const activateEntry = useCallback(
    (id: string) => {
      setActiveDraftId(id);
      void markDraftActive(id).catch(() => {});
    },
    [markDraftActive, setActiveDraftId]
  );

  const editorKeyFor = useCallback((noteId: string) => entryKeys.get(noteId) ?? noteId, [entryKeys]);

  const draftStillShown = useCallback(
    (since: number) => hasLiveDraftEditors() && navigationEpoch() === since,
    [hasLiveDraftEditors, navigationEpoch]
  );

  const activateShownEntry = useCallback(
    (id: string, since: number) => {
      if (draftStillShown(since)) activateEntry(id);
    },
    [activateEntry, draftStillShown]
  );

  const promoteEntry = useCallback(
    (entry: PromotedEntry) => {
      if (!draftStillShown(entry.navigation)) return false;
      journalOutbox.adopt(entry.id, entry.savedText, entry.revision, entry.text);
      const now = new Date().toISOString();
      setProvisionalNote({
        id: entry.id,
        title: "",
        status: "draft",
        markdown_body: entry.savedText,
        markdown_revision: entry.revision,
        markdown_canonical: true,
        journal_date: entry.journalDate,
        source: entry.source,
        reading_at: entry.logReading ? now : null,
        created_at: now,
        updated_at: now,
      });
      setEntryKeys((keys) => new Map(keys).set(entry.id, entry.requestId));
      setPanelViewRaw("notes");
      activateEntry(entry.id);
      return true;
    },
    [journalOutbox, activateEntry, draftStillShown, setPanelViewRaw]
  );

  const {
    entryDraft,
    getEntryDraft,
    hasUnsavedEntry,
    addExcerptToEntry,
    changeEntryDraft: updateEntryDraft,
    entrySave,
    saveEntryDraft,
    openSavedEntry,
  } = useEntryDraftStore({
    ownerId: userId,
    create: createEntry,
    activate: activateShownEntry,
    promote: promoteEntry,
    navigation: navigationEpoch,
    autosaveReady: !authLoading && (!user ? deviceLoaded : convexReady),
  });

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      const unsavedEntry = hasUnsavedEntry();
      if (!journalOutbox.hasUnsaved() && !unsavedEntry && !reflectionDrafts.hasUnsaved()) return;
      journalOutbox.flushAll();
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [journalOutbox, hasUnsavedEntry, reflectionDrafts]);

  const startEntry = useCallback(
    (defaults: EntryDefaults) => {
      markNavigation();
      updateEntryDraft((draft) => restartEntryDraft(draft, defaults));
      setPanelViewRaw("log");
    },
    [markNavigation, setPanelViewRaw, updateEntryDraft]
  );

  const openLog = useCallback(
    (source: NoteSource | null, surface: "sheet" | "panel") => {
      markNavigation();
      const today = isPristineEntry(getEntryDraft()) && source ? latestEntryForPage(drafts, source, localDateKey()) : null;
      if (today) {
        activateEntry(today.id);
        setPanelViewRaw("notes");
        if (surface === "panel") requestEditorFocus(today.id);
      } else {
        updateEntryDraft((draft) => restartEntryDraft(draft, { source, logReading: !!source }));
        setPanelViewRaw("log");
      }
      if (surface === "sheet") setSheetOpen(true);
      else setIsPanelOpen(true);
    },
    [
      activateEntry,
      drafts,
      getEntryDraft,
      markNavigation,
      requestEditorFocus,
      setIsPanelOpen,
      setPanelViewRaw,
      setSheetOpen,
      updateEntryDraft,
    ]
  );

  const createDraft = useCallback(async () => createJournalNote(), [createJournalNote]);

  const ensureActiveDraftId = useCallback(async () => {
    if (activeDraftId) return activeDraftId;
    return await createDraft();
  }, [activeDraftId, createDraft]);

  const switchDraft = useCallback(
    async (draftId: string) => {
      markNavigation();
      setActiveDraftId(draftId);
      await markDraftActive(draftId);
    },
    [markDraftActive, markNavigation, setActiveDraftId]
  );

  const clearActiveDraft = useCallback(() => {
    setActiveDraftId(null);
  }, [setActiveDraftId]);

  const deleteDraft = useCallback(
    async (draftId: string) => {
      await deleteDraftInRepo(draftId);
      setActiveDraftId((current) => (current === draftId ? null : current));
    },
    [deleteDraftInRepo, setActiveDraftId]
  );

  const addTextBlock = useCallback(
    async (text?: string) => {
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await appendTextBlockInRepo(draftId, text);
      openBuilder();
    },
    [appendTextBlockInRepo, ensureActiveDraftId, openBuilder]
  );

  const addQuoteBlock = useCallback(
    async (text?: string, linkUrl?: string, options?: { highlightText?: string; highlightWordIndices?: number[] }) => {
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await appendQuoteBlockInRepo(draftId, text, linkUrl, options);
      openBuilder();
    },
    [appendQuoteBlockInRepo, ensureActiveDraftId, openBuilder]
  );

  const appendScriptureBlock = useCallback(
    async (payload: ScriptureBlockPayload) => {
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await appendScriptureBlockInRepo(draftId, payload);
      openBuilder();
    },
    [appendScriptureBlockInRepo, ensureActiveDraftId, openBuilder]
  );

  const appendExcerpt = useCallback(
    async (markdown: string, toEntry: boolean) => {
      const excerpt = markdown.trim();
      if (!excerpt) throw new Error("Select some text to add.");
      let noteId = activeDraftId;
      if (toEntry) {
        const startsEntry = !hasLiveDraftEditors();
        noteId = await addExcerptToEntry(
          `${excerpt}\n\n`,
          startsEntry ? { source: captureCurrentSource(), journalDate: localDateKey() } : undefined
        );
        if (!noteId) {
          setPanelViewRaw("log");
          setIsPanelOpen(true);
          setIsMobileOpen(true);
          requestEditorFocus(DRAFT_FOCUS_TARGET);
          return;
        }
      }
      if (!noteId) return;
      const target = activeNote?.id === noteId ? activeNote : null;
      const summary = drafts.find((draft) => draft.id === noteId);
      if ((target && target.status !== "draft") || (summary && summary.status !== "draft")) {
        throw new Error("That note is published or archived, so it can't be changed. Open another note to add this.");
      }
      const stored =
        readStoredLocalNote(noteId) ??
        (target ? { body: target.markdown_body, revision: target.markdown_revision } : null);
      if (!queueExcerpt(journalOutbox, noteId, `${excerpt}\n\n`, stored)) {
        try {
          await appendTextBlockInRepo(noteId, excerpt, { blankLineAfter: true });
        } catch {
          throw new Error("Couldn't add that to your note. Try again.");
        }
      }
      openBuilder();
      requestEditorFocus(noteId);
    },
    [
      activeDraftId,
      activeNote,
      addExcerptToEntry,
      appendTextBlockInRepo,
      captureCurrentSource,
      drafts,
      hasLiveDraftEditors,
      journalOutbox,
      openBuilder,
      readStoredLocalNote,
      requestEditorFocus,
      setIsMobileOpen,
      setIsPanelOpen,
      setPanelViewRaw,
    ]
  );

  const addExcerptToNote = useCallback(
    (markdown: string) => appendExcerpt(markdown, panelView === "log" || activeDraftId === null),
    [activeDraftId, appendExcerpt, panelView]
  );

  const noteOnPassage = useCallback(
    async (markdown: string, source: NoteSource | null, existing?: string | null | (() => Promise<string | null>)) => {
      const excerpt = markdown.trim();
      if (!excerpt) throw new Error("Select some text to add.");
      const belowLg = typeof window !== "undefined" && window.matchMedia(BELOW_LG_QUERY).matches;
      const notebookShowing = belowLg ? isSheetOpen : isPanelOpen;
      const entryShown = panelView === "log" || activeDraftId === null;
      const startingEntry = getEntryDraft();
      const entryPristine = isPristineEntry(startingEntry);
      if (notebookShowing && !(entryShown && entryPristine)) {
        await appendExcerpt(excerpt, entryShown);
        return true;
      }
      if (!notebookShowing && !entryPristine) {
        await appendExcerpt(excerpt, true);
        return true;
      }
      const existingNoteId = typeof existing === "function" ? await existing() : existing;
      if (typeof existing === "function") {
        const entryNow = getEntryDraft();
        const panelMoved = (belowLg ? sheetOpenRef.current : panelOpenRef.current) !== notebookShowing;
        if (panelMoved || entryNow.requestId !== startingEntry.requestId || !isPristineEntry(entryNow)) return false;
      }
      if (existingNoteId) {
        markNavigation();
        setActiveDraftId(existingNoteId);
        openBuilder();
        requestEditorFocus(existingNoteId);
        await markDraftActive(existingNoteId);
        return true;
      }
      markNavigation();
      updateEntryDraft((draft) => {
        const base = restartEntryDraft(draft, { source, logReading: !!source, journalDate: localDateKey() });
        return { ...base, text: appendMarkdownChunk(base.text, `${excerpt}\n\n`) };
      });
      setPanelViewRaw("log");
      setIsPanelOpen(true);
      setIsMobileOpen(true);
      requestEditorFocus(DRAFT_FOCUS_TARGET);
      return true;
    },
    [
      activeDraftId,
      appendExcerpt,
      getEntryDraft,
      isPanelOpen,
      isSheetOpen,
      markDraftActive,
      markNavigation,
      openBuilder,
      panelView,
      requestEditorFocus,
      setActiveDraftId,
      setIsMobileOpen,
      setIsPanelOpen,
      setPanelViewRaw,
      updateEntryDraft,
    ]
  );

  const addDictionaryBlock = useCallback(
    async (payload: DictionaryPayload) => {
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await appendDictionaryBlockInRepo(draftId, payload);
      openBuilder();
    },
    [appendDictionaryBlockInRepo, ensureActiveDraftId, openBuilder]
  );

  const reorderBlocks = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (!activeDraft || fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      const ordered = [...activeDraft.blocks].sort((a, b) => a.order - b.order);
      if (fromIndex >= ordered.length || toIndex >= ordered.length) return;
      const [moved] = ordered.splice(fromIndex, 1);
      ordered.splice(toIndex, 0, moved);
      await reorderBlocksInRepo(
        activeDraft.id,
        ordered.map((b) => b.id)
      );
    },
    [activeDraft, reorderBlocksInRepo]
  );

  const publishDraft = useCallback(
    async (title?: string, summary?: string) => {
      if (!activeDraftId) return;
      await publishDraftInRepo(activeDraftId, title, summary);
      setActiveDraftId((current) => (current === activeDraftId ? null : current));
      if (activeDraftStorageKeyRef.current === activeDraftStorageKey) {
        setIsMobileOpen(false);
      }
    },
    [activeDraftId, activeDraftStorageKey, publishDraftInRepo, setActiveDraftId, setIsMobileOpen]
  );

  const value = useMemo<InsightBuilderContextValue>(
    () => ({
      canUseInsights: shell.canUseInsights,
      isMobileOpen: shell.isMobileOpen,
      isPanelOpen: shell.isPanelOpen,
      openBuilder: shell.openBuilder,
      closeBuilder: shell.closeBuilder,
      toggleMobileBuilder: shell.toggleMobileBuilder,
      togglePanel: shell.togglePanel,
      panelView: shell.panelView,
      setPanelView: shell.setPanelView,
      openPanel: shell.openPanel,
      isSheetOpen: shell.isSheetOpen,
      setSheetOpen: shell.setSheetOpen,
      readerChapter: pageSource.readerChapter,
      registerReaderChapter: pageSource.registerReaderChapter,
      entryDraft,
      updateEntryDraft,
      startEntry,
      openLog,
      saveEntryDraft,
      entrySave,
      openSavedEntry,
      saveStatus: repo.saveStatus,
      lastSavedAt: repo.lastSavedAt,
      drafts,
      activeDraftId,
      activeDraft: activeDraft ?? null,
      isLoading,
      createDraft,
      switchDraft,
      clearActiveDraft,
      renameDraft: repo.renameDraft,
      saveDraftSettings: repo.saveDraftSettings,
      deleteDraft,
      addTextBlock,
      addQuoteBlock,
      addDictionaryBlock,
      appendScriptureBlock,
      addExcerptToNote,
      noteOnPassage,
      updateBlock: repo.updateBlock,
      removeBlock: repo.removeBlock,
      reorderBlocks,
      publishDraft,
      dismissMobile: shell.dismissMobile,
      activeNote,
      currentSource: pageSource.currentSource,
      registerNoteSource: pageSource.registerNoteSource,
      captureCurrentSource: pageSource.captureCurrentSource,
      createJournalNote,
      createJournalEntry: createEntry,
      reflectionDrafts,
      journalOutbox,
      editorKeyFor,
      editorFocus: shell.editorFocus,
      requestEditorFocus: shell.requestEditorFocus,
      registerDraftEditor: shell.registerDraftEditor,
      isDraftEditorLive: shell.isDraftEditorLive,
      markNavigation: shell.markNavigation,
      navigationEpoch: shell.navigationEpoch,
      draftsLoaded: draftRows !== undefined,
    }),
    [
      shell,
      pageSource,
      entryDraft,
      updateEntryDraft,
      startEntry,
      openLog,
      saveEntryDraft,
      entrySave,
      openSavedEntry,
      repo.saveStatus,
      repo.lastSavedAt,
      repo.renameDraft,
      repo.saveDraftSettings,
      repo.updateBlock,
      repo.removeBlock,
      drafts,
      activeDraftId,
      activeDraft,
      isLoading,
      createDraft,
      switchDraft,
      clearActiveDraft,
      deleteDraft,
      addTextBlock,
      addQuoteBlock,
      addDictionaryBlock,
      appendScriptureBlock,
      addExcerptToNote,
      noteOnPassage,
      reorderBlocks,
      publishDraft,
      activeNote,
      createJournalNote,
      createEntry,
      reflectionDrafts,
      journalOutbox,
      editorKeyFor,
      draftRows,
    ]
  );

  return <InsightBuilderContext.Provider value={value}>{children}</InsightBuilderContext.Provider>;
}

export function InsightBuilderProvider({ children }: { children: React.ReactNode }) {
  return (
    <PageSourceProvider>
      <NotebookShellProvider>
        <InsightBuilderCore>{children}</InsightBuilderCore>
      </NotebookShellProvider>
    </PageSourceProvider>
  );
}

export function useInsightBuilder() {
  const ctx = useContext(InsightBuilderContext);
  if (!ctx) throw new Error("useInsightBuilder must be used within InsightBuilderProvider");
  return ctx;
}

export function useNoteOutboxEntry(outbox: JournalOutbox, noteId: string | null): OutboxEntry | undefined {
  const snapshot = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot, outbox.getSnapshot);
  return noteId ? snapshot.get(noteId) : undefined;
}
