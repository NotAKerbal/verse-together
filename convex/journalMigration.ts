import { ConvexError, v } from "convex/values";
import { mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireClerkId } from "./utils";
import {
  deriveNoteTitle,
  entryContentFingerprint,
  guideNoteKey,
  guideNotePrefix,
  journalDateFromTimestamp,
  keyPrefixUpperBound,
  legacyNoteText,
  markdownLink,
  normalizeNoteSource,
  quoteLines,
  scriptureSource,
  SOURCE_LABEL_MAX,
  verseNoteKey,
  verseNotePrefix,
  type NoteSource,
  type VerseAnchor,
} from "./noteJournal";
import { passageTarget, passageTitle } from "../shared/passagePreview.ts";
import { guideNoteLink } from "../shared/guideNoteLink.ts";
import { scriptureVolumeSpellings } from "../shared/scriptureVolumes.ts";
import { findBookBySlug } from "../shared/cfmScriptures.mjs";

export const JOURNAL_MIGRATION_BATCH_SIZE = 50;

function verseReference(volume: string, book: string, chapter: number, verse: number): string | undefined {
  const target = passageTarget(volume, book.toLowerCase().replace(/[^a-z0-9]/g, ""), chapter, verse);
  return target ? passageTitle(target) : undefined;
}

type PendingNote = {
  key: string;
  verseAnchor?: VerseAnchor;
  timeZone?: string;
  markdownBody: string;
  source?: NoteSource;
  createdAt: number;
  updatedAt: number;
};

export async function deletedEntryKeysWithPrefix(ctx: QueryCtx, clerkId: string, prefix: string): Promise<Set<string>> {
  const rows = await ctx.db
    .query("journalEntryDeletions")
    .withIndex("by_clerk_key", (q) => q.eq("clerkId", clerkId).gte("key", prefix).lt("key", keyPrefixUpperBound(prefix)))
    .collect();
  return new Set(rows.map((row) => row.key));
}

async function entryKeyUsed(ctx: QueryCtx, clerkId: string, key: string): Promise<boolean> {
  const entry = await ctx.db
    .query("insightDrafts")
    .withIndex("by_clerk_entry_request", (q) => q.eq("clerkId", clerkId).eq("entryRequestId", key))
    .first();
  if (entry) return true;
  const deleted = await ctx.db
    .query("journalEntryDeletions")
    .withIndex("by_clerk_key", (q) => q.eq("clerkId", clerkId).eq("key", key))
    .first();
  return deleted !== null;
}

async function copyNote(ctx: MutationCtx, clerkId: string, prefix: string, note: PendingNote): Promise<boolean> {
  if (await entryKeyUsed(ctx, clerkId, note.key)) return false;
  const copies = await ctx.db
    .query("insightDrafts")
    .withIndex("by_clerk_entry_request", (q) =>
      q.eq("clerkId", clerkId).gte("entryRequestId", prefix).lt("entryRequestId", keyPrefixUpperBound(prefix))
    )
    .collect();
  const untouched = copies.find(
    (draft) =>
      draft.status === "draft" &&
      draft.visibility === "private" &&
      draft.readingAt === undefined &&
      draft.entryRequestFingerprint ===
        entryContentFingerprint({
          markdownBody: draft.markdownBody ?? "",
          journalDate: draft.journalDate ?? journalDateFromTimestamp(draft.createdAt),
          source: draft.source,
          logReading: false,
        })
  );
  if (!untouched) {
    await insertMigratedEntry(ctx, clerkId, note);
    return true;
  }
  const journalDate = untouched.journalDate ?? journalDateFromTimestamp(untouched.createdAt);
  const generatedTitle = untouched.title === deriveNoteTitle(untouched.markdownBody ?? "");
  await ctx.db.patch(untouched._id, {
    ...(generatedTitle ? { title: deriveNoteTitle(note.markdownBody) } : {}),
    markdownBody: note.markdownBody,
    markdownRevision: (untouched.markdownRevision ?? 0) + 1,
    entryRequestId: note.key,
    entryRequestFingerprint: entryContentFingerprint({
      markdownBody: note.markdownBody,
      journalDate,
      source: untouched.source,
      logReading: false,
    }),
    updatedAt: Math.max(untouched.updatedAt, note.updatedAt),
    lastActiveAt: Math.max(untouched.lastActiveAt, note.updatedAt),
  });
  return true;
}

const TIME_ZONE_MAX = 64;

export function journalDateInZone(timestamp: number, timeZone: string | undefined): string {
  if (!timeZone || timeZone.length > TIME_ZONE_MAX) return journalDateFromTimestamp(timestamp);
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(timestamp));
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    const date = `${part("year")}-${part("month")}-${part("day")}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : journalDateFromTimestamp(timestamp);
  } catch {
    return journalDateFromTimestamp(timestamp);
  }
}

async function insertMigratedEntry(ctx: MutationCtx, clerkId: string, note: PendingNote) {
  const journalDate = journalDateInZone(note.createdAt, note.timeZone);
  await ctx.db.insert("insightDrafts", {
    clerkId,
    status: "draft",
    visibility: "private",
    tags: [],
    title: deriveNoteTitle(note.markdownBody),
    markdownBody: note.markdownBody,
    markdownRevision: 0,
    journalDate,
    source: note.source,
    ...(note.verseAnchor ? { verseAnchor: note.verseAnchor } : {}),
    entryRequestId: note.key,
    entryRequestFingerprint: entryContentFingerprint({
      markdownBody: note.markdownBody,
      journalDate,
      source: note.source,
      logReading: false,
    }),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    lastActiveAt: note.updatedAt,
  });
}

export const migrateMyVerseNotes = mutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), timeZone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const page = await ctx.db
      .query("verseAnnotations")
      .withIndex("by_user_chapter", (q) => q.eq("clerkId", clerkId))
      .paginate({ cursor: args.cursor ?? null, numItems: JOURNAL_MIGRATION_BATCH_SIZE });
    let created = 0;
    for (const row of page.page) {
      if (await copyVerseNote(ctx, clerkId, row, args.timeZone)) created += 1;
    }
    return { created, remaining: !page.isDone, cursor: page.isDone ? null : page.continueCursor };
  },
});

async function copyVerseNote(ctx: MutationCtx, clerkId: string, row: Doc<"verseAnnotations">, timeZone: string | undefined) {
  const body = row.body.trim();
  if (!body) return false;
  const target = passageTarget(row.volume, row.book.toLowerCase().replace(/[^a-z0-9]/g, ""), row.chapter);
  const source = scriptureSource({
    volume: target?.volume ?? row.volume,
    book: target?.book ?? row.book,
    chapter: row.chapter,
    verseStart: row.verse,
    verseEnd: row.verse,
    reference: verseReference(row.volume, row.book, row.chapter, row.verse),
  });
  return await copyNote(ctx, clerkId, verseNotePrefix(row._id), {
    timeZone,
    verseAnchor: { volume: target?.volume ?? row.volume, book: target?.book ?? row.book, chapter: row.chapter, verse: row.verse },
    key: verseNoteKey(row._id, body),
    markdownBody: `${markdownLink(source.label, source.href)}\n\n${legacyNoteText(body)}`,
    source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function verseSpellings(volume: string, book: string): Array<{ volume: string; book: string }> {
  const compact = book.toLowerCase().replace(/[^a-z0-9]/g, "");
  const known = findBookBySlug(compact);
  const names = known ? [known.name, known.name.toLowerCase(), known.slug] : [];
  const books = [...new Set([book, compact, compact.replace(/^(\d)([a-z])/, "$1-$2"), ...names, ...names.map((name) => name.replace(/\s+/g, "-"))])];
  return scriptureVolumeSpellings(volume).flatMap((spelling) => books.map((candidate) => ({ volume: spelling, book: candidate })));
}

export const resolveMyVerseNote = mutation({
  args: { volume: v.string(), book: v.string(), chapter: v.number(), verse: v.number(), timeZone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    for (const { volume, book } of verseSpellings(args.volume, args.book)) {
      const rows = await ctx.db
        .query("verseAnnotations")
        .withIndex("by_user_verse", (q) =>
          q.eq("clerkId", clerkId).eq("volume", volume).eq("book", book).eq("chapter", args.chapter).eq("verse", args.verse)
        )
        .collect();
      for (const row of rows) {
        const body = row.body.trim();
        if (!body) continue;
        await copyVerseNote(ctx, clerkId, row, args.timeZone);
        const entry = await ctx.db
          .query("insightDrafts")
          .withIndex("by_clerk_entry_request", (q) => q.eq("clerkId", clerkId).eq("entryRequestId", verseNoteKey(row._id, body)))
          .first();
        if (entry?.status === "draft") return entry._id;
      }
    }
    return null;
  },
});

function guideNoteLabel(label: string, fallback: string): string {
  const trimmed = label.trim();
  return trimmed && trimmed.length <= SOURCE_LABEL_MAX ? trimmed : fallback;
}

function guideSource(guide: string, label: string): NoteSource | null {
  const link = guideNoteLink(guide);
  return link ? normalizeNoteSource({ kind: link.kind, label: guideNoteLabel(label, link.label), href: link.href }) : null;
}

export const migrateMyGuideNotes = mutation({
  args: { guide: v.string(), label: v.string(), timeZone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const source = guideSource(args.guide, args.label);
    if (!source) {
      throw new ConvexError({
        code: "GUIDE_NOT_MIGRATABLE",
        message: "Notes on this guide can't be moved to the journal",
      });
    }
    const rows = await ctx.db
      .query("guideHighlights")
      .withIndex("by_user_guide", (q) => q.eq("clerkId", clerkId).eq("guide", args.guide))
      .collect();
    let created = 0;
    for (const row of rows) {
      const body = row.body?.trim();
      if (!body || created >= JOURNAL_MIGRATION_BATCH_SIZE) continue;
      const copied = await copyNote(ctx, clerkId, guideNotePrefix(row._id), {
        timeZone: args.timeZone,
        key: guideNoteKey(row._id, body),
        markdownBody: `${quoteLines(legacyNoteText(row.exact))}\n\n${legacyNoteText(body)}`,
        source,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
      if (copied) created += 1;
    }
    const remaining = created >= JOURNAL_MIGRATION_BATCH_SIZE;
    return { created, remaining, cursor: null };
  },
});

export const migrateMyGuideNotesPage = mutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), timeZone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const page = await ctx.db
      .query("guideHighlights")
      .withIndex("by_user_guide", (q) => q.eq("clerkId", clerkId))
      .paginate({ cursor: args.cursor ?? null, numItems: JOURNAL_MIGRATION_BATCH_SIZE });
    let created = 0;
    for (const row of page.page) {
      const body = row.body?.trim();
      if (!body) continue;
      const source = guideSource(row.guide, "") ?? undefined;
      const copied = await copyNote(ctx, clerkId, guideNotePrefix(row._id), {
        timeZone: args.timeZone,
        key: guideNoteKey(row._id, body),
        markdownBody: `${quoteLines(legacyNoteText(row.exact))}\n\n${legacyNoteText(body)}`,
        source,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      });
      if (copied) created += 1;
    }
    return { created, remaining: !page.isDone, cursor: page.isDone ? null : page.continueCursor };
  },
});
