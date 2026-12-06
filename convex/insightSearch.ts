import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { blocksToMarkdown, inferSourceFromBlocks, isUnchangedAutoRead } from "./noteJournal";
import { indexSearchText, matchesSearch, searchSnippet, searchTerms, sourceGroup } from "./noteSearch";

const SEARCH_RESULTS_MAX = 50;
const READING_HISTORY_PREFIX = "reading:";
const SEARCH_INDEX_CANDIDATES = 200;
const SEARCH_LIMIT = {
  scan: { bytes: 8 * 1024 * 1024, documents: 12_000 },
  total: { bytes: 12 * 1024 * 1024, documents: 20_000 },
  ranges: 2_000,
};

function searchBudget() {
  const encoder = new TextEncoder();
  let bytes = 0;
  let documents = 0;
  let ranges = 0;
  return {
    range() {
      ranges += 1;
    },
    read(value: unknown) {
      documents += 1;
      bytes += encoder.encode(JSON.stringify(value)).length;
    },
    canRead(limit: { bytes: number; documents: number }) {
      return bytes < limit.bytes && documents < limit.documents && ranges < SEARCH_LIMIT.ranges;
    },
  };
}

export async function runJournalSearch(
  ctx: QueryCtx,
  clerkId: string,
  rawQuery: string,
  group?: string
): Promise<{ results: Array<{ kind: "note"; id: Id<"insightDrafts">; snippet: string | null }>; complete: boolean; limited: boolean }> {
  const terms = searchTerms(rawQuery);
  const results: Array<{ kind: "note"; id: Id<"insightDrafts">; snippet: string | null }> = [];
  if (terms.length === 0) return { results, complete: true, limited: false };

  const budget = searchBudget();
  const seen = new Set<string>();
  let complete = true;
  let limited = false;
  const full = () => results.length > SEARCH_RESULTS_MAX;

  const readBlocks = async (draftId: Id<"insightDrafts">, limit: { bytes: number; documents: number }) => {
    const blocks: Doc<"insightDraftBlocks">[] = [];
    budget.range();
    for await (const block of ctx.db.query("insightDraftBlocks").withIndex("by_draft_order", (q) => q.eq("draftId", draftId))) {
      if (!budget.canRead(limit)) return null;
      budget.read(block);
      blocks.push(block);
    }
    return blocks;
  };

  const consider = async (draft: Doc<"insightDrafts">, limit: { bytes: number; documents: number }) => {
    seen.add(draft._id);
    const hasMarkdown = typeof draft.markdownBody === "string";
    let blocks: Doc<"insightDraftBlocks">[] = [];
    if (!hasMarkdown || (group && !draft.source)) {
      if (!budget.canRead(limit)) return false;
      const read = await readBlocks(draft._id, limit);
      if (!read) return false;
      blocks = read;
    }
    const markdownBody = typeof draft.markdownBody === "string" ? draft.markdownBody : blocksToMarkdown(draft.title, blocks);
    if (!markdownBody.trim() && draft.readingHistoryKey?.startsWith(READING_HISTORY_PREFIX)) {
      const logId = ctx.db.normalizeId("readingLogs", draft.readingHistoryKey.slice(READING_HISTORY_PREFIX.length));
      if (logId && !budget.canRead(limit)) return false;
      if (logId) budget.range();
      const log = logId ? await ctx.db.get(logId) : null;
      if (log) budget.read(log);
      if (log && isUnchangedAutoRead(log.requestId, { journalDate: draft.journalDate, source: draft.source, markdownBody })) return true;
    }
    const source = draft.source ?? inferSourceFromBlocks(blocks) ?? null;
    if (group && sourceGroup(source).key !== group) return true;
    if (!matchesSearch([draft.title, markdownBody, source?.label ?? ""].join(" "), terms)) {
      return true;
    }
    results.push({ kind: "note", id: draft._id, snippet: searchSnippet(markdownBody, terms) });
    return true;
  };

  budget.range();
  for await (const draft of ctx.db.query("insightDrafts").withIndex("by_clerk_last_active", (q) => q.eq("clerkId", clerkId)).order("desc")) {
    if (full()) break;
    if (!budget.canRead(SEARCH_LIMIT.scan)) {
      complete = false;
      break;
    }
    budget.read(draft);
    if (!(await consider(draft, SEARCH_LIMIT.scan))) {
      complete = false;
      break;
    }
  }

  if (!complete && !group && !full()) {
    budget.range();
    let candidates = 0;
    const index = ctx.db
      .query("insightDrafts")
      .withSearchIndex("search_markdown", (q) => q.search("markdownBody", indexSearchText(terms)).eq("clerkId", clerkId));
    for await (const draft of index) {
      if (full() || candidates >= SEARCH_INDEX_CANDIDATES || !budget.canRead(SEARCH_LIMIT.total)) break;
      candidates += 1;
      budget.read(draft);
      if (seen.has(draft._id)) continue;
      if (!(await consider(draft, SEARCH_LIMIT.total))) break;
    }
  }

  if (full()) {
    limited = true;
    results.length = SEARCH_RESULTS_MAX;
  }
  return { results, complete, limited };
}
