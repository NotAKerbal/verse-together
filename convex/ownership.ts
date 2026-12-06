import type { Id, TableNames } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type Ctx = QueryCtx | MutationCtx;

type OwnedTableQuery = (ctx: Ctx, ownerId: string, limit: number) => Promise<Array<Id<TableNames>>>;

export const SIMPLE_OWNED_TABLE_QUERIES = {
  readerPreferences: async (ctx, id, limit) =>
    (await ctx.db.query("readerPreferences").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  feedEpisodeWatches: async (ctx, id, limit) =>
    (await ctx.db.query("feedEpisodeWatches").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  scriptureComments: async (ctx, id, limit) =>
    (await ctx.db.query("scriptureComments").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  scriptureReactions: async (ctx, id, limit) =>
    (await ctx.db.query("scriptureReactions").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  noteFolders: async (ctx, id, limit) =>
    (await ctx.db.query("noteFolders").withIndex("by_clerk", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  noteFolderAssignments: async (ctx, id, limit) =>
    (await ctx.db.query("noteFolderAssignments").withIndex("by_clerk", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  verseAnnotations: async (ctx, id, limit) =>
    (await ctx.db.query("verseAnnotations").withIndex("by_user_chapter", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  guideHighlights: async (ctx, id, limit) =>
    (await ctx.db.query("guideHighlights").withIndex("by_user_guide", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  chapterReads: async (ctx, id, limit) =>
    (await ctx.db.query("chapterReads").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  readingLogs: async (ctx, id, limit) =>
    (await ctx.db.query("readingLogs").withIndex("by_clerk_day", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  journalEntryDeletions: async (ctx, id, limit) =>
    (await ctx.db.query("journalEntryDeletions").withIndex("by_clerk_key", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  lastReadingPositions: async (ctx, id, limit) =>
    (await ctx.db.query("lastReadingPositions").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  readingPlans: async (ctx, id, limit) =>
    (await ctx.db.query("readingPlans").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  chapterGuideRequests: async (ctx, id, limit) =>
    (await ctx.db.query("chapterGuideRequests").withIndex("by_clerk_created", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
  deviceStudyImports: async (ctx, id, limit) =>
    (await ctx.db.query("deviceStudyImports").withIndex("by_owner_device", (q) => q.eq("clerkId", id)).take(limit)).map((r) => r._id),
} satisfies Record<string, OwnedTableQuery>;

export type SimpleOwnedTable = keyof typeof SIMPLE_OWNED_TABLE_QUERIES;

const OWNED_TABLE_CHECKS: Array<{ table: string; check: (ctx: Ctx, ownerId: string) => Promise<boolean> }> = [
  ...Object.entries(SIMPLE_OWNED_TABLE_QUERIES).map(([table, queryIds]) => ({
    table,
    check: async (ctx: Ctx, id: string) => (await queryIds(ctx, id, 1)).length > 0,
  })),
  {
    table: "scriptureShares",
    check: async (ctx, id) =>
      (await ctx.db.query("scriptureShares").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).first()) !== null,
  },
  {
    table: "insightDrafts",
    check: async (ctx, id) =>
      (await ctx.db.query("insightDrafts").withIndex("by_clerk_id", (q) => q.eq("clerkId", id)).first()) !== null,
  },
  {
    table: "publishedInsights",
    check: async (ctx, id) =>
      (await ctx.db.query("publishedInsights").withIndex("by_clerk_published", (q) => q.eq("clerkId", id)).first()) !== null,
  },
  {
    table: "friendships (requester)",
    check: async (ctx, id) =>
      (await ctx.db.query("friendships").withIndex("by_requester", (q) => q.eq("requesterClerkId", id)).first()) !== null,
  },
  {
    table: "friendships (addressee)",
    check: async (ctx, id) =>
      (await ctx.db.query("friendships").withIndex("by_addressee", (q) => q.eq("addresseeClerkId", id)).first()) !== null,
  },
  {
    table: "chapterGuideContinuations",
    check: async (ctx, id) =>
      (await ctx.db.query("chapterGuideContinuations").withIndex("by_continued_by", (q) => q.eq("continuedByClerkId", id)).first()) !== null,
  },
  {
    table: "scriptureResources",
    check: async (ctx, id) =>
      (await ctx.db.query("scriptureResources").withIndex("by_created_by", (q) => q.eq("createdByClerkId", id)).first()) !== null,
  },
];

export async function listOwnedTables(ctx: Ctx, ownerId: string): Promise<string[]> {
  const owned: string[] = [];
  for (const { table, check } of OWNED_TABLE_CHECKS) {
    if (await check(ctx, ownerId)) owned.push(table);
  }
  return owned;
}
