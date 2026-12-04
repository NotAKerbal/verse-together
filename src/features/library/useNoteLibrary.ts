"use client";

import { useCallback, useMemo } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DEFAULT_NOTE_TITLE, markdownExcerpt } from "../../../convex/noteJournal";
import { noteLinkIndex, type NoteLinkIndex } from "../../../shared/noteLinks";
import { useInsightBuilder } from "../insights/InsightBuilderProvider";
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
type CloudIndexRow = NoteLinkIndex & { id: string };

const EMPTY_INDEX: NoteLinkIndex = { verses: [], links: [], tags: [] };

function plainWikiLinks(text: string): string {
  return text.replace(/\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/g, (_, target: string, shown?: string) => (shown?.trim() || target).trim());
}

function isReadingOnly(draft: InsightDraftSummary, excerpt: string | null): boolean {
  return !!draft.reading_at && !excerpt && draft.title === DEFAULT_NOTE_TITLE;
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
  const cloudIndex = useQuery(api.noteLibrary.listMyNoteIndex, ready ? {} : "skip") as CloudIndexRow[] | undefined;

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
    const indexOf = new Map<string, NoteLinkIndex>();
    if (signedIn) {
      workspace?.assignments.forEach((row) => folderOf.set(row.draft_id, row.folder_id));
      cloudIndex?.forEach((row) => indexOf.set(row.id, row));
    }
    return drafts.flatMap((draft) => {
        const local = signedIn ? null : (draft as DeviceNote);
        const rawExcerpt = local ? markdownExcerpt(local.markdown_body ?? "") : draft.excerpt ?? null;
        const excerpt = rawExcerpt && plainWikiLinks(rawExcerpt);
        if (isReadingOnly(draft, excerpt)) return [];
        const index = local
          ? noteLinkIndex(local.markdown_body ?? "", local.source, local.tags)
          : indexOf.get(draft.id) ?? { ...EMPTY_INDEX, tags: draft.tags };
        return [{
          id: draft.id,
          title: draft.title || DEFAULT_NOTE_TITLE,
          excerpt,
          updatedAt: draft.updated_at,
          journalDate: draft.journal_date ?? draft.created_at.slice(0, 10),
          folderId: local ? local.folder_id ?? null : folderOf.get(draft.id) ?? null,
          ...index,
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
    storageError: signedIn ? null : device.error,
  };
}
