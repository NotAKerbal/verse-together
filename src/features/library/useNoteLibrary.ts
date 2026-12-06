"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, usePaginatedQuery, useQueries, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DEFAULT_NOTE_TITLE, markdownExcerpt, noteTitleLine } from "../../../convex/noteJournal";
import { MAX_LINK_LENGTH, wikiTitleKey, type NoteLinkIndex } from "../../../shared/noteLinks";
import { noteLinkIndex } from "../../../convex/noteMarkdown";
import { useInsightBuilder } from "../insights/InsightBuilderProvider";
import { searchTerms } from "../../../convex/noteSearch";
import { deviceStudy, type DeviceNote } from "../notes/deviceStudy";
import { useConvexSignedIn } from "../notes/useConvexSignedIn";
import { useDeviceStudy } from "../notes/useDeviceStudy";
import type { InsightDraftSummary } from "@/lib/appData";
import type { LibraryFolder, LibraryNote } from "./noteLibrary";

type FolderId = Id<"noteFolders">;
type DraftId = Id<"insightDrafts">;
type CloudWorkspace = {
  folders: { id: string; name: string; parent_folder_id: string | null }[];
  assignments: { draft_id: string; folder_id: string }[];
};
type CloudIndexRow = NoteLinkIndex & { id: string; has_text?: boolean; title_text?: string };

const EMPTY_INDEX: NoteLinkIndex = { verses: [], links: [], tags: [] };
const INDEX_PAGE = 25;

function plainWikiLinks(text: string): string {
  return text.replace(/\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/g, (_, target: string, shown?: string) => (shown?.trim() || target).trim());
}

function titleText(line: string | null | undefined, shown: string): string {
  return line && line.length <= MAX_LINK_LENGTH ? line : shown;
}

function isReadingOnly(draft: InsightDraftSummary, hasText: boolean): boolean {
  return !!draft.reading_at && !hasText;
}

export type NoteFolderActions = {
  createFolder: (name: string, parentId: string | null) => Promise<string>;
  renameFolder: (id: string, name: string) => Promise<void>;
  moveFolder: (id: string, parentId: string | null) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;
  fileNote: (noteId: string, folderId: string | null) => Promise<void>;
};

export function useNoteLibrary() {
  const { user, ready, loading } = useConvexSignedIn();
  const { drafts, draftsLoaded } = useInsightBuilder();
  const device = useDeviceStudy();
  const signedIn = !!user;
  const workspace = useQuery(api.noteFolders.getWorkspace, ready ? {} : "skip") as CloudWorkspace | undefined;
  const indexPages = usePaginatedQuery(api.noteLibrary.listMyNoteIndex, ready ? {} : "skip", { initialNumItems: INDEX_PAGE });
  const { status: indexStatus, loadMore } = indexPages;
  useEffect(() => {
    if (indexStatus === "CanLoadMore") loadMore(INDEX_PAGE);
  }, [indexStatus, loadMore]);
  const cloudIndex = indexStatus === "LoadingFirstPage" ? undefined : (indexPages.results as CloudIndexRow[]);

  const createFolderMutation = useMutation(api.noteFolders.createFolder);
  const renameFolderMutation = useMutation(api.noteFolders.renameFolder);
  const moveFolderMutation = useMutation(api.noteFolders.moveFolder);
  const deleteFolderMutation = useMutation(api.noteFolders.deleteFolder);
  const assignMutation = useMutation(api.noteFolders.assignDraftFolder);

  const folders = useMemo<LibraryFolder[] | undefined>(() => {
    if (signedIn) {
      return workspace?.folders.map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parent_folder_id }));
    }
    if (!device.loaded) return undefined;
    return (device.data.folders ?? [])
      .filter((folder) => folder.owner === null)
      .map((folder) => ({ id: folder.id, name: folder.name, parentId: folder.parent_id }));
  }, [signedIn, workspace, device.loaded, device.data.folders]);

  const notes = useMemo<LibraryNote[] | undefined>(() => {
    if (!draftsLoaded) return undefined;
    if (signedIn && (workspace === undefined || cloudIndex === undefined)) return undefined;
    const folderOf = new Map<string, string>();
    const indexOf = new Map<string, CloudIndexRow>();
    if (signedIn) {
      workspace?.assignments.forEach((row) => folderOf.set(row.draft_id, row.folder_id));
      cloudIndex?.forEach((row) => indexOf.set(row.id, row));
    }
    return drafts.flatMap((draft) => {
        const local = signedIn ? null : (draft as DeviceNote);
        const rawExcerpt = local ? markdownExcerpt(local.markdown_body ?? "") : draft.excerpt ?? null;
        const excerpt = rawExcerpt && plainWikiLinks(rawExcerpt);
        const cloudRow = local ? undefined : indexOf.get(draft.id);
        const hasText = local ? !!local.markdown_body?.trim() : cloudRow?.has_text ?? true;
        if (isReadingOnly(draft, hasText)) return [];
        const { verses, links, tags } = local
          ? noteLinkIndex(local.markdown_body ?? "", local.source, local.tags)
          : cloudRow ?? { ...EMPTY_INDEX, tags: draft.tags };
        return [{
          id: draft.id,
          title: draft.title || DEFAULT_NOTE_TITLE,
          revision: draft.markdown_revision ?? 0,
          titleText: titleText(local ? noteTitleLine(local.markdown_body ?? "") : cloudRow?.title_text, draft.title),
          titleKey: wikiTitleKey(titleText(local ? noteTitleLine(local.markdown_body ?? "") : cloudRow?.title_text, draft.title)),
          excerpt,
          updatedAt: draft.updated_at,
          journalDate: draft.journal_date ?? draft.created_at.slice(0, 10),
          folderId: local ? local.folder_id ?? null : folderOf.get(draft.id) ?? null,
          verses,
          links,
          tags,
        }];
      });
  }, [draftsLoaded, signedIn, workspace, cloudIndex, drafts]);

  const createFolder = useCallback(
    async (name: string, parentId: string | null) => {
      if (!signedIn) return deviceStudy.createFolder(name, parentId).id;
      const { id } = await createFolderMutation({ name, parentFolderId: (parentId ?? undefined) as FolderId | undefined });
      return String(id);
    },
    [signedIn, createFolderMutation]
  );
  const renameFolder = useCallback(
    async (id: string, name: string) => {
      if (!signedIn) return deviceStudy.renameFolder(id, name);
      await renameFolderMutation({ folderId: id as FolderId, name });
    },
    [signedIn, renameFolderMutation]
  );
  const moveFolder = useCallback(
    async (id: string, parentId: string | null) => {
      if (!signedIn) return deviceStudy.moveFolder(id, parentId);
      await moveFolderMutation({ folderId: id as FolderId, parentFolderId: (parentId ?? undefined) as FolderId | undefined });
    },
    [signedIn, moveFolderMutation]
  );
  const deleteFolder = useCallback(
    async (id: string) => {
      if (!signedIn) return deviceStudy.deleteFolder(id);
      await deleteFolderMutation({ folderId: id as FolderId });
    },
    [signedIn, deleteFolderMutation]
  );
  const fileNote = useCallback(
    async (noteId: string, folderId: string | null) => {
      if (!signedIn) return deviceStudy.assignNoteFolder(noteId, folderId);
      await assignMutation({ draftId: noteId as DraftId, folderId: (folderId ?? undefined) as FolderId | undefined });
    },
    [signedIn, assignMutation]
  );

  const actions = useMemo<NoteFolderActions>(
    () => ({ createFolder, renameFolder, moveFolder, deleteFolder, fileNote }),
    [createFolder, renameFolder, moveFolder, deleteFolder, fileNote]
  );

  return {
    notes,
    folders,
    actions,
    loading: loading || notes === undefined || folders === undefined,
    disconnected: signedIn && !loading && !ready,
    indexComplete: !signedIn || indexStatus === "Exhausted",
    storageError: signedIn ? null : device.error,
  };
}

const SEARCH_DELAY_MS = 250;

export type BodySearch = { matches: ReadonlySet<string>; pending: boolean };

const NO_MATCHES: ReadonlySet<string> = new Set();

export function useLibraryBodySearch(query: string): BodySearch {
  const { user, ready } = useConvexSignedIn();
  const { drafts } = useInsightBuilder();
  const current = query.trim();
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(current), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [current]);
  const terms = useMemo(() => searchTerms(settled), [settled]);
  const queries = useMemo(() => {
    const request: Parameters<typeof useQueries>[0] = {};
    if (user && ready && terms.length) request.search = { query: api.insights.searchMyJournal, args: { query: settled } };
    return request;
  }, [user, ready, terms, settled]);
  const result = useQueries(queries).search as { results: { id: string }[] } | Error | undefined;
  const matches = useMemo(() => {
    if (!terms.length) return NO_MATCHES;
    if (user) return new Set(result && !(result instanceof Error) ? result.results.map((row) => row.id) : []);
    return new Set(
      drafts
        .filter((draft) => {
          const body = ((draft as DeviceNote).markdown_body ?? "").toLocaleLowerCase();
          return terms.every((term) => body.includes(term));
        })
        .map((draft) => draft.id)
    );
  }, [terms, user, result, drafts]);
  const fresh = settled === current;
  const waiting = !!user && ready && terms.length > 0 && result === undefined;
  return {
    matches: fresh ? matches : NO_MATCHES,
    pending: searchTerms(current).length > 0 && (!fresh || waiting),
  };
}
