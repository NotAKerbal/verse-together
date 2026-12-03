import { v } from "convex/values";
import type { Id, TableNames } from "./_generated/dataModel";
import { internalMutation, query, type MutationCtx } from "./_generated/server";
import { SIMPLE_OWNED_TABLE_QUERIES, type SimpleOwnedTable } from "./ownership";
import { getAuthenticatedAuthUserId } from "./utils";

export const DELETED_ACCOUNT_OWNER = "deleted-account";

export const SWEEP_BATCH = 200;

type Budget = { left: number };
type Step = (ctx: MutationCtx, owner: string, budget: Budget) => Promise<void>;

async function remove(ctx: MutationCtx, budget: Budget, ids: Array<Id<TableNames>>) {
  for (const id of ids) {
    if (budget.left <= 0) return;
    await ctx.db.delete(id);
    budget.left -= 1;
  }
}

function simpleDeletionStep(table: SimpleOwnedTable): Step {
  const queryIds = SIMPLE_OWNED_TABLE_QUERIES[table];
  return async (ctx, owner, budget) => {
    await remove(ctx, budget, await queryIds(ctx, owner, budget.left));
  };
}

export const DELETION_STEPS: Record<string, Step> = {
  friendships: async (ctx, owner, budget) => {
    await remove(
      ctx,
      budget,
      (await ctx.db.query("friendships").withIndex("by_requester", (q) => q.eq("requesterClerkId", owner)).take(budget.left)).map((row) => row._id)
    );
    await remove(
      ctx,
      budget,
      (await ctx.db.query("friendships").withIndex("by_addressee", (q) => q.eq("addresseeClerkId", owner)).take(budget.left)).map((row) => row._id)
    );
  },
  scriptureReactions: simpleDeletionStep("scriptureReactions"),
  scriptureComments: simpleDeletionStep("scriptureComments"),
  scriptureShares: async (ctx, owner, budget) => {
    while (budget.left > 0) {
      const share = await ctx.db.query("scriptureShares").withIndex("by_clerk_id", (q) => q.eq("clerkId", owner)).first();
      if (!share) return;
      await remove(
        ctx,
        budget,
        (await ctx.db.query("scriptureReactions").withIndex("by_share", (q) => q.eq("shareId", share._id)).take(budget.left)).map((row) => row._id)
      );
      await remove(
        ctx,
        budget,
        (await ctx.db.query("scriptureComments").withIndex("by_share", (q) => q.eq("shareId", share._id)).take(budget.left)).map((row) => row._id)
      );
      if (budget.left <= 0) return;
      await remove(ctx, budget, [share._id]);
    }
  },
  publishedInsights: async (ctx, owner, budget) => {
    while (budget.left > 0) {
      const insight = await ctx.db.query("publishedInsights").withIndex("by_clerk_published", (q) => q.eq("clerkId", owner)).first();
      if (!insight) return;
      await remove(
        ctx,
        budget,
        (await ctx.db.query("publishedInsightBlocks").withIndex("by_insight", (q) => q.eq("insightId", insight._id)).take(budget.left)).map((row) => row._id)
      );
      if (budget.left <= 0) return;
      await remove(ctx, budget, [insight._id]);
    }
  },
  noteFolderAssignments: simpleDeletionStep("noteFolderAssignments"),
  noteFolders: simpleDeletionStep("noteFolders"),
  insightDrafts: async (ctx, owner, budget) => {
    while (budget.left > 0) {
      const draft = await ctx.db.query("insightDrafts").withIndex("by_clerk_id", (q) => q.eq("clerkId", owner)).first();
      if (!draft) return;
      await remove(
        ctx,
        budget,
        (await ctx.db.query("insightDraftBlocks").withIndex("by_draft", (q) => q.eq("draftId", draft._id)).take(budget.left)).map((row) => row._id)
      );
      if (budget.left <= 0) return;
      await remove(ctx, budget, [draft._id]);
    }
  },
  journalEntryDeletions: simpleDeletionStep("journalEntryDeletions"),
  verseAnnotations: simpleDeletionStep("verseAnnotations"),
  guideHighlights: simpleDeletionStep("guideHighlights"),
  chapterReads: simpleDeletionStep("chapterReads"),
  readingLogs: simpleDeletionStep("readingLogs"),
  lastReadingPositions: simpleDeletionStep("lastReadingPositions"),
  readingPlans: simpleDeletionStep("readingPlans"),
  readerPreferences: simpleDeletionStep("readerPreferences"),
  feedEpisodeWatches: simpleDeletionStep("feedEpisodeWatches"),
  chapterGuideRequests: simpleDeletionStep("chapterGuideRequests"),
  deviceStudyImports: simpleDeletionStep("deviceStudyImports"),
  feedback: async (ctx, owner, budget) => {
    await remove(
      ctx,
      budget,
      (await ctx.db.query("feedback").withIndex("by_clerk_id", (q) => q.eq("clerkId", owner)).take(budget.left)).map((row) => row._id)
    );
  },
  scriptureResources: async (ctx, owner, budget) => {
    const rows = await ctx.db.query("scriptureResources").withIndex("by_created_by", (q) => q.eq("createdByClerkId", owner)).take(budget.left);
    for (const row of rows) {
      await ctx.db.patch(row._id, { createdByClerkId: DELETED_ACCOUNT_OWNER, updatedAt: Date.now() });
      budget.left -= 1;
    }
  },
  chapterGuideContinuations: async (ctx, owner, budget) => {
    const rows = await ctx.db.query("chapterGuideContinuations").withIndex("by_continued_by", (q) => q.eq("continuedByClerkId", owner)).take(budget.left);
    for (const row of rows) {
      await ctx.db.patch(row._id, { continuedByClerkId: DELETED_ACCOUNT_OWNER });
      budget.left -= 1;
    }
  },
  users: async (ctx, owner, budget) => {
    await remove(
      ctx,
      budget,
      (await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", owner)).take(budget.left)).map((row) => row._id)
    );
  },
};

export const begin = internalMutation({
  args: { authUserId: v.string() },
  handler: async (ctx, { authUserId }): Promise<string | null> => {
    const started = await ctx.db.query("accountDeletions").withIndex("by_auth_user_id", (q) => q.eq("authUserId", authUserId)).first();
    const rows = await ctx.db.query("users").withIndex("by_auth_user_id", (q) => q.eq("authUserId", authUserId)).collect();
    if (rows.length > 1) throw new Error("Account link conflict; contact support.");
    if (started && rows.length === 1 && rows[0].clerkId !== started.clerkId) throw new Error("Account link conflict; contact support.");
    const clerkId = started?.clerkId ?? rows[0]?.clerkId ?? null;
    if (clerkId === null) return null;
    if (!started) await ctx.db.insert("accountDeletions", { authUserId, clerkId, startedAt: Date.now() });
    for (const row of rows) await ctx.db.delete(row._id);
    return clerkId;
  },
});

export const sweep = internalMutation({
  args: { clerkId: v.string() },
  handler: async (ctx, { clerkId }) => {
    if (!clerkId || clerkId === DELETED_ACCOUNT_OWNER) throw new Error("Invalid owner");
    const budget: Budget = { left: SWEEP_BATCH };
    for (const step of Object.values(DELETION_STEPS)) {
      await step(ctx, clerkId, budget);
      if (budget.left <= 0) return { done: false };
    }
    return { done: true };
  },
});

export const finish = internalMutation({
  args: { authUserId: v.string() },
  handler: async (ctx, { authUserId }) => {
    const rows = await ctx.db.query("accountDeletions").withIndex("by_auth_user_id", (q) => q.eq("authUserId", authUserId)).collect();
    for (const row of rows) await ctx.db.delete(row._id);
  },
});

export const pending = query({
  args: {},
  handler: async (ctx): Promise<{ appUserId: string; startedAt: number } | null> => {
    const authUserId = await getAuthenticatedAuthUserId(ctx);
    if (!authUserId) return null;
    const started = await ctx.db.query("accountDeletions").withIndex("by_auth_user_id", (q) => q.eq("authUserId", authUserId)).first();
    return started ? { appUserId: started.clerkId, startedAt: started.startedAt } : null;
  },
});

export async function isAccountDeletionStarted(ctx: MutationCtx, authUserId: string): Promise<boolean> {
  return !!(await ctx.db.query("accountDeletions").withIndex("by_auth_user_id", (q) => q.eq("authUserId", authUserId)).first());
}
