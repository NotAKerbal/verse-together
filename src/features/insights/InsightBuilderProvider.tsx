"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useMutation, useQueries, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useAuth } from "@/lib/auth";
import type { InsightDraft, InsightDraftSummary, InsightVisibility } from "@/lib/appData";
import { isSafeSourceHref, localDateKey, type JournalNoteDocument, type NoteSource } from "@/features/notes/journal";
import { JournalOutbox, RevisionConflictError, type OutboxEntry } from "@/features/notes/journalOutbox";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import type { ReadingLogOption } from "@/features/notes/ReadingChip";
import {
  isPristineEntry,
  latestEntryForPage,
  restartEntryDraft,
  type EntryDefaults,
  type EntryDraft,
  type EntryDraftSaveResult,
  type EntrySaveState,
} from "@/features/notes/entryDraft";
import { deviceStudy } from "@/features/notes/deviceStudy";
import { useDeviceStudy } from "@/features/notes/useDeviceStudy";
import { useEntryDraftStore, type CreateJournalEntry, type PromotedEntry } from "@/features/notes/useEntryDraftStore";
import { blockToMarkdown } from "../../../convex/noteJournal";
import { queueExcerpt } from "@/features/notes/noteExcerpts";

/**
 * What the page being read says about itself. `href` defaults to the live URL (path, query and hash) at the
 * moment a note is created, so a note made mid-chapter links back to where the reader actually was.
 */
export type RegisteredNoteSource = Omit<NoteSource, "href"> & { href?: string };

type ScripturePayload = {
  volume: string;
  book: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  reference: string;
  text?: string | null;
};

export type DictionaryPayload = {
  edition: "1828" | "1844" | "1913" | "ETY";
  word: string;
  heading?: string | null;
  pronounce?: string | null;
  entryText: string;
};

export type NoteSaveStatus = "idle" | "saving" | "saved";

/** The two views of the notes panel: "log" is the unsaved entry (Log, New note), "notes" the saved ones. */
export type NotebookPanelView = "log" | "notes";

/** The chapter a chapter page is showing, so the panel's Log view can record it. */
export type ReaderChapter = {
  volume: string;
  book: string;
  chapter: number;
  reference: string;
  logOptions: ReadingLogOption[];
  /** The chapter's text has arrived (its verse count is known). */
  logReady: boolean;
};

/** One chapter page's hold on the panel's Log view; see registerReaderChapter. */
export type ReaderChapterRegistration = {
  update: (chapter: ReaderChapter) => void;
  unregister: () => void;
};

type InsightBuilderContextValue = {
  canUseInsights: boolean;
  /** Phone bottom sheet. */
  isMobileOpen: boolean;
  /** Desktop panel: expanded (true) or collapsed to the pill (false). Remembered per user. */
  isPanelOpen: boolean;
  openBuilder: () => void;
  closeBuilder: () => void;
  toggleMobileBuilder: () => void;
  togglePanel: () => void;
  panelView: NotebookPanelView;
  setPanelView: (view: NotebookPanelView) => void;
  /** Expands the desktop panel on the given view. */
  openPanel: (view: NotebookPanelView) => void;
  /** Phone Log and Notes sheet, opened from a chapter page's Log button. */
  isSheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  /** The chapter page most recently mounted (a page opening over another wins), or null on other pages. */
  readerChapter: ReaderChapter | null;
  /** Called once per mounted chapter header; update it as the chapter's details change, unregister on unmount. */
  registerReaderChapter: () => ReaderChapterRegistration;
  /**
   * The one unsaved journal entry (Log, New note, a Journal day's New note). It outlives the panel, so closing
   * and reopening keeps its text; it is cleared when the account changes and once it is saved.
   */
  entryDraft: EntryDraft;
  updateEntryDraft: (change: (draft: EntryDraft) => EntryDraft) => void;
  /** Starts the draft from these defaults unless it already holds something, and shows it in the panel. */
  startEntry: (defaults: EntryDefaults) => void;
  /**
   * The header's Log: the entry draft for `source` (logging reading of it), in the phone sheet or desktop panel.
   * Opening is immediate; nothing is stored until the entry is saved.
   */
  openLog: (source: NoteSource | null, surface: "sheet" | "panel") => void;
  /**
   * Saves the draft as one entry and makes it the active note; one save at a time, which a remounted composer
   * joins. Rejects with EntryDraftProblem before sending anything incomplete; otherwise resolves with the entry to
   * show, or null with the reason in entrySave (the draft keeps its text). See useEntryDraftStore.
   */
  saveEntryDraft: () => Promise<EntryDraftSaveResult>;
  /** The draft's save: in flight, or how the last one ended. Shared by every composer. */
  entrySave: EntrySaveState;
  /** After a conflict, or changes left behind by a save: activates the entry concerned and returns it to show. */
  openSavedEntry: () => { id: string; journalDate: string } | null;
  /** "saving" while any note write is in flight, "saved" right after one lands. */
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
  appendScriptureBlock: (payload: ScripturePayload) => Promise<void>;
  addExcerptToNote: (markdown: string) => Promise<void>;
  updateBlock: (
    blockId: string,
    patch: {
      text?: string;
      linkUrl?: string;
      highlightText?: string;
      highlightWordIndices?: number[];
      dictionaryMeta?: {
        edition: "1828" | "1844" | "1913" | "ETY";
        word: string;
        heading?: string | null;
        pronounce?: string | null;
      };
    }
  ) => Promise<void>;
  removeBlock: (blockId: string) => Promise<void>;
  reorderBlocks: (fromIndex: number, toIndex: number) => Promise<void>;
  publishDraft: (title?: string, summary?: string) => Promise<void>;
  /** Closes the phone flag only; the desktop panel keeps its own state. */
  dismissMobile: () => void;
  /** The active note's Markdown fields, as getDraft returns them (projected Markdown for older notes). */
  activeNote: JournalNoteDocument | null;
  /** The source the current reader or guide page registered, or null on other pages. */
  currentSource: RegisteredNoteSource | null;
  registerNoteSource: (source: RegisteredNoteSource) => () => void;
  /** The current source with its live href, ready to store; null when there is none or it isn't storable. */
  captureCurrentSource: () => NoteSource | null;
  /** A new private Markdown note. `source: null` makes a personal note even on a reader page. */
  createJournalNote: (options?: { journalDate?: string; source?: NoteSource | null }) => Promise<string | null>;
  /** Per-user pending text and save state for Markdown notes. */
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

export const DRAFT_FOCUS_TARGET = "draft";

export type EditorFocusRequest = { token: number; at: number; target: string | null };

const InsightBuilderContext = createContext<InsightBuilderContextValue | null>(null);
const ACTIVE_DRAFT_STORAGE_PREFIX = "vt_reader_active_draft_v1";
const PANEL_OPEN_STORAGE_PREFIX = "vt_notebook_panel_open_v1";
const NO_DRAFTS: InsightDraftSummary[] = [];

type DraftId = Id<"insightDrafts">;
type BlockId = Id<"insightDraftBlocks">;

export function InsightBuilderProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { ready: convexReady, loading: authLoading } = useConvexSignedIn();
  const canUseInsights = true;
  const device = useDeviceStudy();
  const localNotes = useMemo(() => device.data.notes.filter(note => note.owner === null), [device.data]);
  // Per-user queries wait until Convex has accepted the session token, not just the app session.
  const canQuery = !!user && convexReady;
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [panelView, setPanelView] = useState<NotebookPanelView>("notes");
  const [isSheetOpen, setSheetOpen] = useState(false);
  const draftEditors = useRef(new Set<object>());
  const navigation = useRef(0);
  const markNavigation = useCallback(() => {
    navigation.current += 1;
  }, []);
  const navigationEpoch = useCallback(() => navigation.current, []);
  const changeSheetOpen = useCallback(
    (open: boolean) => {
      if (!open) markNavigation();
      setSheetOpen(open);
    },
    [markNavigation]
  );
  const changePanelView = useCallback(
    (view: NotebookPanelView) => {
      if (view !== "log") markNavigation();
      setPanelView(view);
    },
    [markNavigation]
  );
  const [readerChapter, setReaderChapter] = useState<ReaderChapter | null>(null);
  const readerChaptersRef = useRef(new Map<number, ReaderChapter>());
  const readerChapterTokenRef = useRef(0);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [provisionalNote, setProvisionalNote] = useState<JournalNoteDocument | null>(null);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const activeDraftStorageKey = useMemo(
    () => `${ACTIVE_DRAFT_STORAGE_PREFIX}:${user?.id ?? "device"}`,
    [user?.id]
  );
  const panelStorageKey = useMemo(() => `${PANEL_OPEN_STORAGE_PREFIX}:${user?.id ?? "device"}`, [user?.id]);
  const hasRestoredActiveDraftRef = useRef(false);
  const hasRestoredPanelRef = useRef(false);

  const cloudDraftRows = useQuery(api.insights.listMyDrafts, canQuery ? {} : "skip") as
    | InsightDraftSummary[]
    | undefined;
  const draftRows = user ? cloudDraftRows : device.loaded ? localNotes : undefined;
  // getDraft fails once its note is gone (deleted here or elsewhere). useQueries reports that instead of throwing
  // during render, so a missing note reads as unavailable, like any other note that can't be opened.
  const activeDraftQuery = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (canQuery && activeDraftId && !activeDraftId.startsWith("device-")) {
      queries.draft = { query: api.insights.getDraft, args: { draftId: activeDraftId as DraftId } };
    }
    return queries;
  }, [canQuery, activeDraftId]);
  const activeDraftResult = useQueries(activeDraftQuery).draft as InsightDraft | null | Error | undefined;
  // The note being deleted stays on screen until its deletion settles: the server's answer to the delete and
  // its subscription's failure arrive together, a moment before the active note can be cleared.
  const [deletingDraft, setDeletingDraft] = useState<InsightDraft | null>(null);
  const activeDraft = !user ? localNotes.find(note => note.id === activeDraftId) ?? null :
    activeDraftResult instanceof Error
      ? deletingDraft && deletingDraft.id === activeDraftId
        ? deletingDraft
        : null
      : activeDraftResult;

  const setActiveDraftMutation = useMutation(api.insights.setActiveDraft);
  const renameDraftMutation = useMutation(api.insights.renameDraft);
  const saveDraftSettingsMutation = useMutation(api.insights.saveDraftSettings);
  const deleteDraftMutation = useMutation(api.insights.deleteDraft);
  const addBlockMutation = useMutation(api.insights.addBlock);
  const appendScriptureBlockMutation = useMutation(api.insights.appendScriptureBlock);
  const updateBlockMutation = useMutation(api.insights.updateBlock);
  const removeBlockMutation = useMutation(api.insights.removeBlock);
  const reorderBlocksMutation = useMutation(api.insights.reorderBlocks);
  const publishDraftMutation = useMutation(api.insights.publishDraft);
  const createJournalNoteMutation = useMutation(api.insights.createJournalNote);
  const createJournalEntryMutation = useMutation(api.insights.createJournalEntry);
  const saveJournalNoteMutation = useMutation(api.insights.saveJournalNote);

  // Saves go through a ref so the outbox, created once per user, always uses the current mutation and
  // refuses to save on behalf of someone who has since signed out or switched accounts.
  const userId = user?.id ?? null;
  const userIdRef = useRef(userId);
  const saveJournalNoteRef = useRef(saveJournalNoteMutation);
  useEffect(() => {
    userIdRef.current = userId;
    saveJournalNoteRef.current = saveJournalNoteMutation;
  }, [userId, saveJournalNoteMutation]);
  const journalOutbox = useMemo(() => {
    const owner = userId;
    return new JournalOutbox(async (noteId, markdownBody, expectedRevision) => {
      if (!owner && userIdRef.current === null) return deviceStudy.saveNote(noteId, markdownBody, expectedRevision);
      if (!owner || userIdRef.current !== owner) throw new Error("You were signed out before this note was saved.");
      try {
        const result = await saveJournalNoteRef.current({ draftId: noteId as DraftId, markdownBody, expectedRevision });
        return { markdownRevision: result.markdownRevision };
      } catch (error) {
        const data = error instanceof ConvexError ? (error.data as { code?: string; currentRevision?: number }) : null;
        if (data?.code === "REVISION_CONFLICT") {
          throw new RevisionConflictError(typeof data.currentRevision === "number" ? data.currentRevision : null);
        }
        throw error;
      }
    });
  }, [userId]);

  const [currentSource, setCurrentSource] = useState<RegisteredNoteSource | null>(null);
  const sourceTokenRef = useRef(0);
  const currentSourceRef = useRef<RegisteredNoteSource | null>(null);
  useEffect(() => {
    currentSourceRef.current = currentSource;
  }, [currentSource]);

  const registerNoteSource = useCallback((source: RegisteredNoteSource) => {
    const token = ++sourceTokenRef.current;
    setCurrentSource(source);
    return () => {
      // A newer page may already have registered; only the latest registration clears.
      if (sourceTokenRef.current === token) setCurrentSource(null);
    };
  }, []);

  const captureCurrentSource = useCallback((): NoteSource | null => {
    const registered = currentSourceRef.current;
    if (!registered) return null;
    let href = registered.href;
    if (typeof window !== "undefined") {
      const { pathname, search, hash } = window.location;
      if (!href || href.split(/[?#]/)[0] === pathname) href = `${pathname}${search}${hash}`;
    }
    const label = registered.label.trim().slice(0, 200);
    if (!href || !isSafeSourceHref(href) || !label) return null;
    const source: NoteSource = { kind: registered.kind, label, href };
    if (registered.volume) source.volume = registered.volume;
    if (registered.book) source.book = registered.book;
    if (registered.chapter !== undefined) source.chapter = registered.chapter;
    if (registered.verseStart !== undefined) source.verseStart = registered.verseStart;
    if (registered.verseEnd !== undefined) source.verseEnd = registered.verseEnd;
    return source;
  }, []);

  const drafts = draftRows ?? NO_DRAFTS;
  const isLoading = draftRows === undefined || (activeDraftId !== null && activeDraft === undefined);

  useEffect(() => {
    setActiveDraftId(null);
    hasRestoredActiveDraftRef.current = false;
    hasRestoredPanelRef.current = false;
  }, [activeDraftStorageKey]);

  useEffect(() => {
    if (!activeDraftStorageKey || !panelStorageKey) return;
    if (draftRows === undefined) return;
    if (hasRestoredActiveDraftRef.current) return;

    hasRestoredActiveDraftRef.current = true;
    if (typeof window === "undefined") return;
    let restoredDraftId: string | null = null;
    try {
      const raw = window.localStorage.getItem(activeDraftStorageKey);
      const stored = raw?.trim() ?? "";
      if (stored && draftRows.some((d) => d.id === stored)) restoredDraftId = stored;
    } catch {
      // ignore storage errors
    }
    if (!activeDraftId && restoredDraftId) setActiveDraftId(restoredDraftId);

    // The panel remembers whether it was expanded; someone who has never
    // collapsed it sees it expanded only when a note is already active.
    const hadNote = Boolean(activeDraftId || restoredDraftId);
    try {
      const rawPanel = window.localStorage.getItem(panelStorageKey);
      setIsPanelOpen(rawPanel === null ? hadNote : rawPanel === "1");
    } catch {
      setIsPanelOpen(hadNote);
    }
    hasRestoredPanelRef.current = true;
  }, [canUseInsights, activeDraftStorageKey, panelStorageKey, draftRows, activeDraftId]);

  useEffect(() => {
    if (!activeDraftStorageKey) return;
    if (!hasRestoredActiveDraftRef.current) return;
    if (typeof window === "undefined") return;
    try {
      if (activeDraftId) window.localStorage.setItem(activeDraftStorageKey, activeDraftId);
      else window.localStorage.removeItem(activeDraftStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [activeDraftId, activeDraftStorageKey]);

  useEffect(() => {
    if (!panelStorageKey || !hasRestoredPanelRef.current || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(panelStorageKey, isPanelOpen ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, [isPanelOpen, panelStorageKey]);

  useEffect(() => {
    if (draftRows === undefined) return;
    if (!activeDraftId) return;
    if (draftRows.some((d) => d.id === activeDraftId)) return;
    setActiveDraftId(null);
  }, [canUseInsights, draftRows, activeDraftId]);

  const openPanel = useCallback((view: NotebookPanelView) => {
    setPanelView(view);
    setIsPanelOpen(true);
  }, []);

  // Everything that writes to or asks for a note shows the Notes view (below lg, the /notes page).
  const openBuilder = useCallback(() => {
    markNavigation();
    setPanelView("notes");
    setIsMobileOpen(true);
    setIsPanelOpen(true);
  }, [markNavigation]);

  const registerReaderChapter = useCallback((): ReaderChapterRegistration => {
    const token = ++readerChapterTokenRef.current;
    const registered = readerChaptersRef.current;
    const showLatest = () => {
      let latest: ReaderChapter | null = null;
      let latestToken = -1;
      for (const [key, chapter] of registered) {
        if (key > latestToken) {
          latestToken = key;
          latest = chapter;
        }
      }
      setReaderChapter(latest);
    };
    return {
      update: (chapter) => {
        registered.set(token, chapter);
        showLatest();
      },
      unregister: () => {
        registered.delete(token);
        showLatest();
      },
    };
  }, []);

  const closeBuilder = useCallback(() => {
    markNavigation();
    setIsMobileOpen(false);
    setIsPanelOpen(false);
    setSheetOpen(false);
  }, [markNavigation]);

  const toggleMobileBuilder = useCallback(() => {
    setIsMobileOpen((prev) => !prev);
  }, []);

  const togglePanel = useCallback(() => {
    if (isPanelOpen) markNavigation();
    setIsPanelOpen(!isPanelOpen);
  }, [isPanelOpen, markNavigation]);

  const dismissMobile = useCallback(() => {
    setIsMobileOpen(false);
  }, []);

  const activeNote = useMemo<JournalNoteDocument | null>(() => {
    if (!activeDraft) {
      const loading = !!user && activeDraftResult === undefined;
      return loading && provisionalNote && provisionalNote.id === activeDraftId ? provisionalNote : null;
    }
    const draft = activeDraft as InsightDraft & Partial<JournalNoteDocument>;
    // An older backend without Markdown fields leaves the note unavailable to the Markdown editor.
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

  // Every write to a note passes through here so the UI can show one honest
  // "Saving... / Saved just now" line instead of per-field spinners.
  const tracked = useCallback(async <T,>(work: Promise<T>): Promise<T> => {
    setPendingSaves((n) => n + 1);
    try {
      const result = await work;
      setLastSavedAt(Date.now());
      return result;
    } finally {
      setPendingSaves((n) => Math.max(0, n - 1));
    }
  }, []);
  const saveStatus: NoteSaveStatus = pendingSaves > 0 ? "saving" : lastSavedAt ? "saved" : "idle";

  const createJournalNote = useCallback(
    async (options?: { journalDate?: string; source?: NoteSource | null }) => {
      const source = options?.source === undefined ? captureCurrentSource() : options.source;
      const created = await tracked(!user ? Promise.resolve(deviceStudy.createNote({ journalDate: options?.journalDate, source: source ?? undefined })) :
        createJournalNoteMutation({
          journalDate: options?.journalDate ?? localDateKey(),
          source: source ?? undefined,
        })
      );
      const id = String(created.id);
      setActiveDraftId(id);
      setPanelView("notes");
      setIsPanelOpen(true);
      if (user) await setActiveDraftMutation({ draftId: created.id as DraftId });
      return id;
    },
    [user, captureCurrentSource, createJournalNoteMutation, setActiveDraftMutation, tracked]
  );

  const createEntry = useCallback<CreateJournalEntry>(
    async (input) => {
      const result = await tracked<{ id: string | null; markdownRevision?: number | null }>(
        !user ? Promise.resolve(deviceStudy.createEntry(input)) : createJournalEntryMutation(input)
      );
      return { id: result.id === null ? null : String(result.id), markdownRevision: result.markdownRevision ?? null };
    },
    [user, createJournalEntryMutation, tracked]
  );
  const activateEntry = useCallback(
    (id: string) => {
      setActiveDraftId(id);
      if (user) void setActiveDraftMutation({ draftId: id as DraftId }).catch(() => {});
    },
    [user, setActiveDraftMutation]
  );
  const [entryKeys, setEntryKeys] = useState<ReadonlyMap<string, string>>(() => new Map());
  const editorKeyFor = useCallback((noteId: string) => entryKeys.get(noteId) ?? noteId, [entryKeys]);
  const [editorFocus, setEditorFocus] = useState<EditorFocusRequest>({ token: 0, at: 0, target: null });
  const requestEditorFocus = useCallback(
    (target: string) => setEditorFocus((current) => ({ token: current.token + 1, at: Date.now(), target })),
    []
  );
  const registerDraftEditor = useCallback((token: object) => {
    draftEditors.current.add(token);
    return () => {
      draftEditors.current.delete(token);
    };
  }, []);
  const isDraftEditorLive = useCallback((token: object) => draftEditors.current.has(token), []);
  const draftStillShown = useCallback(
    (since: number) => draftEditors.current.size > 0 && navigation.current === since,
    []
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
      setPanelView("notes");
      activateEntry(entry.id);
      return true;
    },
    [journalOutbox, activateEntry, draftStillShown]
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
    autosaveReady: !authLoading && (!user ? device.loaded : convexReady),
  });

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      const unsavedEntry = hasUnsavedEntry();
      if (!journalOutbox.hasUnsaved() && !unsavedEntry) return;
      journalOutbox.flushAll();
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [journalOutbox, hasUnsavedEntry]);

  const startEntry = useCallback(
    (defaults: EntryDefaults) => {
      markNavigation();
      updateEntryDraft((draft) => restartEntryDraft(draft, defaults));
      setPanelView("log");
    },
    [updateEntryDraft, markNavigation]
  );

  const openLog = useCallback(
    (source: NoteSource | null, surface: "sheet" | "panel") => {
      markNavigation();
      const today = isPristineEntry(getEntryDraft()) && source ? latestEntryForPage(drafts, source, localDateKey()) : null;
      if (today) {
        activateEntry(today.id);
        setPanelView("notes");
        if (surface === "panel") requestEditorFocus(today.id);
      } else {
        updateEntryDraft((draft) => restartEntryDraft(draft, { source, logReading: !!source }));
        setPanelView("log");
      }
      if (surface === "sheet") setSheetOpen(true);
      else setIsPanelOpen(true);
    },
    [updateEntryDraft, getEntryDraft, drafts, activateEntry, requestEditorFocus, markNavigation]
  );

  // Kept for every existing caller (reader, dictionary, notebook). New notes are Markdown journal notes for
  // today, tied to the page they were started from; the title comes from the note's first line, so the
  // old title argument no longer applies.
  const createDraft = useCallback(async () => createJournalNote(), [createJournalNote]);

  const ensureActiveDraftId = useCallback(async () => {
    if (activeDraftId) return activeDraftId;
    const createdId = await createDraft();
    return createdId;
  }, [activeDraftId, createDraft]);

  const switchDraft = useCallback(
    async (draftId: string) => {
      markNavigation();
      setActiveDraftId(draftId);
      if (user) await setActiveDraftMutation({ draftId: draftId as DraftId });
    },
    [user, setActiveDraftMutation, markNavigation]
  );

  const clearActiveDraft = useCallback(() => {
    setActiveDraftId(null);
  }, []);

  const renameDraft = useCallback(
    async (draftId: string, title: string) => {
      await tracked(renameDraftMutation({ draftId: draftId as DraftId, title }));
    },
    [renameDraftMutation, tracked]
  );

  // Published notes can't be deleted (the server refuses). The outbox holds the note's saves meanwhile and, once
  // it is gone, forgets its text, so no late save or unload warning outlives it.
  const deleteDraft = useCallback(
    async (draftId: string) => {
      if (activeDraft && activeDraft.id === draftId) setDeletingDraft(activeDraft);
      try {
        await journalOutbox.remove(draftId, () => tracked<unknown>(!user ? Promise.resolve(deviceStudy.remove("notes", draftId)) : deleteDraftMutation({ draftId: draftId as DraftId })));
        // Another note may have been chosen while this one was being deleted; that one stays active.
        setActiveDraftId((current) => (current === draftId ? null : current));
      } finally {
        setDeletingDraft((current) => (current?.id === draftId ? null : current));
      }
    },
    [user, activeDraft, deleteDraftMutation, journalOutbox, tracked]
  );

  const saveDraftSettings = useCallback(
    async (payload: { draftId: string; title?: string; tags?: string[]; visibility?: InsightVisibility }) => {
      await tracked(
        saveDraftSettingsMutation({
          draftId: payload.draftId as DraftId,
          title: payload.title?.trim() || undefined,
          tags: payload.tags?.map((tag) => tag.trim()).filter(Boolean) ?? undefined,
          visibility: payload.visibility,
        })
      );
    },
    [saveDraftSettingsMutation, tracked]
  );

  const appendLocalText = useCallback(async (text: string) => {
    const id = await ensureActiveDraftId();
    if (!id) return;
    const note = deviceStudy.getSnapshot().notes.find(row => row.id === id);
    if (!note) throw new Error("Note not found on this device.");
    const pending = journalOutbox.get(id);
    const body = pending?.text ?? note.markdown_body ?? "";
    journalOutbox.edit(id, [body, text].filter(Boolean).join("\n\n"), note.markdown_revision ?? 0);
    journalOutbox.flush(id);
    openBuilder();
  }, [ensureActiveDraftId, journalOutbox, openBuilder]);

  const addTextBlock = useCallback(
    async (text?: string) => {
      if (!user) return appendLocalText(text ?? "");
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await tracked(
        addBlockMutation({
          draftId: draftId as DraftId,
          type: "text",
          text: text?.trim() || undefined,
        })
      );
      openBuilder();
    },
    [user, appendLocalText, addBlockMutation, ensureActiveDraftId, openBuilder, tracked]
  );

  const addQuoteBlock = useCallback(
    async (text?: string, linkUrl?: string, options?: { highlightText?: string; highlightWordIndices?: number[] }) => {
      if (!user) return appendLocalText(`> ${(text ?? "").replace(/\n/g, "\n> ")}`);
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await tracked(
        addBlockMutation({
          draftId: draftId as DraftId,
          type: "quote",
          text: text?.trim() || undefined,
          highlightText: options?.highlightText?.trim() || undefined,
          highlightWordIndices: options?.highlightWordIndices,
          linkUrl: linkUrl?.trim() || undefined,
        })
      );
      openBuilder();
    },
    [user, appendLocalText, addBlockMutation, ensureActiveDraftId, openBuilder, tracked]
  );

  const appendScriptureBlock = useCallback(
    async (payload: ScripturePayload) => {
      if (!user) return appendLocalText(blockToMarkdown({
        type: "scripture",
        text: payload.text ?? undefined,
        scriptureRef: payload,
      }));
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await tracked(
        appendScriptureBlockMutation({
          draftId: draftId as DraftId,
          volume: payload.volume,
          book: payload.book,
          chapter: payload.chapter,
          verseStart: payload.verseStart,
          verseEnd: payload.verseEnd,
          reference: payload.reference,
          text: payload.text?.trim() || undefined,
        })
      );
      openBuilder();
    },
    [user, appendLocalText, appendScriptureBlockMutation, ensureActiveDraftId, openBuilder, tracked]
  );

  const addExcerptToNote = useCallback(
    async (markdown: string) => {
      const excerpt = markdown.trim();
      if (!excerpt) throw new Error("Select some text to add.");
      let noteId = activeDraftId;
      if (panelView === "log" || activeDraftId === null) {
        const startsEntry = draftEditors.current.size === 0;
        noteId = await addExcerptToEntry(
          `${excerpt}\n\n`,
          startsEntry ? { source: captureCurrentSource(), journalDate: localDateKey() } : undefined
        );
        if (!noteId) {
          setPanelView("log");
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
      let stored: { body: string; revision: number } | null = null;
      if (!user) {
        const note = deviceStudy.getSnapshot().notes.find((row) => row.id === noteId && row.owner === null);
        if (!note) throw new Error("That note isn't on this device any more.");
        stored = { body: note.markdown_body ?? "", revision: note.markdown_revision ?? 0 };
      } else if (target) {
        stored = { body: target.markdown_body, revision: target.markdown_revision };
      }
      if (!queueExcerpt(journalOutbox, noteId, `${excerpt}\n\n`, stored)) {
        try {
          await tracked(addBlockMutation({ draftId: noteId as DraftId, type: "text", text: excerpt, blankLineAfter: true }));
        } catch {
          throw new Error("Couldn't add that to your note. Try again.");
        }
      }
      openBuilder();
      requestEditorFocus(noteId);
    },
    [user, activeDraftId, activeNote, drafts, panelView, addExcerptToEntry, captureCurrentSource, openBuilder, journalOutbox, addBlockMutation, tracked, requestEditorFocus]
  );

  const addDictionaryBlock = useCallback(
    async (payload: DictionaryPayload) => {
      if (!user) return appendLocalText(`### ${payload.word}\n\n${payload.entryText}`);
      const draftId = await ensureActiveDraftId();
      if (!draftId) return;
      await tracked(
        addBlockMutation({
          draftId: draftId as DraftId,
          type: "dictionary",
          text: payload.entryText?.trim() || undefined,
          dictionaryMeta: {
            edition: payload.edition,
            word: payload.word?.trim() || "Dictionary entry",
            heading: payload.heading?.trim() || undefined,
            pronounce: payload.pronounce?.trim() || undefined,
          },
        })
      );
      openBuilder();
    },
    [user, appendLocalText, addBlockMutation, ensureActiveDraftId, openBuilder, tracked]
  );

  const updateBlock = useCallback(
    async (
      blockId: string,
      patch: {
        text?: string;
        linkUrl?: string;
        highlightText?: string;
        highlightWordIndices?: number[];
        dictionaryMeta?: {
          edition: "1828" | "1844" | "1913" | "ETY";
          word: string;
          heading?: string | null;
          pronounce?: string | null;
        };
      }
    ) => {
      await tracked(
        updateBlockMutation({
          blockId: blockId as BlockId,
          text: patch.text?.trim() || undefined,
          highlightText: patch.highlightText?.trim() || undefined,
          highlightWordIndices: patch.highlightWordIndices,
          linkUrl: patch.linkUrl?.trim() || undefined,
          dictionaryMeta: patch.dictionaryMeta
            ? {
                edition: patch.dictionaryMeta.edition,
                word: patch.dictionaryMeta.word?.trim() || "Dictionary entry",
                heading: patch.dictionaryMeta.heading?.trim() || undefined,
                pronounce: patch.dictionaryMeta.pronounce?.trim() || undefined,
              }
            : undefined,
        })
      );
    },
    [updateBlockMutation, tracked]
  );

  const removeBlock = useCallback(
    async (blockId: string) => {
      await tracked(removeBlockMutation({ blockId: blockId as BlockId }));
    },
    [removeBlockMutation, tracked]
  );

  const reorderBlocks = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (!activeDraft || fromIndex === toIndex) return;
      if (fromIndex < 0 || toIndex < 0) return;
      const ordered = [...activeDraft.blocks].sort((a, b) => a.order - b.order);
      if (fromIndex >= ordered.length || toIndex >= ordered.length) return;
      const [moved] = ordered.splice(fromIndex, 1);
      ordered.splice(toIndex, 0, moved);
      await tracked(
        reorderBlocksMutation({
          draftId: activeDraft.id as DraftId,
          blockIds: ordered.map((b) => b.id as BlockId),
        })
      );
    },
    [activeDraft, reorderBlocksMutation, tracked]
  );

  const publishDraft = useCallback(
    async (title?: string, summary?: string) => {
      if (!activeDraftId) return;
      await tracked(
        publishDraftMutation({
          draftId: activeDraftId as DraftId,
          title: title?.trim() || undefined,
          summary: summary?.trim() || undefined,
        })
      );
      setActiveDraftId(null);
      setIsMobileOpen(false);
    },
    [activeDraftId, publishDraftMutation, tracked]
  );

  const value = useMemo<InsightBuilderContextValue>(
    () => ({
      canUseInsights,
      isMobileOpen,
      isPanelOpen,
      openBuilder,
      closeBuilder,
      toggleMobileBuilder,
      togglePanel,
      panelView,
      setPanelView: changePanelView,
      openPanel,
      isSheetOpen,
      setSheetOpen: changeSheetOpen,
      readerChapter,
      registerReaderChapter,
      entryDraft,
      updateEntryDraft,
      startEntry,
      openLog,
      saveEntryDraft,
      entrySave,
      openSavedEntry,
      saveStatus,
      lastSavedAt,
      drafts,
      activeDraftId,
      activeDraft: activeDraft ?? null,
      isLoading,
      createDraft,
      switchDraft,
      clearActiveDraft,
      renameDraft,
      saveDraftSettings,
      deleteDraft,
      addTextBlock,
      addQuoteBlock,
      addDictionaryBlock,
      appendScriptureBlock,
      addExcerptToNote,
      updateBlock,
      removeBlock,
      reorderBlocks,
      publishDraft,
      dismissMobile,
      activeNote,
      currentSource,
      registerNoteSource,
      captureCurrentSource,
      createJournalNote,
      journalOutbox,
      editorKeyFor,
      editorFocus,
      requestEditorFocus,
      registerDraftEditor,
      isDraftEditorLive,
      markNavigation,
      navigationEpoch,
      draftsLoaded: draftRows !== undefined,
    }),
    [
      editorKeyFor,
      editorFocus,
      requestEditorFocus,
      registerDraftEditor,
      isDraftEditorLive,
      markNavigation,
      navigationEpoch,
      draftRows,
      dismissMobile,
      activeNote,
      currentSource,
      registerNoteSource,
      captureCurrentSource,
      createJournalNote,
      journalOutbox,
      canUseInsights,
      isMobileOpen,
      isPanelOpen,
      openBuilder,
      closeBuilder,
      toggleMobileBuilder,
      togglePanel,
      panelView,
      changePanelView,
      openPanel,
      isSheetOpen,
      changeSheetOpen,
      readerChapter,
      registerReaderChapter,
      entryDraft,
      updateEntryDraft,
      startEntry,
      openLog,
      saveEntryDraft,
      entrySave,
      openSavedEntry,
      saveStatus,
      lastSavedAt,
      drafts,
      activeDraftId,
      activeDraft,
      isLoading,
      createDraft,
      switchDraft,
      clearActiveDraft,
      renameDraft,
      saveDraftSettings,
      deleteDraft,
      addTextBlock,
      addQuoteBlock,
      addDictionaryBlock,
      appendScriptureBlock,
      addExcerptToNote,
      updateBlock,
      removeBlock,
      reorderBlocks,
      publishDraft,
    ]
  );

  return <InsightBuilderContext.Provider value={value}>{children}</InsightBuilderContext.Provider>;
}

export function useInsightBuilder() {
  const ctx = useContext(InsightBuilderContext);
  if (!ctx) throw new Error("useInsightBuilder must be used within InsightBuilderProvider");
  return ctx;
}

/** The pending text and save state for one note; re-renders only the caller when the outbox changes. */
export function useNoteOutboxEntry(outbox: JournalOutbox, noteId: string | null): OutboxEntry | undefined {
  const snapshot = useSyncExternalStore(outbox.subscribe, outbox.getSnapshot, outbox.getSnapshot);
  return noteId ? snapshot.get(noteId) : undefined;
}
