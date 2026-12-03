import type { QueryCtx } from "./_generated/server";

export async function areFriends(ctx: QueryCtx, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const outgoing = await ctx.db
    .query("friendships")
    .withIndex("by_requester", (q) => q.eq("requesterClerkId", a))
    .collect();
  if (outgoing.some((row) => row.addresseeClerkId === b && row.status === "accepted")) return true;
  const incoming = await ctx.db
    .query("friendships")
    .withIndex("by_addressee", (q) => q.eq("addresseeClerkId", a))
    .collect();
  return incoming.some((row) => row.requesterClerkId === b && row.status === "accepted");
}

export async function canViewInsight(
  ctx: QueryCtx,
  insight: { clerkId: string; visibility?: string },
  viewerClerkId: string | null,
  allowLink: boolean
): Promise<boolean> {
  if (viewerClerkId && viewerClerkId === insight.clerkId) return true;
  if (insight.visibility === "public") return true;
  if (insight.visibility === "link") return allowLink;
  if (insight.visibility === "friends") {
    if (!viewerClerkId) return false;
    return await areFriends(ctx, viewerClerkId, insight.clerkId);
  }
  return false;
}
