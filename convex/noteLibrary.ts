import { paginationOptsValidator } from "convex/server";
import { query } from "./_generated/server";
import { blocksToMarkdown, inferSourceFromBlocks, noteTitleLine } from "./noteJournal";
import { getViewerClerkId } from "./utils";
import { MAX_LINK_LENGTH } from "../shared/noteLinks";
import { noteLinkIndex } from "./noteMarkdown";

const RESPONSE_BYTES = 8_000_000;
const PAGE_PARSE_CHARACTERS = 1_000_000;
const PAGE_PARAGRAPH_PARSE_COST = 1_000_000;
export const MAX_PAGE = 25;
const encoder = new TextEncoder();
const byteSize = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

type IndexRow = { has_text: boolean; title_text?: string; verses: unknown[]; links: string[]; tags: string[] };

export function limitIndexRows<Row extends IndexRow>(rows: Row[], budget: number): Row[] {
  const bare = rows.map((full): Row => ({ ...full, verses: [], links: [], tags: [] }));
  let used = bare.reduce((sum, row) => sum + byteSize(row), 0);
  return rows.map((full, index) => {
    const extra = byteSize(full) - byteSize(bare[index]);
    if (used + extra > budget) return bare[index];
    used += extra;
    return full;
  });
}

export const listMyNoteIndex = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const clerkId = await getViewerClerkId(ctx);
    if (!clerkId) return { page: [], isDone: true, continueCursor: "" };
    const numItems = Math.max(1, Math.min(args.paginationOpts.numItems, MAX_PAGE));
    const result = await ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
      .paginate({ ...args.paginationOpts, numItems });
    const rows = [];
    const budget = { notes: PAGE_PARSE_CHARACTERS, paragraphs: PAGE_PARAGRAPH_PARSE_COST };
    for (const draft of result.page) {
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
      rows.push({
        id: draft._id,
        has_text: markdown.trim() !== "",
        ...(line && line.length <= MAX_LINK_LENGTH ? { title_text: line } : {}),
        ...noteLinkIndex(markdown, source, draft.tags ?? [], budget),
      });
    }
    return { ...result, page: limitIndexRows(rows, RESPONSE_BYTES) };
  },
});
