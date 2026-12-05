import { query } from "./_generated/server";
import { blocksToMarkdown, inferSourceFromBlocks, noteTitleLine } from "./noteJournal";
import { getViewerClerkId } from "./utils";
import { MAX_LINK_LENGTH, noteLinkIndex } from "../shared/noteLinks";

const RESPONSE_BYTES = 8_000_000;
const MAX_ROWS = 8_000;
const encoder = new TextEncoder();
const byteSize = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

type IndexRow = { has_text: boolean; title_text?: string; verses: unknown[]; links: string[]; tags: string[] };

export function limitIndexRows<Row extends IndexRow>(rows: Row[], budget: number): Row[] {
  let used = 0;
  return rows.map((full) => {
    const size = byteSize(full);
    if (used + size <= budget) {
      used += size;
      return full;
    }
    const bare: Row = { ...full, verses: [], links: [], tags: [] };
    delete bare.title_text;
    used += byteSize(bare);
    return bare;
  });
}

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
    for (const draft of drafts.slice(0, MAX_ROWS)) {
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
      rows.push(full);
    }
    return limitIndexRows(rows, RESPONSE_BYTES);
  },
});
