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
import { getBookLabel } from "../reading/scriptureCatalog";
import type { GuideHighlightRecord } from "../comeFollowMe/guideAnchors";
import {
  sameGuideAnchor,
  annotationProblem,
  applyGuidePatch,
  applyVerseMarks,
  DEFAULT_UNDERLINE_COLOR,
  GUIDE_KEY_PATTERN,
  guideHighlightProblem,
  guidePatchProblem,
  verseMarksProblem,
  type GuideAnchorFields,
  type GuideAnnotationPatch,
} from "../../../convex/annotationRules";
import { deriveNoteTitle, hashText, legacyNoteText, markdownExcerpt, markdownLink, NOTE_MARKDOWN_MAX, quoteLines, scriptureSource } from "../../../convex/noteJournal";
import { guideNoteLink } from "../../../shared/guideNoteLink";
import { autoReadKey, isAutoReading, localDateKey, newRequestId, type NoteSource, type JournalEntry } from "./journal";
import { normalizeScriptureVolume } from "../../lib/scriptureVolumes";
import { RevisionConflictError } from "./journalOutbox";
import { journalGoalsProblem, type JournalGoals } from "../../lib/journalGoals";

export const DEVICE_STUDY_KEY = "vt_device_study_v1";
const DEVICE_STUDY_CLAIM_LOCK = "vt_device_study_claim";
type Owned = { owner: string | null };
export type DeviceVerseAnchor = { volume: string; book: string; chapter: number; verse: number };
export type DeviceNote = InsightDraft & Owned & { entry_snapshot?: string; verse_anchor?: DeviceVerseAnchor; folder_id?: string | null };
export type DeviceFolder = Owned & { id: string; name: string; parent_id: string | null; account_id?: string; uploaded?: true };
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

export type NoteCopy = { id: string; bodyHash: string; contentHash: string };
type NoteCopies = Record<string, NoteCopy>;

function copyKey(kind: "verse" | "guide", rowId: string): string {
  return `${kind}:${rowId}`;
}

function copiedBody(copies: NoteCopies | undefined, kind: "verse" | "guide", row: { id: string; body?: string | null }): boolean {
  return copies?.[copyKey(kind, row.id)]?.bodyHash === hashText((row.body ?? "").trim());
}

function liveCopies(copies: NoteCopies, data: { annotations: { id: string }[]; highlights: { id: string }[] }): NoteCopies {
  const rows = new Set([...data.annotations.map((row) => copyKey("verse", row.id)), ...data.highlights.map((row) => copyKey("guide", row.id))]);
  return Object.fromEntries(Object.entries(copies).filter(([key]) => rows.has(key)));
}

type StudyRowLink = { kind: "notes" | "annotations" | "highlights"; id: string };

function linkedRows(copies: NoteCopies | undefined, kind: StudyRowLink["kind"], id: string): StudyRowLink[] {
  if (!copies) return [];
  if (kind === "annotations") return copies[copyKey("verse", id)] ? [{ kind: "notes", id: copies[copyKey("verse", id)].id }] : [];
  if (kind === "highlights") return copies[copyKey("guide", id)] ? [{ kind: "notes", id: copies[copyKey("guide", id)].id }] : [];
  return Object.entries(copies)
    .filter(([, copy]) => copy.id === id)
    .map(([key]) => ({ kind: key.startsWith("verse:") ? "annotations" : "highlights", id: key.slice(key.indexOf(":") + 1) }));
}

function noteContentHash(note: Pick<DeviceNote, "markdown_body" | "journal_date" | "source" | "reading_at">): string {
  return hashText(JSON.stringify([note.markdown_body ?? "", note.journal_date ?? null, note.source ?? null, note.reading_at ?? null]));
}

function copyVersion(
  notes: DeviceNote[],
  copy: NoteCopy | undefined,
  row: { id: string; owner: string | null; body?: string | null },
  prefix: string,
  markdownFor: (body: string) => string,
  source: NoteSource | null,
  createdAt: string,
  updatedAt: string,
  extra: Partial<DeviceNote> = {},
): NoteCopy & { created: boolean } {
  const body = (row.body ?? "").trim();
  const markdown = markdownFor(body);
  const previous = copy ? notes.findIndex((note) => note.id === copy.id) : -1;
  let folder_id: string | null | undefined;
  if (
    previous >= 0 &&
    copy &&
    notes[previous].owner === row.owner &&
    noteContentHash(notes[previous]) === copy.contentHash
  ) {
    folder_id = notes[previous].folder_id;
    notes.splice(previous, 1);
  }
  const note = {
    ...migratedNote(`${prefix}${row.id}-${newRequestId()}`, markdown, source, createdAt, updatedAt),
    ...extra,
    ...(folder_id ? { folder_id } : {}),
    owner: row.owner,
  };
  notes.unshift(note);
  return { id: note.id, bodyHash: hashText(body), contentHash: noteContentHash(note), created: true };
}

export type DeviceAnnotation = VerseAnnotation & AnnotationVerse & Owned & { journal_import?: true; note_imported?: string };
/** A guest's annotated guide span: rows saved before guide underlines and notes have a highlight alone. */
export type DeviceHighlight = GuideHighlightRecord & Owned & { journal_import?: true };
export type DeviceStudy = {
  version: 1;
  notes: DeviceNote[];
  annotations: DeviceAnnotation[];
  highlights: DeviceHighlight[];
  /** Guest targets stay on this device; signed-in accounts use their private cloud targets. */
  journalGoals?: JournalGoals;
  dismissedAutoReads?: string[];
  noteCopies?: NoteCopies;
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
  private uploaded = new Set<string>();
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
    const changed = change(this.snapshot);
    const next = changed.noteCopies ? { ...changed, noteCopies: liveCopies(changed.noteCopies, changed) } : changed;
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
    readAt?: string;
  }, autosave = false) {
    const id = `device-${input.requestId ?? newRequestId()}`;
    this.write((data) => {
      if (data.notes.some((note) => note.id === id) || data.dismissedAutoReads?.includes(id)) return data;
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
        reading_at: input.logReading ? (input.readAt ?? now) : null,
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
    this.write((data) => {
      const filtered = { ...data, [kind]: data[kind].filter((row) => row.id !== id || row.owner !== null) };
      const next = data.noteCopies ? { ...filtered, noteCopies: liveCopies(data.noteCopies, filtered) } : filtered;
      if (kind !== "notes" || !isAutoReading({ id })) return next;
      const recent = localDateKey(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000));
      const kept = (data.dismissedAutoReads ?? []).filter((dismissed) => (dismissed.split(":")[1] ?? "") >= recent);
      return { ...next, dismissedAutoReads: [...kept, id] };
    });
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
  private pruneCopies() {
    const copies = this.snapshot.noteCopies;
    if (copies && Object.keys(liveCopies(copies, this.snapshot)).length !== Object.keys(copies).length) this.write((data) => data);
  }
  migrateVerseNotes(owner: string | null = null): number {
    this.refresh();
    const eligible = (row: DeviceAnnotation) =>
      (row.owner === null || row.owner === owner) && !!row.body.trim() && !copiedBody(this.snapshot.noteCopies, "verse", row);
    if (!this.snapshot.annotations.some(eligible)) {
      this.pruneCopies();
      return 0;
    }
    let created = 0;
    this.write((data) => {
      const notes = [...data.notes];
      const copies: NoteCopies = { ...data.noteCopies };
      for (const row of data.annotations) {
        if (!(row.owner === null || row.owner === owner) || !row.body.trim() || copiedBody(copies, "verse", row)) continue;
        const { source, markdownFor } = verseNoteParts(row);
        const key = copyKey("verse", row.id);
        const verse_anchor = { volume: row.volume, book: row.book, chapter: row.chapter, verse: row.verse };
        const copy = copyVersion(notes, copies[key], row, VERSE_NOTE_PREFIX, markdownFor, source, row.created_at, row.updated_at, { verse_anchor });
        if (copy.created) created += 1;
        copies[key] = { id: copy.id, bodyHash: copy.bodyHash, contentHash: copy.contentHash };
      }
      return { ...data, notes, noteCopies: liveCopies(copies, data) };
    });
    return created;
  }
  migrateGuideNotes(guide: string | null, source: NoteSource | null, owner: string | null = null): number {
    this.refresh();
    const eligible = (row: DeviceHighlight) =>
      (row.owner === null || row.owner === owner) &&
      (guide === null || row.guide === guide) &&
      !!row.body?.trim() &&
      !copiedBody(this.snapshot.noteCopies, "guide", row);
    if (!this.snapshot.highlights.some(eligible)) {
      this.pruneCopies();
      return 0;
    }
    let created = 0;
    this.write((data) => {
      const notes = [...data.notes];
      const copies: NoteCopies = { ...data.noteCopies };
      for (const row of data.highlights) {
        if (!eligible(row) || copiedBody(copies, "guide", row)) continue;
        const updatedAt = Number.isNaN(Date.parse(row.updatedAt)) ? new Date().toISOString() : row.updatedAt;
        const noteSource = source ?? guideNoteSource(row.guide);
        const key = copyKey("guide", row.id);
        const copy = copyVersion(notes, copies[key], row, GUIDE_NOTE_PREFIX, guideMarkdown(row), noteSource, updatedAt, updatedAt);
        if (copy.created) created += 1;
        copies[key] = { id: copy.id, bodyHash: copy.bodyHash, contentHash: copy.contentHash };
      }
      return { ...data, notes, noteCopies: liveCopies(copies, data) };
    });
    return created;
  }
  claimOne<K extends "notes" | "annotations" | "highlights">(kind: K, id: string, owner: string): DeviceStudy[K][number] | null {
    this.refresh();
    const plan = (data: DeviceStudy) => {
      const found = (data[kind] as ReadonlyArray<OwnedRow>).find((row) => row.id === id && (row.owner === null || row.owner === owner));
      if (!found || !claimableBy(data, kind, found, owner)) return null;
      const { links, folderIds } = claimGroup(data, kind, id, owner);
      const { rows } = claimIndex(data);
      const unclaimed = folderIds.size > 0 || links.some((link) => (rows[link.kind].get(link.id) ?? []).some((row) => row.owner === null));
      return { links, folderIds, unclaimed };
    };
    const first = plan(this.snapshot);
    if (!first) return null;
    let granted = !first.unclaimed;
    if (first.unclaimed) {
      this.write((data) => {
        const current = plan(data);
        if (!current) return data;
        granted = true;
        const claiming = new Set(current.links.map((link) => `${link.kind}:${link.id}`));
        const { folderIds } = current;
        const claimRows = <R extends OwnedRow>(table: "notes" | "annotations" | "highlights", rows: R[]) =>
          rows.map((row) =>
            row.owner === null && claiming.has(`${table}:${row.id}`)
              ? { ...row, owner, ...(table === "notes" ? {} : { journal_import: true as const }) }
              : row
          );
        return {
          ...data,
          notes: claimRows("notes", data.notes),
          annotations: claimRows("annotations", data.annotations),
          highlights: claimRows("highlights", data.highlights),
          ...(data.folders
            ? { folders: data.folders.map((folder) => (folder.owner === null && folderIds.has(folder.id) ? { ...folder, owner } : folder)) }
            : {}),
        };
      });
    }
    if (!granted) return null;
    const claimed = (this.snapshot[kind] as ReadonlyArray<OwnedRow>).find((row) => row.id === id && row.owner === owner);
    return (claimed ?? null) as DeviceStudy[K][number] | null;
  }
  async claimExclusive<K extends "notes" | "annotations" | "highlights">(
    kind: K,
    id: string,
    owner: string,
    stillOwner: () => boolean = () => true,
  ): Promise<DeviceStudy[K][number] | null> {
    const claim = () => (stillOwner() ? this.claimOne(kind, id, owner) : null);
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) return claim();
    return await locks.request(DEVICE_STUDY_CLAIM_LOCK, claim);
  }
  async reserveAll(owner: string, stillOwner: () => boolean): Promise<void> {
    const reserve = () => {
      if (!stillOwner()) return;
      this.refresh();
      const reservable =
        (data: DeviceStudy, kind: StudyRowLink["kind"]) =>
        (row: { id: string; owner: string | null }) =>
          row.owner === null && claimableBy(data, kind, row, owner);
      const current = this.snapshot;
      if (
        !current.notes.some(reservable(current, "notes")) &&
        !current.annotations.some(reservable(current, "annotations")) &&
        !current.highlights.some(reservable(current, "highlights")) &&
        !current.folders?.some((row) => folderClaimableBy(current, row, owner))
      ) {
        return;
      }
      this.write((data) => {
        return {
          ...data,
          notes: data.notes.map((row) => (reservable(data, "notes")(row) ? { ...row, owner } : row)),
          annotations: data.annotations.map((row) => (reservable(data, "annotations")(row) ? { ...row, owner, journal_import: true as const } : row)),
          highlights: data.highlights.map((row) => (reservable(data, "highlights")(row) ? { ...row, owner, journal_import: true as const } : row)),
          ...(data.folders ? { folders: data.folders.map((row) => (row.owner === null && folderClaimableBy(data, row, owner) ? { ...row, owner } : row)) } : {}),
        };
      });
    };
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) return reserve();
    await locks.request(DEVICE_STUDY_CLAIM_LOCK, reserve);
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
  recordNoteImport(id: string, owner: string, body: string): boolean {
    this.uploaded.add(`annotations:${id}:note:${hashText(body)}`);
    try {
      this.write((data) => ({
        ...data,
        annotations: data.annotations.map((row) =>
          row.id === id && row.owner === owner && row.body.trim() === body ? { ...row, note_imported: hashText(body) } : row
        ),
      }));
      return true;
    } catch {
      return false;
    }
  }
  markUploaded(kind: "notes" | "annotations", row: { id: string }) {
    this.uploaded.add(uploadKey(kind, row));
  }
  wasUploaded(kind: "notes" | "annotations", row: { id: string }): boolean {
    return this.uploaded.has(uploadKey(kind, row));
  }
  noteImported(row: DeviceAnnotation): boolean {
    const hash = hashText(row.body.trim());
    return row.note_imported === hash || this.uploaded.has(`annotations:${row.id}:note:${hash}`);
  }
  acknowledge(kind: "notes" | "annotations" | "highlights", id: string, owner: string) {
    this.write((data) => {
      const next = { ...data, [kind]: data[kind].filter((row) => row.id !== id || row.owner !== owner) };
      return data.noteCopies ? { ...next, noteCopies: liveCopies(data.noteCopies, next) } : next;
    });
  }
  acknowledgeNote(id: string, owner: string, draftId: string) {
    this.write((data) => {
      const note = data.notes.find((row) => row.id === id && row.owner === owner);
      const folder = note?.folder_id ? data.folders?.find((row) => row.id === note.folder_id && row.owner === owner) : undefined;
      const notes = data.notes.filter((row) => row.id !== id || row.owner !== owner);
      return {
        ...data,
        notes,
        ...(data.folders ? { folders: withoutSpentFolders(data.folders, notes) } : {}),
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
    const known = (this.snapshot.folders ?? []).filter((row) => row.owner === owner);
    const folders = known.filter((row) => !row.uploaded);
    const imports = (this.snapshot.folder_imports ?? []).filter((row) => row.owner === owner);
    if (!folders.length && !imports.length) return null;
    const byId = new Map(known.map((folder) => [folder.id, folder]));
    const ordered: DeviceFolder[] = [];
    const placed = new Set<string>();
    const place = (folder: DeviceFolder, trail: Set<string>) => {
      if (placed.has(folder.id) || trail.has(folder.id)) return;
      trail.add(folder.id);
      const parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
      if (parent && !parent.uploaded) place(parent, trail);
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
        ...data.notes.map((note) => note.folder_id),
        ...owned.filter((row) => !folderIds.has(row.id)).map((row) => row.parent_id),
      ]);
      const folders = (data.folders ?? [])
        .filter((row) => row.owner !== owner || !folderIds.has(row.id) || needed.has(row.id))
        .map((row) => {
          if (row.owner !== owner) return row;
          const accountId = row.account_id ? undefined : accountIdOf.get(row.id);
          const uploaded = folderIds.has(row.id) && !row.uploaded;
          return accountId || uploaded ? { ...row, ...(accountId ? { account_id: accountId } : {}), ...(uploaded ? { uploaded: true as const } : {}) } : row;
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
      const queued = (rows: DeviceFolder[]) => rows.filter((row) => row.owner === owner && !row.uploaded).length;
      removed = {
        folders: queued(data.folders ?? []) - queued(folders),
        filings: (data.folder_imports ?? []).length - folderImports.length,
      };
      return { ...data, folders: withoutSpentFolders(folders, data.notes), folder_imports: folderImports };
    });
    return removed;
  }
}


const UPLOAD_BOOKKEEPING = new Set(["owner", "journal_import", "note_imported"]);

function uploadContent(row: object): string {
  return JSON.stringify(Object.entries(row).filter(([key]) => !UPLOAD_BOOKKEEPING.has(key)).sort(([a], [b]) => a.localeCompare(b)));
}

function uploadKey(kind: "notes" | "annotations", row: { id: string }): string {
  return `${kind}:${row.id}:${hashText(uploadContent(row))}`;
}

type ClaimData = Pick<DeviceStudy, "notes" | "annotations" | "highlights" | "noteCopies" | "folders">;
type OwnedRow = { id: string; owner: string | null };
type ClaimIndex = {
  rows: Record<StudyRowLink["kind"], Map<string, OwnedRow[]>>;
  sources: Map<string, StudyRowLink[]>;
  roots: Map<string, string>;
  treeNotes: Map<string, DeviceNote[]>;
  treeFolders: Map<string, DeviceFolder[]>;
  blocked: Map<string, Set<string>>;
};

const claimIndexes = new WeakMap<ClaimData, ClaimIndex>();

function addTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function byId<R extends OwnedRow>(rows: readonly R[]): Map<string, R[]> {
  const map = new Map<string, R[]>();
  for (const row of rows) addTo(map, row.id, row);
  return map;
}

function claimIndex(data: ClaimData): ClaimIndex {
  const cached = claimIndexes.get(data);
  if (cached) return cached;
  const sources = new Map<string, StudyRowLink[]>();
  for (const [key, copy] of Object.entries(data.noteCopies ?? {})) {
    const link: StudyRowLink = { kind: key.startsWith("verse:") ? "annotations" : "highlights", id: key.slice(key.indexOf(":") + 1) };
    addTo(sources, copy.id, link);
  }
  const folders = new Map((data.folders ?? []).map((folder) => [folder.id, folder]));
  const roots = new Map<string, string>();
  for (const folder of folders.values()) {
    const path: string[] = [];
    const seen = new Set<string>();
    let root = folder.id;
    for (let current: DeviceFolder | undefined = folder; current && !seen.has(current.id); current = current.parent_id ? folders.get(current.parent_id) : undefined) {
      const known = roots.get(current.id);
      if (known) {
        root = known;
        break;
      }
      seen.add(current.id);
      path.push(current.id);
      root = current.id;
    }
    for (const id of path) roots.set(id, root);
  }
  const treeNotes = new Map<string, DeviceNote[]>();
  for (const note of data.notes) {
    const root = note.folder_id ? roots.get(note.folder_id) : undefined;
    if (root) addTo(treeNotes, root, note);
  }
  const treeFolders = new Map<string, DeviceFolder[]>();
  for (const folder of data.folders ?? []) {
    const root = roots.get(folder.id)!;
    addTo(treeFolders, root, folder);
  }
  const index: ClaimIndex = {
    rows: { notes: byId(data.notes), annotations: byId(data.annotations), highlights: byId(data.highlights) },
    sources,
    roots,
    treeNotes,
    treeFolders,
    blocked: new Map(),
  };
  claimIndexes.set(data, index);
  return index;
}

function rowLinks(data: ClaimData, kind: StudyRowLink["kind"], id: string): StudyRowLink[] {
  if (kind === "notes") return claimIndex(data).sources.get(id) ?? [];
  return linkedRows(data.noteCopies, kind, id);
}

function linksClaimableBy(data: ClaimData, kind: StudyRowLink["kind"], row: OwnedRow, owner: string): boolean {
  if (row.owner !== null && row.owner !== owner) return false;
  const { rows } = claimIndex(data);
  return !rowLinks(data, kind, row.id).some((link) =>
    (rows[link.kind].get(link.id) ?? []).some((linked) => linked.owner !== null && linked.owner !== owner)
  );
}

function linkedRoots(data: ClaimData, links: StudyRowLink[]): string[] {
  const { rows, roots } = claimIndex(data);
  const found = new Set<string>();
  for (const link of links) {
    if (link.kind !== "notes") continue;
    for (const note of (rows.notes.get(link.id) ?? []) as DeviceNote[]) {
      const root = note.folder_id ? roots.get(note.folder_id) : undefined;
      if (root) found.add(root);
    }
  }
  return [...found];
}

function treesBlockedFor(data: ClaimData, owner: string): Set<string> {
  const index = claimIndex(data);
  const cached = index.blocked.get(owner);
  if (cached) return cached;
  const blocked = new Set<string>();
  for (const [root, notes] of index.treeNotes) {
    if (notes.some((note) => note.owner !== owner && !(note.owner === null && linksClaimableBy(data, "notes", note, owner)))) blocked.add(root);
  }
  for (const folder of data.folders ?? []) {
    if (folder.owner !== null && folder.owner !== owner) blocked.add(index.roots.get(folder.id)!);
  }
  index.blocked.set(owner, blocked);
  return blocked;
}

function folderClaimableBy(data: ClaimData, folder: DeviceFolder, owner: string): boolean {
  if (folder.owner !== null) return folder.owner === owner;
  return !treesBlockedFor(data, owner).has(claimIndex(data).roots.get(folder.id) ?? folder.id);
}

export function claimableBy(data: ClaimData, kind: StudyRowLink["kind"], row: OwnedRow, owner: string): boolean {
  if (!linksClaimableBy(data, kind, row, owner)) return false;
  if (row.owner === owner) return true;
  const blocked = treesBlockedFor(data, owner);
  return linkedRoots(data, [{ kind, id: row.id }, ...rowLinks(data, kind, row.id)]).every((root) => !blocked.has(root));
}

function claimGroup(data: ClaimData, kind: StudyRowLink["kind"], id: string, owner: string): { links: StudyRowLink[]; folderIds: Set<string> } {
  const index = claimIndex(data);
  const links: StudyRowLink[] = [{ kind, id }, ...rowLinks(data, kind, id)];
  const blocked = treesBlockedFor(data, owner);
  const roots = linkedRoots(data, links).filter((root) => !blocked.has(root));
  for (const root of roots) {
    for (const note of index.treeNotes.get(root) ?? []) {
      if (note.owner !== null) continue;
      links.push({ kind: "notes", id: note.id }, ...rowLinks(data, "notes", note.id));
    }
  }
  const folderIds = new Set(roots.flatMap((root) => (index.treeFolders.get(root) ?? []).filter((folder) => folder.owner === null).map((folder) => folder.id)));
  const allowed = links.filter((link) => {
    if (link.kind !== "notes") return true;
    return ((index.rows.notes.get(link.id) ?? []) as DeviceNote[]).every((note) => {
      const root = note.folder_id ? index.roots.get(note.folder_id) : undefined;
      return note.owner !== null || !root || !blocked.has(root);
    });
  });
  return { links: allowed, folderIds };
}

export function folderWorkFor(data: DeviceStudy, owner: string): boolean {
  return (
    (data.folders ?? []).some((folder) => (folder.owner === owner ? !folder.uploaded : folderClaimableBy(data, folder, owner))) ||
    (data.folder_imports ?? []).some((row) => row.owner === owner)
  );
}

function migratedNote(id: string, markdown: string, source: NoteSource | null, createdAt: string, updatedAt: string): DeviceNote {
  return {
    id,
    owner: null,
    title: deriveNoteTitle(markdown),
    status: "draft",
    visibility: "private",
    tags: [],
    blocks: [],
    markdown_body: markdown,
    markdown_revision: 0,
    markdown_canonical: true,
    journal_date: localDateKey(new Date(createdAt)),
    source,
    reading_at: null,
    created_at: createdAt,
    updated_at: updatedAt,
    last_active_at: updatedAt,
  };
}

export function guideNoteSource(guide: string): NoteSource | null {
  const link = guideNoteLink(guide);
  return link ? { kind: link.kind, label: link.label, href: link.href } : null;
}


function withoutSpentFolders(folders: DeviceFolder[], notes: DeviceNote[]): DeviceFolder[] {
  const kept = folders.filter((folder) => !folder.uploaded);
  let remaining = folders.filter((folder) => folder.uploaded);
  for (let changed = true; changed && remaining.length; ) {
    const used = new Set<string | null | undefined>([
      ...notes.map((note) => note.folder_id),
      ...kept.map((folder) => folder.parent_id),
      ...remaining.map((folder) => folder.parent_id),
    ]);
    const stay = remaining.filter((folder) => used.has(folder.id));
    changed = stay.length !== remaining.length;
    remaining = stay;
    if (!changed) break;
  }
  const keep = new Set([...kept, ...remaining]);
  return folders.filter((folder) => keep.has(folder));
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
const VERSE_NOTE_PREFIX = "device-verse-note-";
const GUIDE_NOTE_PREFIX = "device-guide-note-";

function verseNoteParts(row: DeviceAnnotation) {
  const source = scriptureSource({
    volume: row.volume,
    book: row.book,
    chapter: row.chapter,
    verseStart: row.verse,
    verseEnd: row.verse,
    reference: `${getBookLabel(row.volume, row.book)} ${row.chapter}:${row.verse}`,
  });
  return { source, markdownFor: (body: string) => `${markdownLink(source.label, source.href)}\n\n${legacyNoteText(body)}` };
}

function guideMarkdown(row: DeviceHighlight) {
  return (body: string) => `${quoteLines(legacyNoteText(row.exact))}\n\n${legacyNoteText(body)}`;
}

function time(iso: string, fallback: number): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? fallback : value;
}

export type DeviceNoteImport = {
  deviceId: string;
  markdownBody: string;
  journalDate: string;
  source?: NoteSource;
  createdAt: number;
  updatedAt: number;
};

export function verseNoteImport(row: DeviceAnnotation, copies?: NoteCopies): DeviceNoteImport | null {
  const body = row.body.trim();
  if (!body || copiedBody(copies, "verse", row)) return null;
  const { source, markdownFor } = verseNoteParts(row);
  const markdown = markdownFor(body);
  const now = Date.now();
  const createdAt = time(row.created_at, now);
  return {
    deviceId: `${VERSE_NOTE_PREFIX}${row.id}-${hashText(body)}-${hashText(row.updated_at)}`,
    markdownBody: markdown,
    journalDate: localDateKey(new Date(createdAt)),
    source,
    createdAt,
    updatedAt: time(row.updated_at, createdAt),
  };
}

export function guideNoteImport(row: DeviceHighlight, copies?: NoteCopies): DeviceNoteImport | null {
  const body = row.body?.trim() ?? "";
  const source = guideNoteSource(row.guide) ?? undefined;
  if (!body || copiedBody(copies, "guide", row)) return null;
  const updatedAt = time(row.updatedAt, Date.now());
  const markdown = guideMarkdown(row)(body);
  return {
    deviceId: `${GUIDE_NOTE_PREFIX}${row.id}-${hashText(body)}-${hashText(row.updatedAt)}`,
    markdownBody: markdown,
    journalDate: localDateKey(new Date(updatedAt)),
    source,
    createdAt: updatedAt,
    updatedAt,
  };
}

export function annotationImport(row: DeviceAnnotation, owner: string, options: { marksOnly?: boolean } = {}) {
  return {
    deviceImportId: row.id,
    deviceImportOwner: owner,
    ...(Number.isNaN(Date.parse(row.created_at)) ? {} : { deviceCreatedAt: Date.parse(row.created_at) }),
    volume: row.volume,
    book: row.book,
    chapter: row.chapter,
    verse: row.verse,
    body: options.marksOnly ? "" : row.body,
    ...(row.text_marks ? { textMarks: row.text_marks } : {}),
    highlightColor: row.highlight_color ?? undefined,
    underlineColor: row.underline ? (row.underline_color ?? DEFAULT_UNDERLINE_COLOR) : undefined,
  };
}

/**
 * The account import of one claimed device guide span: its anchor, marks, and note. Rows saved before guide
 * underlines and notes have a highlight alone. The account keeps any mark it already has on the span.
 */
export function guideHighlightImport(row: DeviceHighlight, owner: string, options: { marksOnly?: boolean } = {}) {
  return {
    deviceImportId: row.id,
    deviceImportOwner: owner,
    ...(Number.isNaN(Date.parse(row.updatedAt)) ? {} : { deviceCreatedAt: Date.parse(row.updatedAt) }),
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
    body: (!options.marksOnly && row.body) || undefined,
  };
}


export function verseRowImport(row: DeviceAnnotation, owner: string, copies?: NoteCopies) {
  const note = verseNoteImport(row, copies);
  const legacy = !row.journal_import && !!note;
  const imported = !!note && !legacy && row.note_imported === hashText(row.body.trim());
  return { legacy, note: legacy || imported ? null : note, annotation: annotationImport(row, owner, { marksOnly: !legacy }) };
}

export function verseNotePending(row: DeviceAnnotation, copies?: NoteCopies): boolean {
  if (!verseNoteImport(row, copies)) return false;
  return !row.journal_import || row.note_imported !== hashText(row.body.trim());
}

export function deviceNoteImport(note: DeviceNote) {
  return {
    deviceId: note.id,
    markdownBody: note.markdown_body ?? "",
    journalDate: note.journal_date!,
    source: note.source ?? undefined,
    createdAt: Date.parse(note.created_at),
    updatedAt: Date.parse(note.updated_at),
    readingAt: note.reading_at ? Date.parse(note.reading_at) : undefined,
    ...(note.verse_anchor ? { verseAnchor: note.verse_anchor } : {}),
  };
}

export function guideRowImport(row: DeviceHighlight, owner: string, copies?: NoteCopies) {
  const markable = GUIDE_KEY_PATTERN.test(row.guide);
  const note = guideNoteImport(row, copies);
  const legacy = markable && !row.journal_import && !!note;
  return { legacy, note: legacy ? null : note, highlight: markable ? guideHighlightImport(row, owner, { marksOnly: !legacy }) : null };
}

export function verseCopyAnchor(data: Pick<DeviceStudy, "notes" | "annotations" | "noteCopies">, noteId: string): DeviceVerseAnchor | undefined {
  const own = data.notes.find((note) => note.id === noteId)?.verse_anchor;
  if (own) return own;
  const entry = Object.entries(data.noteCopies ?? {}).find(([key, copy]) => key.startsWith("verse:") && copy.id === noteId);
  const row = entry ? data.annotations.find((annotation) => `verse:${annotation.id}` === entry[0]) : undefined;
  return row ? { volume: row.volume, book: row.book, chapter: row.chapter, verse: row.verse } : undefined;
}

export function untouchedAutoReading(note: DeviceNote, requestId: string): boolean {
  const source = note.source;
  if (!isAutoReading({ id: note.id }) || note.markdown_body?.trim() || !note.reading_at || !note.journal_date) return false;
  if (!source || source.kind !== "scripture" || !source.volume || !source.book || source.chapter === undefined) return false;
  if (source.verseStart !== undefined || source.verseEnd !== undefined) return false;
  return autoReadKey(note.journal_date, normalizeScriptureVolume(source.volume), source.book, source.chapter) === requestId;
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
    .filter((row) => row.owner === null && row.body.trim() && !copiedBody(data.noteCopies, "verse", row))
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
  const guideNotes: JournalEntry[] = data.highlights
    .filter((row) => row.owner === null && !!row.body?.trim() && !copiedBody(data.noteCopies, "guide", row))
    .map((row) => ({
      kind: "verse_annotation",
      id: row.id,
      title: null,
      body: `${row.body!.trim()}\n\n“${row.exact.trim()}”`,
      journal_date: localDateKey(new Date(time(row.updatedAt, Date.now()))),
      source: guideNoteSource(row.guide) ?? { kind: "guide", label: "Come, Follow Me", href: "/come-follow-me" },
      highlight_color: row.highlightColor ?? null,
      origin: "guide",
      read_only: true,
      author_label: "You",
      created_at: row.updatedAt,
      updated_at: row.updatedAt,
    }));
  return [...notes, ...annotations, ...guideNotes];
}
