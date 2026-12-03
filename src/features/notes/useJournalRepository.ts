"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { blockToMarkdown } from "../../../convex/noteJournal";
import type { InsightDraft, InsightDraftSummary, InsightVisibility } from "@/lib/appData";
import { deviceStudy } from "@/features/notes/deviceStudy";
import { localDateKey, type NoteSource } from "@/features/notes/journal";
import { JournalOutbox, RevisionConflictError } from "@/features/notes/journalOutbox";
import { useDeviceStudy } from "@/features/notes/useDeviceStudy";
import type { CreateJournalEntry } from "@/features/notes/useEntryDraftStore";

export type NoteSaveStatus = "idle" | "saving" | "saved";

export type ScriptureBlockPayload = {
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

export type BlockUpdatePatch = {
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
};

type DraftId = Id<"insightDrafts">;
type BlockId = Id<"insightDraftBlocks">;

type UseJournalRepositoryOptions = {
  userId: string | null;
  convexReady: boolean;
  activeDraftId: string | null;
};

export function useJournalRepository({ userId, convexReady, activeDraftId }: UseJournalRepositoryOptions) {
  const isSignedIn = userId !== null;
  const canQuery = isSignedIn && convexReady;
  const device = useDeviceStudy();
  const localNotes = useMemo(() => device.data.notes.filter((note) => note.owner === null), [device.data]);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [deletingDraft, setDeletingDraft] = useState<InsightDraft | null>(null);

  const cloudDraftRows = useQuery(api.insights.listMyDrafts, canQuery ? {} : "skip") as
    | InsightDraftSummary[]
    | undefined;
  const draftRows = isSignedIn ? cloudDraftRows : device.loaded ? localNotes : undefined;

  const effectiveActiveDraftId =
    activeDraftId !== null && (draftRows === undefined || draftRows.some((draft) => draft.id === activeDraftId))
      ? activeDraftId
      : null;

  const activeDraftQuery = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (canQuery && effectiveActiveDraftId && !effectiveActiveDraftId.startsWith("device-")) {
      queries.draft = { query: api.insights.getDraft, args: { draftId: effectiveActiveDraftId as DraftId } };
    }
    return queries;
  }, [canQuery, effectiveActiveDraftId]);
  const activeDraftResult = useQueries(activeDraftQuery).draft as InsightDraft | null | Error | undefined;
  const activeDraft = !isSignedIn
    ? localNotes.find((note) => note.id === effectiveActiveDraftId) ?? null
    : activeDraftResult instanceof Error
      ? deletingDraft && deletingDraft.id === effectiveActiveDraftId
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

  const createNote = useCallback(
    async (options: { journalDate?: string; source?: NoteSource }): Promise<string> => {
      const created = await tracked(
        !isSignedIn
          ? Promise.resolve(deviceStudy.createNote({ journalDate: options.journalDate, source: options.source }))
          : createJournalNoteMutation({
              journalDate: options.journalDate ?? localDateKey(),
              source: options.source,
            })
      );
      const id = String(created.id);
      if (isSignedIn) await setActiveDraftMutation({ draftId: created.id as DraftId });
      return id;
    },
    [isSignedIn, createJournalNoteMutation, setActiveDraftMutation, tracked]
  );

  const createEntry = useCallback<CreateJournalEntry>(
    async (input) => {
      const result = await tracked<{ id: string | null; markdownRevision?: number | null }>(
        !isSignedIn ? Promise.resolve(deviceStudy.createEntry(input)) : createJournalEntryMutation(input)
      );
      return { id: result.id === null ? null : String(result.id), markdownRevision: result.markdownRevision ?? null };
    },
    [isSignedIn, createJournalEntryMutation, tracked]
  );

  const markDraftActive = useCallback(
    async (draftId: string) => {
      if (isSignedIn) await setActiveDraftMutation({ draftId: draftId as DraftId });
    },
    [isSignedIn, setActiveDraftMutation]
  );

  const renameDraft = useCallback(
    async (draftId: string, title: string) => {
      await tracked(renameDraftMutation({ draftId: draftId as DraftId, title }));
    },
    [renameDraftMutation, tracked]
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

  const deleteDraft = useCallback(
    async (draftId: string) => {
      if (activeDraft && activeDraft.id === draftId) setDeletingDraft(activeDraft);
      try {
        await journalOutbox.remove(draftId, () =>
          tracked<unknown>(
            !isSignedIn
              ? Promise.resolve(deviceStudy.remove("notes", draftId))
              : deleteDraftMutation({ draftId: draftId as DraftId })
          )
        );
      } finally {
        setDeletingDraft((current) => (current?.id === draftId ? null : current));
      }
    },
    [isSignedIn, activeDraft, deleteDraftMutation, journalOutbox, tracked]
  );

  const appendLocalText = useCallback(
    (noteId: string, text: string) => {
      const note = deviceStudy.getSnapshot().notes.find((row) => row.id === noteId);
      if (!note) throw new Error("Note not found on this device.");
      const pending = journalOutbox.get(noteId);
      const body = pending?.text ?? note.markdown_body ?? "";
      journalOutbox.edit(noteId, [body, text].filter(Boolean).join("\n\n"), note.markdown_revision ?? 0);
      journalOutbox.flush(noteId);
    },
    [journalOutbox]
  );

  const appendTextBlock = useCallback(
    async (draftId: string, text?: string, options?: { blankLineAfter?: boolean }) => {
      if (!isSignedIn) {
        appendLocalText(draftId, text ?? "");
        return;
      }
      await tracked(
        addBlockMutation({
          draftId: draftId as DraftId,
          type: "text",
          text: text?.trim() || undefined,
          blankLineAfter: options?.blankLineAfter,
        })
      );
    },
    [isSignedIn, appendLocalText, addBlockMutation, tracked]
  );

  const appendQuoteBlock = useCallback(
    async (
      draftId: string,
      text?: string,
      linkUrl?: string,
      options?: { highlightText?: string; highlightWordIndices?: number[] }
    ) => {
      if (!isSignedIn) {
        appendLocalText(draftId, `> ${(text ?? "").replace(/\n/g, "\n> ")}`);
        return;
      }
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
    },
    [isSignedIn, appendLocalText, addBlockMutation, tracked]
  );

  const appendScriptureBlock = useCallback(
    async (draftId: string, payload: ScriptureBlockPayload) => {
      if (!isSignedIn) {
        appendLocalText(
          draftId,
          blockToMarkdown({
            type: "scripture",
            text: payload.text ?? undefined,
            scriptureRef: payload,
          })
        );
        return;
      }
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
    },
    [isSignedIn, appendLocalText, appendScriptureBlockMutation, tracked]
  );

  const appendDictionaryBlock = useCallback(
    async (draftId: string, payload: DictionaryPayload) => {
      if (!isSignedIn) {
        appendLocalText(draftId, `### ${payload.word}\n\n${payload.entryText}`);
        return;
      }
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
    },
    [isSignedIn, appendLocalText, addBlockMutation, tracked]
  );

  const readStoredLocalNote = useCallback(
    (noteId: string): { body: string; revision: number } | null => {
      if (isSignedIn) return null;
      const note = deviceStudy.getSnapshot().notes.find((row) => row.id === noteId && row.owner === null);
      if (!note) throw new Error("That note isn't on this device any more.");
      return { body: note.markdown_body ?? "", revision: note.markdown_revision ?? 0 };
    },
    [isSignedIn]
  );

  const updateBlock = useCallback(
    async (blockId: string, patch: BlockUpdatePatch) => {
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
    async (draftId: string, blockIds: string[]) => {
      await tracked(
        reorderBlocksMutation({
          draftId: draftId as DraftId,
          blockIds: blockIds.map((id) => id as BlockId),
        })
      );
    },
    [reorderBlocksMutation, tracked]
  );

  const publishDraft = useCallback(
    async (draftId: string, title?: string, summary?: string) => {
      await tracked(
        publishDraftMutation({
          draftId: draftId as DraftId,
          title: title?.trim() || undefined,
          summary: summary?.trim() || undefined,
        })
      );
    },
    [publishDraftMutation, tracked]
  );

  return useMemo(
    () => ({
      deviceLoaded: device.loaded,
      draftRows,
      activeDraft,
      activeDraftResult,
      journalOutbox,
      saveStatus,
      lastSavedAt,
      createNote,
      createEntry,
      markDraftActive,
      renameDraft,
      saveDraftSettings,
      deleteDraft,
      appendTextBlock,
      appendQuoteBlock,
      appendScriptureBlock,
      appendDictionaryBlock,
      readStoredLocalNote,
      updateBlock,
      removeBlock,
      reorderBlocks,
      publishDraft,
    }),
    [
      device.loaded,
      draftRows,
      activeDraft,
      activeDraftResult,
      journalOutbox,
      saveStatus,
      lastSavedAt,
      createNote,
      createEntry,
      markDraftActive,
      renameDraft,
      saveDraftSettings,
      deleteDraft,
      appendTextBlock,
      appendQuoteBlock,
      appendScriptureBlock,
      appendDictionaryBlock,
      readStoredLocalNote,
      updateBlock,
      removeBlock,
      reorderBlocks,
      publishDraft,
    ]
  );
}
