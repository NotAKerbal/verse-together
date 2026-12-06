import { ConvexError, v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { findDeviceImportReceipt, recordDeviceImportReceipt } from "./deviceImports";
import { runJournalSearch } from "./insightSearch";
import { canViewInsight } from "./insightVisibility";
import { deleteDraftWithDependencies } from "./journalCleanup";
import { deletedEntryKeysWithPrefix } from "./journalMigration";
import { getViewerClerkId, requireClerkId } from "./utils";
import {
  appendMarkdownChunk,
  blocksToMarkdown,
  blockToMarkdown,
  DEFAULT_NOTE_TITLE,
  deriveNoteTitle,
  inferSourceFromBlocks,
  isJournalDate,
  journalDateFromTimestamp,
  markdownExcerpt,
  normalizeNoteSource,
  sourceVerseAnchor,
  verseAnchorValidator,
  NOTE_MARKDOWN_MAX,
  noteSourceValidator,
  chapterReadHistoryKey,
  entryContentFingerprint,
  isHistoryKey,
  isMigrationKey,
  isUnchangedAutoRead,
  readingLogHistoryKey,
  requestIdProblem,
  scriptureSource,
  VERSE_NOTE_KEY_PREFIX,
  verseNoteKey,
  hashText,
} from "./noteJournal";
import { scriptureLinksForChapter, sourceVersesInChapter } from "./noteScriptureLinks";

const insightBlockType = v.union(v.literal("scripture"), v.literal("text"), v.literal("quote"), v.literal("dictionary"));
const insightVisibility = v.union(
  v.literal("private"),
  v.literal("friends"),
  v.literal("link"),
  v.literal("public")
);
const scriptureRefValidator = v.object({
  volume: v.string(),
  book: v.string(),
  chapter: v.number(),
  verseStart: v.number(),
  verseEnd: v.number(),
  reference: v.string(),
});
const dictionaryMetaValidator = v.object({
  edition: v.union(v.literal("1828"), v.literal("1844"), v.literal("1913"), v.literal("ETY")),
  word: v.string(),
  heading: v.optional(v.string()),
  pronounce: v.optional(v.string()),
});

type AnyInsightBlock = Doc<"insightDraftBlocks"> | Doc<"publishedInsightBlocks">;

const READING_HISTORY_PREFIX = "reading:";

async function openedReadingRequest(ctx: QueryCtx, readingHistoryKey: string | undefined): Promise<string | undefined> {
  if (!readingHistoryKey?.startsWith(READING_HISTORY_PREFIX)) return undefined;
  const logId = ctx.db.normalizeId("readingLogs", readingHistoryKey.slice(READING_HISTORY_PREFIX.length));
  const log = logId ? await ctx.db.get(logId) : null;
  return log?.requestId;
}

function toIso(ts: number): string {
  return new Date(ts).toISOString();
}

function readingAtIso(draft: { readingAt?: number }): string | null {
  return draft.readingAt === undefined ? null : toIso(draft.readingAt);
}

async function findEntryByKey(ctx: QueryCtx, clerkId: string, key: string) {
  return await ctx.db
    .query("insightDrafts")
    .withIndex("by_clerk_entry_request", (q) => q.eq("clerkId", clerkId).eq("entryRequestId", key))
    .first();
}

async function wasEntryDeleted(ctx: QueryCtx, clerkId: string, key: string): Promise<boolean> {
  const row = await ctx.db
    .query("journalEntryDeletions")
    .withIndex("by_clerk_key", (q) => q.eq("clerkId", clerkId).eq("key", key))
    .first();
  return row !== null;
}

const DEVICE_VERSE_NOTE_PREFIX = "device-verse-note-";

async function deviceVerseNoteKey(ctx: QueryCtx, clerkId: string, deviceId: string, anchored: boolean): Promise<string | undefined> {
  if (!deviceId.startsWith(DEVICE_VERSE_NOTE_PREFIX) || !anchored) return undefined;
  const key = `${VERSE_NOTE_KEY_PREFIX}device-${hashText(deviceId)}`;
  return (await findEntryByKey(ctx, clerkId, key)) ? undefined : key;
}

function draftExcerpt(blocks: Doc<"insightDraftBlocks">[]): string | null {
  const first = blocks.find((b) => b.type === "text" && (b.text ?? "").trim());
  if (!first) return null;
  const text = String(first.text).replace(/\s+/g, " ").trim();
  return text.length > 220 ? `${text.slice(0, 220).trimEnd()}...` : text;
}

function draftScriptureRefs(blocks: Doc<"insightDraftBlocks">[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const block of blocks) {
    const reference = block.scriptureRef?.reference?.trim();
    if (!reference || seen.has(reference)) continue;
    seen.add(reference);
    out.push(reference);
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const normalized = tag.trim().toLowerCase();
    if (!normalized) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out.slice(0, 20);
}

async function getDraftOrThrow(ctx: QueryCtx, draftId: Id<"insightDrafts">, clerkId: string): Promise<Doc<"insightDrafts">> {
  const draft = await ctx.db.get(draftId);
  if (!draft || draft.clerkId !== clerkId) {
    throw new Error("Draft not found");
  }
  return draft;
}

async function getBlockOrThrow(
  ctx: QueryCtx,
  blockId: Id<"insightDraftBlocks">,
  clerkId: string
): Promise<{ block: Doc<"insightDraftBlocks">; draft: Doc<"insightDrafts"> }> {
  const block = await ctx.db.get(blockId);
  if (!block) throw new Error("Block not found");
  const draft = await ctx.db.get(block.draftId);
  if (!draft || draft.clerkId !== clerkId) {
    throw new Error("Not allowed");
  }
  return { block, draft };
}

async function draftBlocks(ctx: QueryCtx, draftId: Id<"insightDrafts">): Promise<Doc<"insightDraftBlocks">[]> {
  return await ctx.db
    .query("insightDraftBlocks")
    .withIndex("by_draft_order", (q) => q.eq("draftId", draftId))
    .collect();
}

function hasCanonicalMarkdown<T extends { markdownBody?: string }>(draft: T): draft is T & { markdownBody: string } {
  return typeof draft.markdownBody === "string";
}

function noteMarkdown(draft: Doc<"insightDrafts">, blocks: Doc<"insightDraftBlocks">[]): string {
  return hasCanonicalMarkdown(draft) ? draft.markdownBody : blocksToMarkdown(draft.title, blocks);
}

function nextRevision(draft: Pick<Doc<"insightDrafts">, "markdownRevision">): number {
  return (draft.markdownRevision ?? 0) + 1;
}

function assertNotMarkdownBacked(draft: Doc<"insightDrafts">) {
  if (hasCanonicalMarkdown(draft)) {
    throw new Error("This note is edited as text now; change it in the note body instead");
  }
}

function noteJournalFields(draft: Doc<"insightDrafts">, blocks: Doc<"insightDraftBlocks">[]) {
  return {
    markdown_body: noteMarkdown(draft, blocks),
    markdown_revision: draft.markdownRevision ?? 0,
    markdown_canonical: hasCanonicalMarkdown(draft),
    journal_date: draft.journalDate ?? journalDateFromTimestamp(draft.createdAt),
    source: draft.source ?? inferSourceFromBlocks(blocks) ?? null,
  };
}

function canonicalTextBlock(id: string, markdownBody: string, createdAt: number, updatedAt: number) {
  return {
    id: `${id}:markdown`,
    order: 0,
    type: "text" as const,
    text: markdownBody,
    highlight_text: null,
    highlight_word_indices: [] as number[],
    link_url: null,
    scripture_ref: null,
    dictionary_meta: null,
    created_at: toIso(createdAt),
    updated_at: toIso(updatedAt),
  };
}

function publicBlock<T extends AnyInsightBlock>(b: T) {
  return {
    id: b._id as T["_id"],
    order: b.order,
    type: b.type,
    text: b.text ?? null,
    highlight_text: b.highlightText ?? null,
    highlight_word_indices: b.highlightWordIndices ?? [],
    link_url: b.linkUrl ?? null,
    scripture_ref: b.scriptureRef ?? null,
    dictionary_meta: b.dictionaryMeta
      ? {
          edition: b.dictionaryMeta.edition,
          word: b.dictionaryMeta.word,
          heading: b.dictionaryMeta.heading ?? null,
          pronounce: b.dictionaryMeta.pronounce ?? null,
        }
      : null,
  };
}

async function appendBlockToMarkdown(
  ctx: MutationCtx,
  draft: Doc<"insightDrafts">,
  block: Parameters<typeof blockToMarkdown>[0],
  now: number,
  blankLineAfter = false
) {
  const patch: Partial<Doc<"insightDrafts">> = {
    updatedAt: now,
    lastActiveAt: now,
    markdownRevision: nextRevision(draft),
  };
  if (hasCanonicalMarkdown(draft)) {
    const chunk = blockToMarkdown(block);
    const nextBody = appendMarkdownChunk(draft.markdownBody, blankLineAfter && chunk ? `${chunk}\n\n` : chunk);
    if (nextBody.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long");
    patch.markdownBody = nextBody;
  }
  await ctx.db.patch(draft._id, patch);
}

export const listMyDrafts = query({
  args: {},
  handler: async (ctx) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return [];
    const drafts = await ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_last_active", (q) => q.eq("clerkId", clerkId))
      .order("desc")
      .collect();
    const rows = [];
    for (const d of drafts) {
      const blocks = await draftBlocks(ctx, d._id);
      const { markdown_body: body, ...journal } = noteJournalFields(d, blocks);
      rows.push({
        id: d._id,
        title: d.title,
        status: d.status,
        visibility: d.visibility ?? "private",
        tags: d.tags ?? [],
        created_at: toIso(d.createdAt),
        updated_at: toIso(d.updatedAt),
        last_active_at: toIso(d.lastActiveAt),
        block_count: blocks.length,
        excerpt: hasCanonicalMarkdown(d) ? markdownExcerpt(d.markdownBody) : draftExcerpt(blocks),
        scripture_refs: draftScriptureRefs(blocks),
        ...journal,
        has_reflection: !!body.trim(),
        reading_at: readingAtIso(d),
      });
    }
    return rows;
  },
});

export const getDraft = query({
  args: { draftId: v.id("insightDrafts") },
  handler: async (ctx, args) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return null;
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    const blocks = await draftBlocks(ctx, args.draftId);
    return {
      id: draft._id,
      title: draft.title,
      status: draft.status,
      visibility: draft.visibility ?? "private",
      tags: draft.tags ?? [],
      created_at: toIso(draft.createdAt),
      updated_at: toIso(draft.updatedAt),
      last_active_at: toIso(draft.lastActiveAt),
      ...noteJournalFields(draft, blocks),
      reading_at: readingAtIso(draft),
      blocks: blocks.map((b) => ({
        ...publicBlock(b),
        created_at: toIso(b.createdAt),
        updated_at: toIso(b.updatedAt),
      })),
    };
  },
});

export const listMyScriptureRefsForChapter = query({
  args: { volume: v.string(), book: v.string(), chapter: v.number() },
  handler: async (ctx, args) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return [];
    const drafts = await ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_last_active", (q) => q.eq("clerkId", clerkId))
      .order("desc")
      .collect();
    const out: Array<{
      draftId: Id<"insightDrafts">;
      draftTitle: string;
      verseStart: number;
      verseEnd: number;
      status: "draft" | "published";
      hasReflection: boolean;
    }> = [];
    for (const draft of drafts) {
      if (draft.status !== "draft" && draft.status !== "published") continue;
      const status = draft.status;
      const seen = new Set<string>();
      const blocks = hasCanonicalMarkdown(draft) ? [] : await draftBlocks(ctx, draft._id);
      const markdown = noteMarkdown(draft, blocks);
      const hasReflection = !!markdown.trim();
      const push = (verseStart: number, verseEnd: number) => {
        const start = Math.min(verseStart, verseEnd);
        const end = Math.max(verseStart, verseEnd);
        const key = `${start}-${end}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ draftId: draft._id, draftTitle: draft.title, verseStart: start, verseEnd: end, status, hasReflection });
      };
      const cited = scriptureLinksForChapter(markdown, args);
      for (const ref of cited) push(ref.verseStart, ref.verseEnd);
      const anchor = draft.entryRequestId?.startsWith(VERSE_NOTE_KEY_PREFIX)
        ? draft.verseAnchor
          ? sourceVersesInChapter({ kind: "scripture", ...draft.verseAnchor, verseStart: draft.verseAnchor.verse }, args)
          : sourceVersesInChapter(draft.source, args)
        : null;
      if (anchor) push(anchor.verseStart, anchor.verseEnd);
    }
    return out;
  },
});

export const getSharedDraft = query({
  args: { draftId: v.id("insightDrafts") },
  handler: async (ctx, args) => {
    const draft = await ctx.db.get(args.draftId);
    if (!draft) return null;
    const viewerClerkId = await getViewerClerkId(ctx);
    const visible = await canViewInsight(ctx, draft, viewerClerkId, true);
    if (!visible) return null;

    const author = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", draft.clerkId))
      .unique();
    const blocks = await draftBlocks(ctx, args.draftId);

    return {
      id: draft._id,
      user_id: draft.clerkId,
      author_name: author?.displayName ?? null,
      title: draft.title,
      status: draft.status,
      visibility: draft.visibility ?? "private",
      tags: draft.tags ?? [],
      updated_at: toIso(draft.updatedAt),
      ...noteJournalFields(draft, blocks),
      blocks: hasCanonicalMarkdown(draft)
        ? [canonicalTextBlock(String(draft._id), draft.markdownBody, draft.createdAt, draft.updatedAt)]
        : blocks.map(publicBlock),
    };
  },
});

export const createDraft = mutation({
  args: {
    title: v.optional(v.string()),
    visibility: v.optional(insightVisibility),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const now = Date.now();
    const title = (args.title ?? "").trim() || "Untitled insight";
    const id = await ctx.db.insert("insightDrafts", {
      clerkId,
      title,
      status: "draft",
      visibility: args.visibility ?? "private",
      tags: normalizeTags(args.tags),
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    });
    return { id };
  },
});

export const createJournalNote = mutation({
  args: {
    journalDate: v.string(),
    source: v.optional(noteSourceValidator),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    if (!isJournalDate(args.journalDate)) throw new Error("Journal date must be a real YYYY-MM-DD date");
    const source = args.source ? normalizeNoteSource(args.source) : undefined;
    const now = Date.now();
    const id = await ctx.db.insert("insightDrafts", {
      clerkId,
      title: DEFAULT_NOTE_TITLE,
      status: "draft",
      visibility: "private",
      tags: [],
      markdownBody: "",
      markdownRevision: 0,
      journalDate: args.journalDate,
      source,
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    });
    return { id, markdownRevision: 0 };
  },
});

export const createJournalEntry = mutation({
  args: {
    journalDate: v.string(),
    source: v.optional(noteSourceValidator),
    markdownBody: v.string(),
    logReading: v.boolean(),
    requestId: v.string(),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    if (!isJournalDate(args.journalDate)) throw new Error("Journal date must be a real YYYY-MM-DD date");
    const problem = requestIdProblem(args.requestId);
    if (problem || isHistoryKey(args.requestId) || isMigrationKey(args.requestId)) throw new Error(problem ?? "Invalid request id");
    if (args.markdownBody.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long");
    if (!args.logReading && !args.markdownBody.trim()) throw new Error("Add a note or log reading");
    const source = args.source ? normalizeNoteSource(args.source) : undefined;
    if (args.logReading && !source) throw new Error("Choose what you read");

    if (await wasEntryDeleted(ctx, clerkId, args.requestId)) return { id: null, duplicate: true, deleted: true, markdownRevision: null };
    const now = Date.now();
    const content = {
      title: deriveNoteTitle(args.markdownBody),
      markdownBody: args.markdownBody,
      journalDate: args.journalDate,
      source,
    };
    const fingerprint = entryContentFingerprint({ ...content, logReading: args.logReading });
    const existing = await findEntryByKey(ctx, clerkId, args.requestId);
    if (existing) {
      const current =
        existing.markdownBody !== undefined && existing.journalDate !== undefined
          ? entryContentFingerprint({
              markdownBody: existing.markdownBody,
              journalDate: existing.journalDate,
              source: existing.source,
              logReading: existing.readingAt !== undefined,
            })
          : null;
      const requestRevision = existing.entryRequestRevision ?? 0;
      const untouched =
        (existing.markdownRevision ?? 0) === requestRevision &&
        existing.updatedAt === existing.createdAt &&
        current !== null &&
        current === existing.entryRequestFingerprint;
      if (untouched && existing.status === "draft") {
        const revision = args.markdownBody === existing.markdownBody ? requestRevision : requestRevision + 1;
        await ctx.db.patch(existing._id, {
          ...content,
          readingAt: args.logReading ? existing.readingAt ?? existing.createdAt : undefined,
          markdownRevision: revision,
          entryRequestFingerprint: fingerprint,
          entryRequestRevision: revision,
        });
        return { id: existing._id, duplicate: true, deleted: false, markdownRevision: revision };
      }
      if (fingerprint === current) {
        return { id: existing._id, duplicate: true, deleted: false, markdownRevision: existing.markdownRevision ?? 0 };
      }
      if (fingerprint === existing.entryRequestFingerprint) {
        return { id: existing._id, duplicate: true, deleted: false, markdownRevision: existing.entryRequestRevision ?? 0 };
      }
      throw new ConvexError({
        code: "ENTRY_CONFLICT",
        message: "This entry changed since it was first saved",
        id: existing._id,
        journalDate: existing.journalDate ?? journalDateFromTimestamp(existing.createdAt),
      });
    }
    const id = await ctx.db.insert("insightDrafts", {
      clerkId,
      status: "draft",
      visibility: "private",
      tags: [],
      ...content,
      markdownRevision: 0,
      readingAt: args.logReading ? now : undefined,
      entryRequestId: args.requestId,
      entryRequestFingerprint: fingerprint,
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    });
    return { id, duplicate: false, deleted: false, markdownRevision: 0 };
  },
});

async function openReadingEntryFor(ctx: MutationCtx, readingId: Id<"readingLogs"> | Id<"chapterReads">): Promise<{ id: Id<"insightDrafts"> } | null> {
  const clerkId = await requireClerkId(ctx);
  const row = await ctx.db.get(readingId);
  if (!row || row.clerkId !== clerkId) throw new Error("Reading not found");
  const isLog = "requestId" in row;
  const historyKey = isLog ? readingLogHistoryKey(row) : chapterReadHistoryKey(row);
  const existing = await findEntryByKey(ctx, clerkId, historyKey);
  if (existing) return { id: existing._id };
  if (await wasEntryDeleted(ctx, clerkId, historyKey)) return null;
  const now = Date.now();
  const id = await ctx.db.insert("insightDrafts", {
    clerkId,
    title: DEFAULT_NOTE_TITLE,
    status: "draft",
    visibility: "private",
    tags: [],
    markdownBody: "",
    markdownRevision: 0,
    source: isLog ? row.source : scriptureSource(row),
    journalDate: isLog ? row.journalDate : journalDateFromTimestamp(row.readAt),
    readingAt: row.readAt,
    readingHistoryKey: historyKey,
    entryRequestId: historyKey,
    createdAt: row.readAt,
    updatedAt: now,
    lastActiveAt: now,
  });
  return { id };
}

export const openReadingEntry = mutation({
  args: { readingId: v.union(v.id("readingLogs"), v.id("chapterReads")) },
  handler: async (ctx, args) => {
    const opened = await openReadingEntryFor(ctx, args.readingId);
    if (!opened) throw new Error("Reading not found");
    return opened;
  },
});

export const openReadingEntryUnlessDeleted = mutation({
  args: { readingId: v.union(v.id("readingLogs"), v.id("chapterReads")) },
  handler: async (ctx, args) => ({ id: (await openReadingEntryFor(ctx, args.readingId))?.id ?? null }),
});

export const setJournalReading = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    logged: v.boolean(),
    source: v.optional(noteSourceValidator),
    journalDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft entries can be edited");
    if (args.journalDate !== undefined && !isJournalDate(args.journalDate)) throw new Error("Choose a valid reading date");
    const blocks = await draftBlocks(ctx, draft._id);
    const source = args.source ? normalizeNoteSource(args.source) : draft.source ?? inferSourceFromBlocks(blocks);
    if (args.logged && !source) throw new Error("This entry has no reading source");
    if (!args.logged && !noteMarkdown(draft, blocks).trim()) throw new Error("Add a note before removing the reading");
    await ctx.db.patch(draft._id, {
      source: source ?? undefined,
      journalDate: args.journalDate ?? draft.journalDate ?? journalDateFromTimestamp(draft.createdAt),
      readingAt: args.logged ? draft.readingAt ?? Date.now() : undefined,
      updatedAt: Date.now(),
    });
    return { ok: true };
  },
});

export const saveJournalNote = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    markdownBody: v.string(),
    expectedRevision: v.number(),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft notes can be edited");
    if (args.markdownBody.length > NOTE_MARKDOWN_MAX) throw new Error("This note is too long");
    if (!Number.isInteger(args.expectedRevision) || args.expectedRevision < 0) {
      throw new Error("Invalid revision");
    }
    const currentRevision = draft.markdownRevision ?? 0;
    if (args.expectedRevision !== currentRevision) {
      throw new ConvexError({
        code: "REVISION_CONFLICT",
        message: "This note changed since it was opened",
        currentRevision,
      });
    }
    const now = Date.now();
    const revision = currentRevision + 1;
    const title = deriveNoteTitle(args.markdownBody);
    const patch: Partial<Doc<"insightDrafts">> = {
      markdownBody: args.markdownBody,
      markdownRevision: revision,
      title,
      updatedAt: now,
      lastActiveAt: now,
    };
    if (!draft.journalDate) patch.journalDate = journalDateFromTimestamp(draft.createdAt);
    if (!draft.source) {
      const inferred = inferSourceFromBlocks(await draftBlocks(ctx, draft._id));
      if (inferred) patch.source = inferred;
    }
    await ctx.db.patch(draft._id, patch);
    return { ok: true, markdownRevision: revision, title };
  },
});

export const listMyJournal = query({
  args: { includeAutomatic: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return [];
    const me = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
      .unique();
    const authorLabel = me?.displayName?.trim() || "You";

    const entries = [];
    const drafts = await ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_last_active", (q) => q.eq("clerkId", clerkId))
      .collect();
    const migratedVerseNotes = await deletedEntryKeysWithPrefix(ctx, clerkId, VERSE_NOTE_KEY_PREFIX);
    for (const draft of drafts) {
      if (draft.entryRequestId) migratedVerseNotes.add(draft.entryRequestId);
      const blocks = await draftBlocks(ctx, draft._id);
      const fields = noteJournalFields(draft, blocks);
      if (!args.includeAutomatic && !fields.markdown_body.trim()) {
        const autoRequest = await openedReadingRequest(ctx, draft.readingHistoryKey);
        if (isUnchangedAutoRead(autoRequest, { journalDate: draft.journalDate, source: draft.source, markdownBody: fields.markdown_body })) continue;
      }
      entries.push({
        kind: "note" as const,
        id: draft._id,
        title: draft.title,
        status: draft.status,
        visibility: draft.visibility ?? "private",
        journal_date: fields.journal_date,
        source: fields.source,
        reading_at: readingAtIso(draft),
        excerpt: markdownExcerpt(fields.markdown_body),
        has_reflection: !!fields.markdown_body.trim(),
        markdown_revision: fields.markdown_revision,
        markdown_canonical: fields.markdown_canonical,
        read_only: false as const,
        author_label: authorLabel,
        created_at: toIso(draft.createdAt),
        updated_at: toIso(draft.updatedAt),
      });
    }

    const annotations = await ctx.db
      .query("verseAnnotations")
      .withIndex("by_user_chapter", (q) => q.eq("clerkId", clerkId))
      .collect();
    for (const row of annotations) {
      if (!row.body?.trim() || migratedVerseNotes.has(verseNoteKey(row._id, row.body))) continue;
      entries.push({
        kind: "verse_annotation" as const,
        id: row._id,
        title: null,
        body: row.body,
        journal_date: journalDateFromTimestamp(row.createdAt),
        source: scriptureSource({
          volume: row.volume,
          book: row.book,
          chapter: row.chapter,
          verseStart: row.verse,
          verseEnd: row.verse,
        }),
        highlight_color: row.highlightColor ?? null,
        read_only: true as const,
        author_label: authorLabel,
        created_at: toIso(row.createdAt),
        updated_at: toIso(row.updatedAt),
      });
    }

    entries.sort((a, b) => {
      if (a.journal_date !== b.journal_date) return a.journal_date < b.journal_date ? 1 : -1;
      return a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0;
    });
    return entries;
  },
});

export const searchMyJournal = query({
  args: { query: v.string(), group: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return { results: [], complete: true, limited: false };
    return await runJournalSearch(ctx, clerkId, args.query, args.group);
  },
});

export const setActiveDraft = mutation({
  args: { draftId: v.id("insightDrafts") },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    await getDraftOrThrow(ctx, args.draftId, clerkId);
    const now = Date.now();
    await ctx.db.patch(args.draftId, { lastActiveAt: now, updatedAt: now });
    return { ok: true };
  },
});

export const renameDraft = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be renamed");
    const title = args.title.trim();
    if (!title) throw new Error("Title is required");
    await ctx.db.patch(args.draftId, {
      title,
      updatedAt: Date.now(),
      ...(hasCanonicalMarkdown(draft) ? {} : { markdownRevision: nextRevision(draft) }),
    });
    return { ok: true };
  },
});

export const saveDraftSettings = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    title: v.optional(v.string()),
    visibility: v.optional(insightVisibility),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    const patch: Partial<Doc<"insightDrafts">> = {
      updatedAt: Date.now(),
      lastActiveAt: Date.now(),
    };
    if (args.title !== undefined) {
      const title = args.title.trim();
      if (!title) throw new Error("Title is required");
      patch.title = title;
      if (!hasCanonicalMarkdown(draft) && title !== draft.title) patch.markdownRevision = nextRevision(draft);
    }
    if (args.visibility !== undefined) patch.visibility = args.visibility;
    if (args.tags !== undefined) patch.tags = normalizeTags(args.tags);
    await ctx.db.patch(args.draftId, patch);
    return { ok: true };
  },
});

export const deleteDraft = mutation({
  args: { draftId: v.id("insightDrafts") },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status === "published") throw new Error("Published insights cannot be deleted");
    await deleteDraftWithDependencies(ctx, clerkId, draft);
    return { ok: true };
  },
});

export const addBlock = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    type: insightBlockType,
    text: v.optional(v.string()),
    highlightText: v.optional(v.string()),
    highlightWordIndices: v.optional(v.array(v.number())),
    linkUrl: v.optional(v.string()),
    scriptureRef: v.optional(scriptureRefValidator),
    dictionaryMeta: v.optional(dictionaryMetaValidator),
    blankLineAfter: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    const now = Date.now();
    const blocks = await ctx.db
      .query("insightDraftBlocks")
      .withIndex("by_draft_order", (q) => q.eq("draftId", args.draftId))
      .collect();
    const nextOrder = blocks.length > 0 ? blocks[blocks.length - 1].order + 1 : 0;
    const block = {
      draftId: args.draftId,
      order: nextOrder,
      type: args.type,
      text: args.text?.trim() || undefined,
      highlightText: args.highlightText?.trim() || undefined,
      highlightWordIndices: args.highlightWordIndices,
      linkUrl: args.linkUrl?.trim() || undefined,
      scriptureRef: args.scriptureRef,
      blankLineAfter: args.blankLineAfter || undefined,
      dictionaryMeta: args.dictionaryMeta
        ? {
            edition: args.dictionaryMeta.edition,
            word: args.dictionaryMeta.word.trim(),
            heading: args.dictionaryMeta.heading?.trim() || undefined,
            pronounce: args.dictionaryMeta.pronounce?.trim() || undefined,
          }
        : undefined,
      createdAt: now,
      updatedAt: now,
    };
    const id = await ctx.db.insert("insightDraftBlocks", block);
    await appendBlockToMarkdown(ctx, draft, block, now, args.blankLineAfter ?? false);
    return { id };
  },
});

export const appendScriptureBlock = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    volume: v.string(),
    book: v.string(),
    chapter: v.number(),
    verseStart: v.number(),
    verseEnd: v.number(),
    reference: v.string(),
    text: v.optional(v.string()),
    highlightText: v.optional(v.string()),
    highlightWordIndices: v.optional(v.array(v.number())),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    const now = Date.now();
    const blocks = await ctx.db
      .query("insightDraftBlocks")
      .withIndex("by_draft_order", (q) => q.eq("draftId", args.draftId))
      .collect();
    const nextOrder = blocks.length > 0 ? blocks[blocks.length - 1].order + 1 : 0;
    const block = {
      draftId: args.draftId,
      order: nextOrder,
      type: "scripture" as const,
      text: args.text?.trim() || undefined,
      highlightText: args.highlightText?.trim() || undefined,
      highlightWordIndices: args.highlightWordIndices,
      scriptureRef: {
        volume: args.volume,
        book: args.book,
        chapter: args.chapter,
        verseStart: Math.min(args.verseStart, args.verseEnd),
        verseEnd: Math.max(args.verseStart, args.verseEnd),
        reference: args.reference,
      },
      createdAt: now,
      updatedAt: now,
    };
    const id = await ctx.db.insert("insightDraftBlocks", block);
    await appendBlockToMarkdown(ctx, draft, block, now);
    return { id };
  },
});

export const updateBlock = mutation({
  args: {
    blockId: v.id("insightDraftBlocks"),
    text: v.optional(v.string()),
    highlightText: v.optional(v.string()),
    highlightWordIndices: v.optional(v.array(v.number())),
    linkUrl: v.optional(v.string()),
    scriptureRef: v.optional(scriptureRefValidator),
    dictionaryMeta: v.optional(dictionaryMetaValidator),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const { block, draft } = await getBlockOrThrow(ctx, args.blockId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    assertNotMarkdownBacked(draft);
    const patch: Partial<Doc<"insightDraftBlocks">> = { updatedAt: Date.now() };
    if (args.text !== undefined) patch.text = args.text.trim() || undefined;
    if (args.highlightText !== undefined) patch.highlightText = args.highlightText.trim() || undefined;
    if (args.highlightWordIndices !== undefined) patch.highlightWordIndices = args.highlightWordIndices;
    if (args.linkUrl !== undefined) patch.linkUrl = args.linkUrl.trim() || undefined;
    if (args.scriptureRef !== undefined) patch.scriptureRef = args.scriptureRef;
    if (args.dictionaryMeta !== undefined) {
      patch.dictionaryMeta = {
        edition: args.dictionaryMeta.edition,
        word: args.dictionaryMeta.word.trim(),
        heading: args.dictionaryMeta.heading?.trim() || undefined,
        pronounce: args.dictionaryMeta.pronounce?.trim() || undefined,
      };
    }
    await ctx.db.patch(block._id, patch);
    const now = Date.now();
    await ctx.db.patch(draft._id, { updatedAt: now, lastActiveAt: now, markdownRevision: nextRevision(draft) });
    return { ok: true };
  },
});

export const removeBlock = mutation({
  args: { blockId: v.id("insightDraftBlocks") },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const { block, draft } = await getBlockOrThrow(ctx, args.blockId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    assertNotMarkdownBacked(draft);
    await ctx.db.delete(block._id);
    const remaining = await ctx.db
      .query("insightDraftBlocks")
      .withIndex("by_draft_order", (q) => q.eq("draftId", draft._id))
      .collect();
    const now = Date.now();
    await Promise.all(
      remaining.map((item, idx) =>
        item.order === idx ? null : ctx.db.patch(item._id, { order: idx, updatedAt: now })
      )
    );
    await ctx.db.patch(draft._id, { updatedAt: now, lastActiveAt: now, markdownRevision: nextRevision(draft) });
    return { ok: true };
  },
});

export const reorderBlocks = mutation({
  args: { draftId: v.id("insightDrafts"), blockIds: v.array(v.id("insightDraftBlocks")) },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Only draft insights can be edited");
    assertNotMarkdownBacked(draft);
    const currentBlocks = await ctx.db
      .query("insightDraftBlocks")
      .withIndex("by_draft", (q) => q.eq("draftId", args.draftId))
      .collect();
    const currentIds = new Set(currentBlocks.map((b) => String(b._id)));
    if (currentBlocks.length !== args.blockIds.length) throw new Error("All blocks must be included");
    for (const id of args.blockIds) {
      if (!currentIds.has(String(id))) throw new Error("Invalid block order");
    }
    const now = Date.now();
    await Promise.all(args.blockIds.map((id, idx) => ctx.db.patch(id, { order: idx, updatedAt: now })));
    await ctx.db.patch(args.draftId, { updatedAt: now, lastActiveAt: now, markdownRevision: nextRevision(draft) });
    return { ok: true };
  },
});

export const publishDraft = mutation({
  args: {
    draftId: v.id("insightDrafts"),
    title: v.optional(v.string()),
    summary: v.optional(v.string()),
    visibility: v.optional(insightVisibility),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const draft = await getDraftOrThrow(ctx, args.draftId, clerkId);
    if (draft.status !== "draft") throw new Error("Insight has already been published");
    const blocks = await ctx.db
      .query("insightDraftBlocks")
      .withIndex("by_draft_order", (q) => q.eq("draftId", args.draftId))
      .collect();
    const canonical = hasCanonicalMarkdown(draft);
    if (canonical) {
      if (!draft.markdownBody.trim()) throw new Error("Write something before publishing");
    } else if (blocks.length === 0) {
      throw new Error("Add at least one block before publishing");
    }
    const now = Date.now();
    const title = (args.title ?? draft.title).trim();
    if (!title) throw new Error("Title is required");
    const summary = args.summary?.trim() || undefined;
    const visibility = args.visibility ?? draft.visibility ?? "private";
    const tags = args.tags !== undefined ? normalizeTags(args.tags) : draft.tags ?? [];
    const insightId = await ctx.db.insert("publishedInsights", {
      draftId: draft._id,
      clerkId,
      title,
      summary,
      visibility,
      tags,
      ...(canonical
        ? {
            markdownBody: draft.markdownBody,
            markdownRevision: draft.markdownRevision ?? 0,
            journalDate: draft.journalDate ?? journalDateFromTimestamp(draft.createdAt),
            source: draft.source ?? inferSourceFromBlocks(blocks) ?? undefined,
          }
        : {}),
      blockCount: canonical ? 1 : blocks.length,
      createdAt: draft.createdAt,
      updatedAt: now,
      publishedAt: now,
    });
    if (canonical) {
      await ctx.db.insert("publishedInsightBlocks", {
        insightId,
        order: 0,
        type: "text",
        text: draft.markdownBody,
        createdAt: now,
        updatedAt: now,
      });
    }
    await Promise.all(
      (canonical ? [] : blocks).map((b) =>
        ctx.db.insert("publishedInsightBlocks", {
          insightId,
          order: b.order,
          type: b.type,
          text: b.text,
          highlightText: b.highlightText,
          highlightWordIndices: b.highlightWordIndices,
          linkUrl: b.linkUrl,
          scriptureRef: b.scriptureRef,
          dictionaryMeta: b.dictionaryMeta,
          createdAt: now,
          updatedAt: now,
        })
      )
    );
    await ctx.db.patch(draft._id, {
      status: "published",
      title,
      visibility,
      tags,
      updatedAt: now,
      lastActiveAt: now,
    });
    return { id: insightId };
  },
});

export const getPublishedInsightsFeed = query({
  args: {},
  handler: async (ctx) => {
    const viewerClerkId = await getViewerClerkId(ctx);
    const rows = await ctx.db
      .query("publishedInsights")
      .withIndex("by_published_at")
      .order("desc")
      .take(50);
    const out = [];
    for (const row of rows) {
      const visible = await canViewInsight(ctx, row, viewerClerkId, false);
      if (!visible) continue;
      const author = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", row.clerkId)).unique();
      const blocks = await ctx.db
        .query("publishedInsightBlocks")
        .withIndex("by_insight_order", (q) => q.eq("insightId", row._id))
        .collect();
      out.push({
        id: row._id,
        user_id: row.clerkId,
        author_name: author?.displayName ?? null,
        title: row.title,
        summary: row.summary ?? null,
        visibility: row.visibility ?? "private",
        tags: row.tags ?? [],
        block_count: row.blockCount,
        published_at: toIso(row.publishedAt),
        markdown_body: typeof row.markdownBody === "string" ? row.markdownBody : null,
        markdown_revision: row.markdownRevision ?? null,
        journal_date: row.journalDate ?? null,
        source: row.source ?? null,
        blocks:
          typeof row.markdownBody === "string"
            ? [canonicalTextBlock(String(row._id), row.markdownBody, row.createdAt, row.updatedAt)]
            : blocks.map(publicBlock),
      });
    }
    return out;
  },
});

export const importDeviceNoteArgs = {
  deviceId: v.string(),
  expectedOwner: v.string(),
  markdownBody: v.string(),
  journalDate: v.string(),
  source: v.optional(noteSourceValidator),
  createdAt: v.number(),
  updatedAt: v.number(),
  readingAt: v.optional(v.number()),
  verseAnchor: v.optional(verseAnchorValidator),
};

export async function importDeviceNoteFor(ctx: MutationCtx, clerkId: string, args: ObjectType<typeof importDeviceNoteArgs>) {
  if (requestIdProblem(args.deviceId) || !isJournalDate(args.journalDate) || args.markdownBody.length > NOTE_MARKDOWN_MAX) {
    if (clerkId !== args.expectedOwner) throw new Error("The signed-in account changed before import");
    throw new Error("Invalid device note");
  }
  const existingRecordId = await findDeviceImportReceipt(ctx, clerkId, args.deviceId, args.expectedOwner);
  if (existingRecordId) return { id: ctx.db.normalizeId("insightDrafts", existingRecordId)! };
  const source = args.source ? normalizeNoteSource(args.source) : undefined;
  if (args.readingAt !== undefined && !source) throw new Error("Choose what you read");
  if (![args.createdAt, args.updatedAt, args.readingAt ?? 0].every((value) => Number.isFinite(value) && value >= 0 && value <= Date.now() + 86400000)) {
    throw new Error("Invalid device timestamps");
  }
  const verseAnchor = args.verseAnchor ?? sourceVerseAnchor(source);
  const spanKey = await deviceVerseNoteKey(ctx, clerkId, args.deviceId, !!verseAnchor);
  const id = await ctx.db.insert("insightDrafts", {
    clerkId,
    status: "draft",
    visibility: "private",
    tags: [],
    title: deriveNoteTitle(args.markdownBody),
    markdownBody: args.markdownBody,
    markdownRevision: 0,
    journalDate: args.journalDate,
    source,
    readingAt: args.readingAt,
    ...(spanKey ? { entryRequestId: spanKey } : {}),
    ...(spanKey && verseAnchor ? { verseAnchor } : {}),
    createdAt: args.createdAt,
    updatedAt: args.updatedAt,
    lastActiveAt: args.updatedAt,
  });
  await recordDeviceImportReceipt(ctx, clerkId, args.deviceId, id);
  return { id };
}

export const importDeviceNote = mutation({
  args: importDeviceNoteArgs,
  handler: async (ctx, args) => importDeviceNoteFor(ctx, await requireClerkId(ctx), args),
});
