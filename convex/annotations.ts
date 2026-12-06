import { v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { getViewerClerkId, requireClerkId } from "./utils";
import {
  annotationProblem,
  markColorsProblem,
  textMarksProblem,
  mergeTextMarks,
  applyVerseMarks,
  nextUnderlineColor,
  savedUnderlineColor,
  underlineProblem,
  verseMarksProblem,
  GUIDE_HIGHLIGHTS_PER_GUIDE,
  GUIDE_KEY_PATTERN,
  applyGuidePatch,
  guideHighlightProblem,
  guidePatchProblem,
  mergeGuideImport,
  normalizeAnnotationBody,
  sameGuideAnchor,
  type GuideAnchorFields,
  type MarkColor,
  type VerseTextMark,
} from "./annotationRules";
import { findDeviceImportReceipt, recordDeviceImportReceipt } from "./deviceImports";
import { markColorValidator, verseTextMarkValidator, verseTextRangeValidator } from "./markValidators";

const EARLIEST_DEVICE_TIME = Date.UTC(2024, 0, 1);

function importedCreatedAt(deviceImportId: string | undefined, deviceCreatedAt: number | undefined, now: number): number {
  if (!deviceImportId || deviceCreatedAt === undefined || !Number.isFinite(deviceCreatedAt)) return now;
  return Math.min(now, Math.max(EARLIEST_DEVICE_TIME, deviceCreatedAt));
}

function toIso(ts: number): string {
  return new Date(ts).toISOString();
}

type ChapterAnnotationItem = {
  id: Id<"verseAnnotations">;
  text_marks?: VerseTextMark[];
  verse: number;
  body: string;
  visibility: "private";
  highlight_color: MarkColor | null;
  underline: boolean;
  underline_color: MarkColor | null;
  user_id: string;
  is_mine: boolean;
  created_at: string;
  updated_at: string;
};

export const getChapterAnnotations = query({
  args: {
    volume: v.string(),
    book: v.string(),
    chapter: v.number(),
  },
  handler: async (ctx, args) => {
    const viewerClerkId = await getViewerClerkId(ctx);
    const byVerse: Record<number, ChapterAnnotationItem[]> = {};
    if (!viewerClerkId) {
      return { by_verse: byVerse };
    }

    const rows = await ctx.db
      .query("verseAnnotations")
      .withIndex("by_user_chapter", (q) =>
        q.eq("clerkId", viewerClerkId).eq("volume", args.volume).eq("book", args.book).eq("chapter", args.chapter)
      )
      .collect();

    for (const row of rows) {
      const verseRows = byVerse[row.verse] ?? [];
      verseRows.push({
        id: row._id,
        verse: row.verse,
        body: row.body,
        visibility: "private",
        highlight_color: row.highlightColor ?? null,
        text_marks: row.textMarks,
        underline: row.underline === true,
        underline_color: savedUnderlineColor(row),
        user_id: row.clerkId,
        is_mine: true,
        created_at: toIso(row.createdAt),
        updated_at: toIso(row.updatedAt),
      });
      byVerse[row.verse] = verseRows;
    }

    for (const verseRows of Object.values(byVerse)) {
      verseRows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }

    return { by_verse: byVerse };
  },
});

export const upsertVerseAnnotation = mutation({
  args: {
    textMarks: v.optional(v.array(verseTextMarkValidator)),
    deviceImportId: v.optional(v.string()),
    deviceImportOwner: v.optional(v.string()),
    deviceCreatedAt: v.optional(v.number()),
    volume: v.string(),
    book: v.string(),
    chapter: v.number(),
    verse: v.number(),
    body: v.string(),
    highlightColor: v.optional(markColorValidator),
    underline: v.optional(v.boolean()),
    underlineColor: v.optional(markColorValidator),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    if (args.deviceImportId) {
      const existingRecordId = await findDeviceImportReceipt(ctx, clerkId, args.deviceImportId, args.deviceImportOwner);
      if (existingRecordId) return { id: existingRecordId };
    }
    const existing = await ctx.db
      .query("verseAnnotations")
      .withIndex("by_user_verse", (q) =>
        q
          .eq("clerkId", clerkId)
          .eq("volume", args.volume)
          .eq("book", args.book)
          .eq("chapter", args.chapter)
          .eq("verse", args.verse)
      )
      .unique();
    const conflict = underlineProblem(args);
    if (conflict) throw new Error(conflict);
    const underlineColor =
      (args.deviceImportId
        ? savedUnderlineColor(existing) ?? nextUnderlineColor(null, args)
        : nextUnderlineColor(existing, args)) ?? undefined;
    const underline = underlineColor !== undefined;
    const incomingProblem = textMarksProblem(args.textMarks ?? []);
    if (incomingProblem) throw new Error(incomingProblem);
    const textMarks = args.deviceImportId
      ? mergeTextMarks(
          existing?.textMarks ?? [],
          (args.textMarks ?? []).filter((mark) =>
            mark.kind === "highlight" ? !existing?.highlightColor : !savedUnderlineColor(existing)
          )
        )
      : existing?.textMarks?.filter((mark) =>
          mark.kind === "highlight"
            ? (existing.highlightColor ?? undefined) === args.highlightColor
            : savedUnderlineColor(existing) === (underlineColor ?? null)
        ) ?? args.textMarks;
    const marksProblem = textMarksProblem(textMarks ?? []);
    if (marksProblem) throw new Error(marksProblem);
    const problem = annotationProblem(
      args.deviceImportId ? existing?.body || args.body : args.body,
      args.deviceImportId ? existing?.highlightColor ?? args.highlightColor : args.highlightColor,
      underline,
      textMarks
    );
    if (problem) throw new Error(problem);
    let body = normalizeAnnotationBody(args.body);
    const now = Date.now();
    if (existing) {
      const highlightColor = args.deviceImportId ? existing.highlightColor ?? args.highlightColor : args.highlightColor;
      if (args.deviceImportId && existing.body && existing.body !== body) {
        body = body ? `${existing.body}\n\n${body}` : existing.body;
        const mergedProblem = annotationProblem(body, highlightColor, underline, textMarks);
        if (mergedProblem) throw new Error(mergedProblem);
      }
      await ctx.db.patch(existing._id, {
        body,
        visibility: "private",
        textMarks,
        highlightColor,
        underline: underline || undefined,
        underlineColor,
        updatedAt: now,
      });
      if (args.deviceImportId) {
        await recordDeviceImportReceipt(ctx, clerkId, args.deviceImportId, existing._id);
      }
      return { id: existing._id };
    }
    const id = await ctx.db.insert("verseAnnotations", {
      clerkId,
      volume: args.volume,
      book: args.book,
      chapter: args.chapter,
      verse: args.verse,
      body,
      visibility: "private",
      textMarks,
      highlightColor: args.highlightColor,
      underline: underline || undefined,
      underlineColor,
      createdAt: importedCreatedAt(args.deviceImportId, args.deviceCreatedAt, now),
      updatedAt: importedCreatedAt(args.deviceImportId, args.deviceCreatedAt, now),
    });
    if (args.deviceImportId) {
      await recordDeviceImportReceipt(ctx, clerkId, args.deviceImportId, id);
    }
    return { id };
  },
});

export const setVerseMarks = mutation({
  args: {
    volume: v.string(),
    book: v.string(),
    chapter: v.number(),
    verses: v.array(v.number()),
    ranges: v.optional(v.array(verseTextRangeValidator)),
    highlightColor: v.optional(v.union(v.null(), markColorValidator)),
    underline: v.optional(v.boolean()),
    underlineColor: v.optional(markColorValidator),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const verses = Array.from(new Set(args.verses));
    const patch = {
      highlightColor: args.highlightColor,
      underline: args.underline,
      underlineColor: args.underlineColor,
      ranges: args.ranges,
    };
    const problem = verseMarksProblem(verses, patch);
    if (problem) throw new Error(problem);
    const now = Date.now();
    let changed = 0;
    for (const verse of verses) {
      const existing = await ctx.db
        .query("verseAnnotations")
        .withIndex("by_user_verse", (q) =>
          q
            .eq("clerkId", clerkId)
            .eq("volume", args.volume)
            .eq("book", args.book)
            .eq("chapter", args.chapter)
            .eq("verse", verse)
        )
        .unique();
      const next = applyVerseMarks(existing, patch, args.ranges?.find((range) => range.verse === verse));
      if (existing) {
        if (!next.keep) {
          await ctx.db.delete(existing._id);
          changed += 1;
        } else if (
          (existing.highlightColor ?? undefined) !== next.highlightColor ||
          (savedUnderlineColor(existing) ?? undefined) !== next.underlineColor ||
          JSON.stringify(existing.textMarks) !== JSON.stringify(next.textMarks)
        ) {
          await ctx.db.patch(existing._id, {
            textMarks: next.textMarks,
            highlightColor: next.highlightColor,
            underline: next.underline || undefined,
            underlineColor: next.underlineColor,
            updatedAt: now,
          });
          changed += 1;
        }
      } else if (next.keep) {
        await ctx.db.insert("verseAnnotations", {
          clerkId,
          volume: args.volume,
          book: args.book,
          chapter: args.chapter,
          verse,
          body: "",
          visibility: "private",
          textMarks: next.textMarks,
          highlightColor: next.highlightColor,
          underline: next.underline || undefined,
          underlineColor: next.underlineColor,
          createdAt: now,
          updatedAt: now,
        });
        changed += 1;
      }
    }
    return { changed };
  },
});

export const deleteVerseAnnotation = mutation({
  args: {
    annotationId: v.id("verseAnnotations"),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const row = await ctx.db.get(args.annotationId);
    if (!row || row.clerkId !== clerkId) throw new Error("Annotation not found");
    await ctx.db.delete(args.annotationId);
    return { ok: true };
  },
});

const guideAnchorArgs = {
  guide: v.string(),
  part: v.union(v.literal("introduction"), v.literal("reader")),
  startBlock: v.string(),
  startOffset: v.number(),
  endBlock: v.string(),
  endOffset: v.number(),
  exact: v.string(),
  prefix: v.string(),
  suffix: v.string(),
};

export const getGuideHighlights = query({
  args: { guide: v.string() },
  handler: async (ctx, args) => {
    const viewerClerkId = await getViewerClerkId(ctx);
    if (!viewerClerkId || !GUIDE_KEY_PATTERN.test(args.guide)) return [];
    const rows = await ctx.db
      .query("guideHighlights")
      .withIndex("by_user_guide", (q) => q.eq("clerkId", viewerClerkId).eq("guide", args.guide))
      .collect();
    return rows.map((row) => ({
      id: row._id,
      guide: row.guide,
      part: row.part,
      startBlock: row.startBlock,
      startOffset: row.startOffset,
      endBlock: row.endBlock,
      endOffset: row.endOffset,
      exact: row.exact,
      prefix: row.prefix,
      suffix: row.suffix,
      highlightColor: row.highlightColor ?? null,
      underlineColor: row.underlineColor ?? null,
      body: row.body ?? "",
      updatedAt: toIso(row.updatedAt),
    }));
  },
});

function guideAnnotationFields(next: { body: string; highlightColor?: MarkColor; underlineColor?: MarkColor }) {
  return { body: next.body || undefined, highlightColor: next.highlightColor, underlineColor: next.underlineColor };
}

function sameGuideAnnotation(
  row: { body?: string; highlightColor?: MarkColor; underlineColor?: MarkColor },
  next: { body: string; highlightColor?: MarkColor; underlineColor?: MarkColor }
) {
  return (
    (row.body ?? "") === next.body &&
    (row.highlightColor ?? undefined) === next.highlightColor &&
    (row.underlineColor ?? undefined) === next.underlineColor
  );
}

export const saveGuideHighlightArgs = {
  deviceImportId: v.optional(v.string()),
  deviceImportOwner: v.optional(v.string()),
  deviceCreatedAt: v.optional(v.number()),
  ...guideAnchorArgs,
  highlightColor: v.optional(markColorValidator),
  underlineColor: v.optional(markColorValidator),
  body: v.optional(v.string()),
};

export async function saveGuideHighlightFor(ctx: MutationCtx, clerkId: string, args: ObjectType<typeof saveGuideHighlightArgs>) {
  if (args.deviceImportId) {
    const existingRecordId = await findDeviceImportReceipt(ctx, clerkId, args.deviceImportId, args.deviceImportOwner);
    if (existingRecordId) return { id: existingRecordId };
  }
  const problem = guideHighlightProblem(args) ?? guidePatchProblem(args);
  if (problem) throw new Error(problem);
  const rows = await ctx.db
    .query("guideHighlights")
    .withIndex("by_user_guide", (q) => q.eq("clerkId", clerkId).eq("guide", args.guide))
    .collect();
  const now = Date.now();
  const existing = rows.find((row) => sameGuideAnchor(row, args));
  const incoming = { body: args.body, highlightColor: args.highlightColor, underlineColor: args.underlineColor };
  if (existing) {
    const imported = mergeGuideImport(existing, incoming);
    const next = !args.deviceImportId
      ? applyGuidePatch(existing, incoming)
      : !normalizeAnnotationBody(incoming.body ?? "")
        ? { ...imported, body: existing.body ?? "" }
        : imported;
    const bodyProblem = annotationProblem(next.body, next.highlightColor, !!next.underlineColor);
    if (bodyProblem) throw new Error(bodyProblem);
    if (!sameGuideAnnotation(existing, next)) {
      await ctx.db.patch(existing._id, { ...guideAnnotationFields(next), updatedAt: now });
    }
    if (args.deviceImportId) {
      await recordDeviceImportReceipt(ctx, clerkId, args.deviceImportId, existing._id);
    }
    return { id: existing._id };
  }
  const next = applyGuidePatch(null, incoming);
  const emptyProblem = annotationProblem(next.body, next.highlightColor, !!next.underlineColor);
  if (emptyProblem) throw new Error(emptyProblem);
  if (rows.length >= GUIDE_HIGHLIGHTS_PER_GUIDE) throw new Error("Too many highlights in this guide");
  const id = await ctx.db.insert("guideHighlights", {
    clerkId,
    ...guideAnchor(args),
    ...guideAnnotationFields(next),
    createdAt: importedCreatedAt(args.deviceImportId, args.deviceCreatedAt, now),
    updatedAt: importedCreatedAt(args.deviceImportId, args.deviceCreatedAt, now),
  });
  if (args.deviceImportId) {
    await recordDeviceImportReceipt(ctx, clerkId, args.deviceImportId, id);
  }
  return { id };
}

export const saveGuideHighlight = mutation({
  args: saveGuideHighlightArgs,
  handler: async (ctx, args) => saveGuideHighlightFor(ctx, await requireClerkId(ctx), args),
});

function guideAnchor(args: GuideAnchorFields & { guide: string }) {
  return {
    guide: args.guide,
    part: args.part,
    startBlock: args.startBlock,
    startOffset: args.startOffset,
    endBlock: args.endBlock,
    endOffset: args.endOffset,
    exact: args.exact,
    prefix: args.prefix,
    suffix: args.suffix,
  };
}

export const setGuideAnnotation = mutation({
  args: {
    highlightId: v.optional(v.id("guideHighlights")),
    ...guideAnchorArgs,
    body: v.optional(v.string()),
    highlightColor: v.optional(v.union(v.null(), markColorValidator)),
    underlineColor: v.optional(v.union(v.null(), markColorValidator)),
  },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const patch = { body: args.body, highlightColor: args.highlightColor, underlineColor: args.underlineColor };
    const problem = guideHighlightProblem(args) ?? guidePatchProblem(patch);
    if (problem) throw new Error(problem);
    let existing: Doc<"guideHighlights"> | null = null;
    let count = 0;
    if (args.highlightId) {
      existing = await ctx.db.get(args.highlightId);
      if (!existing || existing.clerkId !== clerkId || existing.guide !== args.guide) throw new Error("Highlight not found");
    } else {
      const rows = await ctx.db
        .query("guideHighlights")
        .withIndex("by_user_guide", (q) => q.eq("clerkId", clerkId).eq("guide", args.guide))
        .collect();
      existing = rows.find((row) => sameGuideAnchor(row, args)) ?? null;
      count = rows.length;
    }
    const next = applyGuidePatch(existing, patch);
    const now = Date.now();
    if (existing) {
      if (!next.keep) {
        await ctx.db.delete(existing._id);
        return { id: null };
      }
      if (!sameGuideAnnotation(existing, next)) {
        await ctx.db.patch(existing._id, { ...guideAnnotationFields(next), updatedAt: now });
      }
      return { id: existing._id };
    }
    if (!next.keep) return { id: null };
    if (count >= GUIDE_HIGHLIGHTS_PER_GUIDE) throw new Error("Too many highlights in this guide");
    const id = await ctx.db.insert("guideHighlights", {
      clerkId,
      ...guideAnchor(args),
      ...guideAnnotationFields(next),
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  },
});

export const updateGuideHighlight = mutation({
  args: { highlightId: v.id("guideHighlights"), highlightColor: markColorValidator },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const problem = markColorsProblem(args.highlightColor);
    if (problem) throw new Error(problem);
    const row = await ctx.db.get(args.highlightId);
    if (!row || row.clerkId !== clerkId) throw new Error("Highlight not found");
    await ctx.db.patch(args.highlightId, { highlightColor: args.highlightColor, updatedAt: Date.now() });
    return { id: args.highlightId };
  },
});

export const deleteGuideHighlight = mutation({
  args: { highlightId: v.id("guideHighlights") },
  handler: async (ctx, args) => {
    const clerkId = await requireClerkId(ctx);
    const row = await ctx.db.get(args.highlightId);
    if (!row || row.clerkId !== clerkId) throw new Error("Highlight not found");
    await ctx.db.delete(args.highlightId);
    return { ok: true };
  },
});
