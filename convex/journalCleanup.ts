import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export async function recordJournalDeletionTombstone(
  ctx: MutationCtx,
  clerkId: string,
  key: string
): Promise<void> {
  const existing = await ctx.db
    .query("journalEntryDeletions")
    .withIndex("by_clerk_key", (q) => q.eq("clerkId", clerkId).eq("key", key))
    .first();
  if (!existing) {
    await ctx.db.insert("journalEntryDeletions", {
      clerkId,
      key,
      deletedAt: Date.now(),
    });
  }
}

export async function deleteDraftWithDependencies(
  ctx: MutationCtx,
  clerkId: string,
  draft: Doc<"insightDrafts">
): Promise<void> {
  const blocks = await ctx.db
    .query("insightDraftBlocks")
    .withIndex("by_draft", (q) => q.eq("draftId", draft._id))
    .collect();
  await Promise.all(blocks.map((block) => ctx.db.delete(block._id)));

  const folderAssignment = await ctx.db
    .query("noteFolderAssignments")
    .withIndex("by_clerk_draft", (q) => q.eq("clerkId", clerkId).eq("draftId", draft._id))
    .unique();
  if (folderAssignment) {
    await ctx.db.delete(folderAssignment._id);
  }

  const keys = new Set(
    [draft.entryRequestId, draft.readingHistoryKey].filter((key): key is string => Boolean(key))
  );
  for (const key of keys) {
    await recordJournalDeletionTombstone(ctx, clerkId, key);
  }

  await ctx.db.delete(draft._id);
}
