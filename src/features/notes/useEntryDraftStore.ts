"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ConvexError } from "convex/values";
import { appendMarkdownChunk } from "../../../convex/noteJournal";
import { newRequestId } from "./journal";
import {
  restartEntryDraft,
  type EntryDefaults,
  entryDraftInput,
  entryDraftProblem,
  EntryDraftProblem,
  freshEntryDraft,
  settleSavedEntryDraft,
  sameEntryDraft,
  type EntryDraft,
  type EntryDraftSaveResult,
  type EntrySaveState,
} from "./entryDraft";

export type CreateJournalEntry = (
  input: ReturnType<typeof entryDraftInput>
) => Promise<{ id: string | null; markdownRevision?: number | null }>;

export type PromotedEntry = {
  id: string;
  requestId: string;
  journalDate: string;
  source: EntryDraft["source"];
  logReading: boolean;
  savedText: string;
  revision: number;
  text: string;
  navigation: number;
};

export type ActivateEntry = (id: string, navigation: number) => void;

export type PromoteEntry = (entry: PromotedEntry) => boolean;

export function entryConflictOf(error: unknown): { id: string; journalDate: string } | null {
  if (!(error instanceof ConvexError)) return null;
  const data = error.data as { code?: unknown; id?: unknown; journalDate?: unknown } | null;
  if (data?.code !== "ENTRY_CONFLICT" || typeof data.id !== "string" || typeof data.journalDate !== "string") return null;
  return { id: data.id, journalDate: data.journalDate };
}

type Snapshot = { draft: EntryDraft; save: EntrySaveState };

const AUTOSAVE_STATES: EntrySaveState["status"][] = ["idle", "autosaved", "promoted"];

export class EntryDraftStore {
  private snapshot: Snapshot = { draft: freshEntryDraft(), save: { status: "idle" } };
  private inFlight: Promise<EntryDraftSaveResult> | null = null;

  private generation = 0;
  private savedDraft: EntryDraft | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private create: CreateJournalEntry,
    private activate: ActivateEntry,
    private promote: PromoteEntry | null = null,
    private navigation: () => number = () => 0
  ) {}

  connect(
    create: CreateJournalEntry,
    activate: ActivateEntry,
    promote: PromoteEntry | null = null,
    navigation: () => number = () => 0
  ) {
    this.create = create;
    this.activate = activate;
    this.promote = promote;
    this.navigation = navigation;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(next: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener();
  }

  change = (change: (draft: EntryDraft) => EntryDraft) => {
    const draft = change(this.snapshot.draft);
    if (draft === this.snapshot.draft) return;
    const settled = this.snapshot.save.status === "autosaved" || this.snapshot.save.status === "promoted";
    this.set({ draft, ...(settled ? { save: { status: "idle" } as EntrySaveState } : {}) });
  };

  reset() {
    this.generation += 1;
    this.inFlight = null;
    this.savedDraft = null;
    this.set({ draft: freshEntryDraft(), save: { status: "idle" } });
  }

  appendExcerpt = async (excerpt: string, defaults?: EntryDefaults): Promise<string | null> => {
    if (this.snapshot.save.status === "saving") {
      const saved = await this.save();
      if (!saved.id) throw new Error("Your entry couldn't be saved. Check the journal and try again.");
      return saved.id;
    }
    this.change((draft) => {
      const base = defaults ? restartEntryDraft(draft, defaults) : draft;
      return { ...base, text: appendMarkdownChunk(base.text, excerpt) };
    });
    return null;
  };

  hasUnsaved = () => (this.savedDraft !== null || this.snapshot.draft.text.trim() !== "") &&
    (!this.savedDraft || !sameEntryDraft(this.snapshot.draft, this.savedDraft));

  autosave = (): Promise<EntryDraftSaveResult> => {
    const { draft, save } = this.snapshot;
    if (!this.hasUnsaved() || entryDraftProblem(draft) || !AUTOSAVE_STATES.includes(save.status)) {
      return Promise.resolve({ id: null });
    }
    return this.beginSave(true);
  };

  save = (started: number = this.navigation()): Promise<EntryDraftSaveResult> => {
    if (this.inFlight && this.snapshot.save.status === "autosaving") {
      const generation = this.generation;
      return this.inFlight.then(() => (this.generation === generation ? this.save(started) : { id: null }));
    }
    return this.beginSave(false, started);
  };

  private beginSave(automatic: boolean, started: number = this.navigation()): Promise<EntryDraftSaveResult> {
    if (this.inFlight) return this.inFlight;
    const sent = this.snapshot.draft;
    const problem = entryDraftProblem(sent);
    if (problem) return Promise.reject(new EntryDraftProblem(problem));
    const generation = this.generation;
    this.set({ save: { status: automatic ? "autosaving" : "saving" } });
    const run = this.run(sent, generation, automatic, started).finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private async run(sent: EntryDraft, generation: number, automatic: boolean, started: number): Promise<EntryDraftSaveResult> {
    const current = () => this.generation === generation;

    const detach = () =>
      this.change((draft) => (draft.requestId === sent.requestId ? { ...draft, requestId: newRequestId() } : draft));
    let result: { id: string | null; markdownRevision?: number | null };
    try {
      result = await this.create(entryDraftInput(sent));
    } catch (error) {
      if (!current()) return { id: null };
      const conflict = entryConflictOf(error);
      if (conflict) {
        detach();
        this.set({ save: { status: "conflict", ...conflict } });
      } else {

        this.set({ save: { status: "failed" } });
      }
      return { id: null };
    }
    if (!current()) return { id: null };
    if (!result.id) {
      detach();
      this.set({ save: { status: "deleted" } });
      return { id: null };
    }
    const id = String(result.id);
    this.savedDraft = sent;
    if (this.tryPromote(id, sent, result.markdownRevision, started)) return { id, journalDate: sent.journalDate, promoted: true };
    if (automatic) {
      this.set({ save: sameEntryDraft(this.snapshot.draft, sent) ? { status: "autosaved", id, journalDate: sent.journalDate } : { status: "idle" } });
      return { id, journalDate: sent.journalDate };
    }
    const settled = settleSavedEntryDraft(this.snapshot.draft, sent);
    this.activate(id, started);
    if (settled.kept) {
      this.set({ draft: settled.draft, save: { status: "kept", id, journalDate: sent.journalDate } });
      return { id: null };
    }
    this.savedDraft = null;
    this.set({ draft: settled.draft, save: { status: "idle" } });
    return { id, journalDate: sent.journalDate };
  }

  private tryPromote(id: string, sent: EntryDraft, revision: number | null | undefined, started: number): boolean {
    const promote = this.promote;
    const draft = this.snapshot.draft;
    if (!promote || typeof revision !== "number") return false;
    if (!sameEntryDraft({ ...draft, text: sent.text }, sent)) return false;
    const accepted = promote({
      id,
      requestId: sent.requestId,
      journalDate: sent.journalDate,
      source: sent.source,
      logReading: sent.logReading,
      savedText: sent.text,
      revision,
      text: draft.text,
      navigation: started,
    });
    if (!accepted) return false;
    this.savedDraft = null;
    this.set({
      draft: freshEntryDraft({ source: sent.source, journalDate: sent.journalDate }),
      save: { status: "promoted", id, journalDate: sent.journalDate, requestId: sent.requestId },
    });
    return true;
  }

  openSavedEntry = (): { id: string; journalDate: string } | null => {
    const save = this.snapshot.save;
    if (save.status !== "conflict" && save.status !== "kept") return null;
    this.activate(save.id, this.navigation());
    return { id: save.id, journalDate: save.journalDate };
  };
}

export function useEntryDraftStore({
  ownerId,
  create,
  activate,
  promote = null,
  navigation,
  autosaveReady = false,
}: {
  ownerId: string | null;
  autosaveReady?: boolean;
  create: CreateJournalEntry;
  activate: ActivateEntry;
  promote?: PromoteEntry | null;
  navigation?: () => number;
}) {
  const [store] = useState(() => new EntryDraftStore(create, activate, promote, navigation));
  useEffect(() => {
    store.connect(create, activate, promote, navigation);
  }, [store, create, activate, promote, navigation]);
  useEffect(() => {
    store.reset();
  }, [store, ownerId]);
  const { draft, save } = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    if (!autosaveReady || !AUTOSAVE_STATES.includes(save.status)) return;
    const timer = setTimeout(() => void store.autosave(), 800);
    return () => clearTimeout(timer);
  }, [store, autosaveReady, draft, save]);
  const getEntryDraft = useCallback(() => store.getSnapshot().draft, [store]);
  return {
    entryDraft: draft,
    getEntryDraft,
    hasUnsavedEntry: store.hasUnsaved,
    addExcerptToEntry: store.appendExcerpt,
    changeEntryDraft: store.change,
    entrySave: save,
    saveEntryDraft: store.save,
    openSavedEntry: store.openSavedEntry,
  };
}
