import { query } from "./_generated/server";
import { blocksToMarkdown, inferSourceFromBlocks, noteTitleLine } from "./noteJournal";
import { getViewerClerkId } from "./utils";
import { noteLinkIndex, wikiTitleKey } from "../shared/noteLinks";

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
      rows.push({
        id: draft._id,
        has_text: markdown.trim() !== "",
        title_text: noteTitleLine(markdown) ?? draft.title,
        title_key: wikiTitleKey(noteTitleLine(markdown) ?? draft.title),
        ...noteLinkIndex(markdown, source, draft.tags ?? []),
      });
    }
    return rows;
  },
});
