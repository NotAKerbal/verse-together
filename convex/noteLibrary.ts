import { query } from "./_generated/server";
import { blocksToMarkdown, inferSourceFromBlocks, noteTitleLine } from "./noteJournal";
import { getViewerClerkId } from "./utils";
import { MAX_LINK_LENGTH, noteLinkIndex } from "../shared/noteLinks";

const RESPONSE_BUDGET = 8_000_000;

export const listMyNoteIndex = query({
  args: {},
  handler: async (ctx) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return [];
    const drafts = await ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
      .collect();
    const rows = [];
    let used = 0;
    for (const draft of drafts) {
      let markdown = draft.markdownBody;
      let source = draft.source ?? null;
      if (typeof markdown !== "string" || !source) {
        const blocks = await ctx.db
          .query("insightDraftBlocks")
          .withIndex("by_draft_order", (q) => q.eq("draftId", draft._id))
          .collect();
        if (typeof markdown !== "string") markdown = blocksToMarkdown(draft.title, blocks);
        source = source ?? inferSourceFromBlocks(blocks);
      }
      const line = noteTitleLine(markdown);
      const full = {
        id: draft._id,
        has_text: markdown.trim() !== "",
        ...(line && line.length <= MAX_LINK_LENGTH ? { title_text: line } : {}),
        ...noteLinkIndex(markdown, source, draft.tags ?? []),
      };
      const size = JSON.stringify(full).length;
      const row = used + size <= RESPONSE_BUDGET ? full : { id: draft._id, has_text: full.has_text, verses: [], links: [], tags: [] };
      used += row === full ? size : JSON.stringify(row).length;
      rows.push(row);
    }
    return rows;
  },
});
