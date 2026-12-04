import { ConvexError } from "convex/values";
import type { entryDraftInput } from "./entryDraft";
import type { InsightDraft } from "../../lib/appData";
import type {
  AnnotationChapter,
  AnnotationVerse,
  MarkColor,
  VerseAnnotation,
  VerseMarksPatch,
} from "../annotations/verseAnnotations";
import { annotationChapter } from "../annotations/verseAnnotations";
import type { GuideHighlightRecord } from "../comeFollowMe/guideAnchors";
import {
  sameGuideAnchor,
  annotationProblem,
  applyGuidePatch,
  applyVerseMarks,
  DEFAULT_UNDERLINE_COLOR,
  guideHighlightProblem,
  guidePatchProblem,
  verseMarksProblem,
  type GuideAnchorFields,
  type GuideAnnotationPatch,
} from "../../../convex/annotationRules";
import { deriveNoteTitle, markdownExcerpt, NOTE_MARKDOWN_MAX } from "../../../convex/noteJournal";
import { localDateKey, newRequestId, type NoteSource, type JournalEntry } from "./journal";
import { RevisionConflictError } from "./journalOutbox";
import { journalGoalsProblem, type JournalGoals } from "../../lib/journalGoals";

export const DEVICE_STUDY_KEY = "vt_device_study_v1";
type Owned = { owner: string | null };
export type DeviceNote = InsightDraft & Owned & { entry_snapshot?: string; folder_id?: string | null };
export type DeviceFolder = Owned & { id: string; name: string; parent_id: string | null; account_id?: string };
export type DeviceFolderImport = {
  owner: string;
  draft_id: string;
  folder: string;
  folder_device_id?: string;
  account_folder_id?: string;
};
export type DeviceFolderImportResult = {
  folders: string[];
  filings: string[];
  resolved?: { id: string; name: string; folderId: string }[];
};
export type DeviceFolderImportBatch = {
  folders: { id: string; name: string; accountId?: string; parentName?: string; parentAccountId?: string; parentDeviceId?: string }[];
  filings: { draftId: string; folderName: string; folderId?: string; folderDeviceId?: string }[];
};
const FOLDER_IMPORT_BATCH = 100;
const FILING_IMPORT_BATCH = 200;
const MAX_FOLDER_NAME_LENGTH = 120;
function entryFingerprint(note: DeviceNote): string {
  return JSON.stringify([note.markdown_body, note.markdown_revision, note.journal_date, note.source, note.reading_at]);
}

export type DeviceAnnotation = VerseAnnotation & AnnotationVerse & Owned;
/** A guest's annotated guide span: rows saved before guide underlines and notes have a highlight alone. */
export type DeviceHighlight = GuideHighlightRecord & Owned;
export type DeviceStudy = {
  version: 1;
  notes: DeviceNote[];
  annotations: DeviceAnnotation[];
  highlights: DeviceHighlight[];
  /** Guest targets stay on this device; signed-in accounts use their private cloud targets. */
  journalGoals?: JournalGoals;
  folders?: DeviceFolder[];
  folder_imports?: DeviceFolderImport[];
};
export const EMPTY_DEVICE_STUDY: DeviceStudy = { version: 1, notes: [], annotations: [], highlights: [] };
type StoragePort = Pick<Storage, "getItem" | "setItem">;

/** Writes reach storage before subscribers see success. Quota/private-mode failures keep the editor unsaved. */
export class DeviceStudyStore {
  private snapshot = EMPTY_DEVICE_STUDY;
  private raw: string | null = null;
  private listeners = new Set<() => void>();
  constructor(private storage: () => StoragePort) {}
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  refresh = () => {
    const raw = this.storage().getItem(DEVICE_STUDY_KEY);
    if (raw === this.raw) return;
    const value: unknown = raw ? JSON.parse(raw) : EMPTY_DEVICE_STUDY;
    if (
      !value ||
      typeof value !== "object" ||
      !("version" in value) ||
      value.version !== 1 ||
      !("notes" in value) ||
      !Array.isArray(value.notes) ||
      !("annotations" in value) ||
      !Array.isArray(value.annotations) ||
      !("highlights" in value) ||
      !Array.isArray(value.highlights)
    )
      throw new Error("Your device's study data couldn't be read.");
    this.raw = raw;
    this.snapshot = value as DeviceStudy;
    this.listeners.forEach((listener) => listener());
  };
  private write(change: (data: DeviceStudy) => DeviceStudy) {
    this.refresh();
    const next = change(this.snapshot);
    const raw = JSON.stringify(next);
    this.storage().setItem(DEVICE_STUDY_KEY, raw);
    this.raw = raw;
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }
  saveJournalGoals(goals: JournalGoals) {
    const problem = journalGoalsProblem(goals);
    if (problem) throw new Error(problem);
    this.write(data => ({ ...data, journalGoals: { ...goals } }));
  }
  createNote(input: {
    requestId?: string;
    markdownBody?: string;
    journalDate?: string;
    source?: NoteSource;
    logReading?: boolean;
  }, autosave = false) {
    const id = `device-${input.requestId ?? newRequestId()}`;
    this.write((data) => {
      if (data.notes.some((note) => note.id === id)) return data;
      const now = new Date().toISOString();
      const text = input.markdownBody ?? "";
      if (text.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long.");
      const note: DeviceNote = {
        id,
        owner: null,
        title: deriveNoteTitle(text),
        status: "draft",
        visibility: "private",
        tags: [],
        blocks: [],
        markdown_body: text,
        markdown_revision: 0,
        markdown_canonical: true,
        journal_date: input.journalDate ?? localDateKey(),
        source: input.source ?? null,
        reading_at: input.logReading ? now : null,
        created_at: now,
        updated_at: now,
        last_active_at: now,
      };
      if (autosave) note.entry_snapshot = entryFingerprint(note);
      return { ...data, notes: [note, ...data.notes] };
    });
    return { id };
  }
  private readonly entryRequests = new Set<string>();

  createEntry(input: ReturnType<typeof entryDraftInput>): { id: string | null; markdownRevision?: number } {
    const id = `device-${input.requestId}`;
    this.refresh();
    const existing = this.snapshot.notes.find(note => note.id === id && note.owner === null);
    if (!existing && this.entryRequests.has(id)) return { id: null };
    if (!existing) this.createNote(input, true);
    this.entryRequests.add(id);
    let markdownRevision = 0;
    this.write(data => {
      const note = data.notes.find(row => row.id === id && row.owner === null);
      if (!note) throw new Error("Note not found on this device.");
      if (existing && note.entry_snapshot !== entryFingerprint(note)) {
        throw new ConvexError({ code: "ENTRY_CONFLICT", id, journalDate: note.journal_date });
      }
      if (input.markdownBody.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long.");
      const next: DeviceNote = {
        ...note,
        markdown_body: input.markdownBody,
        title: deriveNoteTitle(input.markdownBody),
        markdown_revision: (note.markdown_revision ?? 0) + (note.markdown_body === input.markdownBody ? 0 : 1),
        journal_date: input.journalDate,
        source: input.source ?? null,
        reading_at: input.logReading ? note.reading_at ?? note.created_at : null,
      };
      next.entry_snapshot = entryFingerprint(next);
      markdownRevision = next.markdown_revision ?? 0;
      return { ...data, notes: data.notes.map(row => row.id === id ? next : row) };
    });
    return { id, markdownRevision };
  }

  saveNote(id: string, text: string, expectedRevision: number) {
    let revision = 0;
    this.write((data) => {
      const note = data.notes.find((row) => row.id === id && row.owner === null);
      if (!note) throw new Error("Note not found on this device.");
      if (note.markdown_revision !== expectedRevision) throw new RevisionConflictError(note.markdown_revision ?? 0);
      if (text.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long.");
      revision = expectedRevision + 1;
      return {
        ...data,
        notes: data.notes.map((row) =>
          row.id === id
            ? {
                ...row,
                markdown_body: text,
                title: deriveNoteTitle(text),
                markdown_revision: revision,
                updated_at: new Date().toISOString(),
              }
            : row,
        ),
      };
    });
    return { markdownRevision: revision };
  }
  setReading(id: string, reading: { source: NoteSource; journalDate: string } | null) {
    this.write((data) => ({
      ...data,
      notes: data.notes.map((note) => {
        if (note.id !== id || note.owner !== null) return note;
        if (!reading && !note.markdown_body?.trim()) throw new Error("Add a note before removing the reading.");
        return {
          ...note,
          source: reading?.source ?? note.source,
          journal_date: reading?.journalDate ?? note.journal_date,
          reading_at: reading ? (note.reading_at ?? new Date().toISOString()) : null,
          updated_at: new Date().toISOString(),
        };
      }),
    }));
  }
  remove(kind: "notes" | "annotations" | "highlights", id: string) {
    this.write((data) => ({ ...data, [kind]: data[kind].filter((row) => row.id !== id || row.owner !== null) }));
  }
  /** The full editor's save: the verse's note, highlight, and underline as given (an omitted mark is none). */
  saveAnnotation(target: AnnotationVerse, body: string, marks: { highlightColor?: MarkColor; underlineColor?: MarkColor } = {}) {
    const { highlightColor, underlineColor } = marks;
    const chapter = annotationChapter(target.volume, target.book, target.chapter);
    this.write((data) => {
      const existing = findDeviceAnnotation(data.annotations, chapter, target.verse);
      // Saving note text keeps spans; deliberately changing a whole-verse style replaces that kind.
      const textMarks = existing?.text_marks?.filter(mark => mark.kind === "highlight"
        ? (existing.highlight_color ?? undefined) === highlightColor
        : (existing.underline ? existing.underline_color ?? DEFAULT_UNDERLINE_COLOR : undefined) === underlineColor);
      const problem = annotationProblem(body, highlightColor, underlineColor !== undefined, textMarks);
      if (problem) throw new Error(problem);
      const now = new Date().toISOString();
      const row: DeviceAnnotation = {
        ...chapter,
        verse: target.verse,
        id: existing?.id ?? `device-${newRequestId()}`,
        body,
        ...(textMarks ? { text_marks: textMarks } : {}),
        highlight_color: highlightColor ?? null,
        underline: underlineColor !== undefined,
        underline_color: underlineColor ?? null,
        user_id: "device",
        owner: null,
        is_mine: true,
        visibility: "private",
        created_at: existing?.created_at ?? now,
        updated_at: now,
      };
      return { ...data, annotations: [...data.annotations.filter((item) => item.id !== row.id), row] };
    });
  }
  /**
   * Quick marks on this device: the account's setVerseMarks rule. Only the named marks change; each verse's
   * note stays as saved, and a verse left with no note and no mark is removed.
   */
  setVerseMarks(target: AnnotationChapter, verses: readonly number[], patch: VerseMarksPatch) {
    const unique = Array.from(new Set(verses));
    const problem = verseMarksProblem(unique, patch);
    if (problem) throw new Error(problem);
    const chapter = annotationChapter(target.volume, target.book, target.chapter);
    this.write((data) => {
      const now = new Date().toISOString();
      let annotations = data.annotations;
      for (const verse of unique) {
        const existing = findDeviceAnnotation(annotations, chapter, verse);
        const next = applyVerseMarks(
          existing
            ? {
                body: existing.body,
                highlightColor: existing.highlight_color,
                underline: existing.underline,
                underlineColor: existing.underline_color,
                textMarks: existing.text_marks,
              }
            : null,
          patch,
          patch.ranges?.find(range => range.verse === verse),
        );
        const rest = annotations.filter((row) => row !== existing);
        if (!next.keep) {
          annotations = rest;
          continue;
        }
        const row: DeviceAnnotation = {
          ...(existing ?? {
            ...chapter,
            verse,
            id: `device-${newRequestId()}`,
            body: "",
            user_id: "device",
            owner: null,
            is_mine: true,
            visibility: "private",
            created_at: now,
          }),
          text_marks: next.textMarks,
          highlight_color: next.highlightColor ?? null,
          underline: next.underline,
          underline_color: next.underlineColor ?? null,
          updated_at: now,
        };
        annotations = [...rest, row];
      }
      return { ...data, annotations };
    });
  }
  /** Highlight a guide span (the first guest API): the span's other marks and note stay as saved. */
  saveHighlight(input: GuideAnchorFields & { guide: string; highlightColor: MarkColor }) {
    this.setGuideAnnotation(input, { highlightColor: input.highlightColor });
  }
  /**
   * The guide's selection menu and editor on this device: the account's setGuideAnnotation rule. The span is
   * this device's span `id`, else the one with this exact anchor, else a new one; only the named fields change,
   * and a span left with no note and no mark is removed. Returns the span's id, or null once it is removed.
   */
  setGuideAnnotation(
    input: GuideAnchorFields & { guide: string },
    patch: GuideAnnotationPatch,
    id?: string,
  ): { id: string | null } {
    const problem = guideHighlightProblem(input) ?? guidePatchProblem(patch);
    if (problem) throw new Error(problem);
    let result: string | null = null;
    this.write((data) => {
      const existing =
        (id ? data.highlights.find((row) => row.id === id && row.owner === null && row.guide === input.guide) : undefined) ??
        data.highlights.find((row) => row.owner === null && row.guide === input.guide && sameGuideAnchor(row, input));
      if (id && !existing) throw new Error("Highlight not found on this device.");
      const next = applyGuidePatch(existing, patch);
      const rest = data.highlights.filter((row) => row !== existing);
      if (!next.keep) return { ...data, highlights: rest };
      const anchor: Omit<GuideHighlightRecord, "id" | "updatedAt"> = {
        guide: input.guide,
        part: input.part,
        startBlock: input.startBlock,
        startOffset: input.startOffset,
        endBlock: input.endBlock,
        endOffset: input.endOffset,
        exact: input.exact,
        prefix: input.prefix,
        suffix: input.suffix,
      };
      const row: DeviceHighlight = {
        // A saved span keeps its own anchor; a new one is the selection's.
        ...(existing ?? { ...anchor, owner: null, id: `device-${newRequestId()}` }),
        highlightColor: next.highlightColor ?? null,
        underlineColor: next.underlineColor ?? null,
        body: next.body,
        updatedAt: new Date().toISOString(),
      };
      result = row.id;
      return { ...data, highlights: [...rest, row] };
    });
    return { id: result };
  }
  createFolder(name: string, parentId: string | null = null) {
    const clean = folderName(name);
    const id = `device-folder-${newRequestId()}`;
    this.write((data) => {
      const folders = guestFolders(data);
      assertUniqueFolderName(folders, clean);
      if (parentId && !folders.some((folder) => folder.id === parentId)) throw new Error("Folder not found");
      return { ...data, folders: [...(data.folders ?? []), { id, name: clean, parent_id: parentId, owner: null }] };
    });
    return { id };
  }
  renameFolder(id: string, name: string) {
    const clean = folderName(name);
    this.write((data) => {
      const folders = guestFolders(data);
      if (!folders.some((folder) => folder.id === id)) throw new Error("Folder not found");
      assertUniqueFolderName(folders, clean, id);
      return { ...data, folders: (data.folders ?? []).map((folder) => (isGuestFolder(folder, id) ? { ...folder, name: clean } : folder)) };
    });
  }
  moveFolder(id: string, parentId: string | null) {
    this.write((data) => {
      const folders = guestFolders(data);
      if (!folders.some((folder) => folder.id === id)) throw new Error("Folder not found");
      if (parentId) {
        if (!folders.some((folder) => folder.id === parentId)) throw new Error("Folder not found");
        const parentOf = new Map(folders.map((folder) => [folder.id, folder.parent_id]));
        for (let current: string | null = parentId; current; current = parentOf.get(current) ?? null) {
          if (current === id) throw new Error("A folder can't go inside itself.");
        }
      }
      return { ...data, folders: (data.folders ?? []).map((folder) => (isGuestFolder(folder, id) ? { ...folder, parent_id: parentId } : folder)) };
    });
  }
  deleteFolder(id: string) {
    this.write((data) => {
      if (!guestFolders(data).some((folder) => folder.id === id)) throw new Error("Folder not found");
      return {
        ...data,
        folders: (data.folders ?? [])
          .filter((folder) => !isGuestFolder(folder, id))
          .map((folder) => (folder.owner === null && folder.parent_id === id ? { ...folder, parent_id: null } : folder)),
        notes: data.notes.map((note) => (note.owner === null && note.folder_id === id ? { ...note, folder_id: null } : note)),
      };
    });
  }
  assignNoteFolder(noteId: string, folderId: string | null) {
    this.write((data) => {
      if (!data.notes.some((note) => note.id === noteId && note.owner === null)) throw new Error("Note not found on this device.");
      if (folderId && !guestFolders(data).some((folder) => folder.id === folderId)) throw new Error("Folder not found");
      return {
        ...data,
        notes: data.notes.map((note) => (note.id === noteId && note.owner === null ? { ...note, folder_id: folderId } : note)),
      };
    });
  }
  /** Claim before uploading, so retries after sign-out can never send these records to another account. */
  claim(owner: string) {
    this.write((data) => ({
      ...data,
      notes: data.notes.map((row) => ({ ...row, owner: row.owner ?? owner })),
      annotations: data.annotations.map((row) => ({ ...row, owner: row.owner ?? owner })),
      highlights: data.highlights.map((row) => ({ ...row, owner: row.owner ?? owner })),
      ...(data.folders ? { folders: data.folders.map((row) => ({ ...row, owner: row.owner ?? owner })) } : {}),
    }));
  }
  acknowledge(kind: "notes" | "annotations" | "highlights", id: string, owner: string) {
    this.write((data) => ({ ...data, [kind]: data[kind].filter((row) => row.id !== id || row.owner !== owner) }));
  }
  acknowledgeNote(id: string, owner: string, draftId: string) {
    this.write((data) => {
      const note = data.notes.find((row) => row.id === id && row.owner === owner);
      const folder = note?.folder_id ? data.folders?.find((row) => row.id === note.folder_id && row.owner === owner) : undefined;
      return {
        ...data,
        notes: data.notes.filter((row) => row.id !== id || row.owner !== owner),
        ...(folder
          ? {
              folder_imports: [
                ...(data.folder_imports ?? []),
                {
                  owner,
                  draft_id: draftId,
                  folder: folder.name,
                  folder_device_id: folder.id,
                  ...(folder.account_id ? { account_folder_id: folder.account_id } : {}),
                },
              ],
            }
          : {}),
      };
    });
  }
  folderImportBatch(owner: string, skip: { folders: number; filings: number } = { folders: 0, filings: 0 }): DeviceFolderImportBatch | null {
    this.refresh();
    const folders = (this.snapshot.folders ?? []).filter((row) => row.owner === owner);
    const imports = (this.snapshot.folder_imports ?? []).filter((row) => row.owner === owner);
    if (!folders.length && !imports.length) return null;
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const ordered: DeviceFolder[] = [];
    const placed = new Set<string>();
    const place = (folder: DeviceFolder, trail: Set<string>) => {
      if (placed.has(folder.id) || trail.has(folder.id)) return;
      trail.add(folder.id);
      const parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
      if (parent) place(parent, trail);
      placed.add(folder.id);
      ordered.push(folder);
    };
    folders.forEach((folder) => place(folder, new Set()));
    const batch = {
      folders: ordered.slice(skip.folders, skip.folders + FOLDER_IMPORT_BATCH).map((folder) => {
        const parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
        return {
          id: folder.id,
          name: folder.name,
          ...(folder.account_id ? { accountId: folder.account_id } : {}),
          ...(parent ? { parentName: parent.name, parentDeviceId: parent.id } : {}),
          ...(parent?.account_id ? { parentAccountId: parent.account_id } : {}),
        };
      }),
      filings: imports
        .slice(skip.filings, skip.filings + FILING_IMPORT_BATCH)
        .map((row) => ({
          draftId: row.draft_id,
          folderName: row.folder,
          ...(row.account_folder_id ? { folderId: row.account_folder_id } : {}),
          ...(row.folder_device_id ? { folderDeviceId: row.folder_device_id } : {}),
        })),
    };
    return batch.folders.length || batch.filings.length ? batch : null;
  }
  async importFolders(
    owner: string,
    send: (batch: DeviceFolderImportBatch) => Promise<DeviceFolderImportResult>,
    stillCurrent: () => boolean = () => true
  ) {
    for (let progress = true; progress; ) {
      progress = false;
      const skip = { folders: 0, filings: 0 };
      for (let batch = this.folderImportBatch(owner, skip); batch; batch = this.folderImportBatch(owner, skip)) {
        if (!stillCurrent()) return;
        const removed = this.acknowledgeFolderImport(owner, await send(batch));
        skip.folders += batch.folders.length - removed.folders;
        skip.filings += batch.filings.length - removed.filings;
        if (removed.folders || removed.filings) progress = true;
      }
    }
    if (this.folderImportBatch(owner)) throw new Error("Some folders haven't reached the account yet.");
  }
  acknowledgeFolderImport(owner: string, handled: DeviceFolderImportResult) {
    const folderIds = new Set(handled.folders);
    const draftIds = new Set(handled.filings);
    const accountFolderOf = new Map((handled.resolved ?? []).map((row) => [row.name.trim().replace(/\s+/g, " ").toLocaleLowerCase(), row.folderId]));
    const accountIdOf = new Map((handled.resolved ?? []).map((row) => [row.id, row.folderId]));
    let removed = { folders: 0, filings: 0 };
    this.write((data) => {
      const owned = (data.folders ?? []).filter((row) => row.owner === owner);
      const needed = new Set<string | null | undefined>([
        ...data.notes.filter((note) => note.owner === owner).map((note) => note.folder_id),
        ...owned.filter((row) => !folderIds.has(row.id)).map((row) => row.parent_id),
      ]);
      const folders = (data.folders ?? [])
        .filter((row) => row.owner !== owner || !folderIds.has(row.id) || needed.has(row.id))
        .map((row) => {
          const accountId = row.owner === owner && !row.account_id ? accountIdOf.get(row.id) : undefined;
          return accountId ? { ...row, account_id: accountId } : row;
        });
      const folderImports = (data.folder_imports ?? [])
        .filter((row) => row.owner !== owner || !draftIds.has(row.draft_id))
        .map((row) => {
          const accountFolderId =
            row.owner !== owner || row.account_folder_id
              ? undefined
              : row.folder_device_id
                ? accountIdOf.get(row.folder_device_id)
                : accountFolderOf.get(row.folder.toLocaleLowerCase());
          return accountFolderId ? { ...row, account_folder_id: accountFolderId } : row;
        });
      removed = {
        folders: (data.folders ?? []).length - folders.length,
        filings: (data.folder_imports ?? []).length - folderImports.length,
      };
      return { ...data, folders, folder_imports: folderImports };
    });
    return removed;
  }
}

function folderName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new Error("Give the folder a name.");
  if (clean.length > MAX_FOLDER_NAME_LENGTH) throw new Error("That folder name is too long.");
  return clean;
}

function guestFolders(data: DeviceStudy): DeviceFolder[] {
  return (data.folders ?? []).filter((folder) => folder.owner === null);
}

function isGuestFolder(folder: DeviceFolder, id: string): boolean {
  return folder.id === id && folder.owner === null;
}

function assertUniqueFolderName(folders: DeviceFolder[], name: string, exceptId?: string) {
  const key = name.toLocaleLowerCase();
  if (folders.some((folder) => folder.id !== exceptId && folder.name.toLocaleLowerCase() === key)) {
    throw new Error("A folder with that name already exists.");
  }
}

/** This device's own (unclaimed) annotation on a verse. */
function findDeviceAnnotation(rows: DeviceAnnotation[], chapter: AnnotationChapter, verse: number) {
  return rows.find(
    (row) =>
      row.owner === null &&
      row.volume === chapter.volume &&
      row.book === chapter.book &&
      row.chapter === chapter.chapter &&
      row.verse === verse,
  );
}

/**
 * The account import of one claimed device annotation: its note, highlight, and underline (in its color). The
 * account keeps any mark it already has on the verse; rows saved before guest underlines have none.
 */
export function annotationImport(row: DeviceAnnotation, owner: string) {
  return {
    deviceImportId: row.id,
    deviceImportOwner: owner,
    volume: row.volume,
    book: row.book,
    chapter: row.chapter,
    verse: row.verse,
    body: row.body,
    ...(row.text_marks ? { textMarks: row.text_marks } : {}),
    highlightColor: row.highlight_color ?? undefined,
    underlineColor: row.underline ? (row.underline_color ?? DEFAULT_UNDERLINE_COLOR) : undefined,
  };
}

/**
 * The account import of one claimed device guide span: its anchor, marks, and note. Rows saved before guide
 * underlines and notes have a highlight alone. The account keeps any mark it already has on the span.
 */
export function guideHighlightImport(row: DeviceHighlight, owner: string) {
  return {
    deviceImportId: row.id,
    deviceImportOwner: owner,
    guide: row.guide,
    part: row.part,
    startBlock: row.startBlock,
    startOffset: row.startOffset,
    endBlock: row.endBlock,
    endOffset: row.endOffset,
    exact: row.exact,
    prefix: row.prefix,
    suffix: row.suffix,
    highlightColor: row.highlightColor ?? undefined,
    underlineColor: row.underlineColor ?? undefined,
    body: row.body || undefined,
  };
}

export const deviceStudy = new DeviceStudyStore(() => window.localStorage);
export function deviceJournal(data: DeviceStudy): JournalEntry[] {
  const notes: JournalEntry[] = data.notes
    .filter((note) => note.owner === null)
    .map((note) => ({
      kind: "note",
      id: note.id,
      title: note.title,
      status: note.status,
      journal_date: note.journal_date!,
      source: note.source ?? null,
      excerpt: markdownExcerpt(note.markdown_body ?? ""),
      has_reflection: !!note.markdown_body?.trim(),
      markdown_revision: note.markdown_revision!,
      markdown_canonical: true,
      reading_at: note.reading_at,
      read_only: false,
      author_label: "You",
      created_at: note.created_at,
      updated_at: note.updated_at,
    }));
  const annotations: JournalEntry[] = data.annotations
    .filter((row) => row.owner === null && row.body.trim())
    .map((row) => ({
      kind: "verse_annotation",
      id: row.id,
      title: null,
      body: row.body,
      journal_date: localDateKey(new Date(row.created_at)),
      source: {
        kind: "scripture",
        label: `${row.book} ${row.chapter}:${row.verse}`,
        href: `/browse/${row.volume}/${row.book}/${row.chapter}#v-${row.verse}`,
        volume: row.volume,
        book: row.book,
        chapter: row.chapter,
        verseStart: row.verse,
        verseEnd: row.verse,
      },
      highlight_color: row.highlight_color,
      read_only: true,
      author_label: "You",
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  return [...notes, ...annotations];
}
