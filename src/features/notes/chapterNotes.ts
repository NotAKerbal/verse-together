import type { InsightDraftSummary } from "../../lib/appData";
import { scriptureLinksForChapter } from "../../../convex/noteScriptureLinks";
import { hasReaderNote, sourceMatchesChapter } from "./chapterReadStatus";

type Chapter = { volume: string; book: string; chapter: number };

export type ChapterNote = { id: string; title: string; journalDate: string; updatedAt: string };

export function chapterNotes(
  drafts: readonly InsightDraftSummary[],
  citedIds: ReadonlySet<string>,
  chapter: Chapter,
  excludeId: string | null
): ChapterNote[] {
  const notes: ChapterNote[] = [];
  for (const draft of drafts) {
    if (draft.id === excludeId || draft.status === "archived" || !hasReaderNote(draft)) continue;
    const cited =
      citedIds.has(draft.id) ||
      (draft.markdown_body !== undefined && scriptureLinksForChapter(draft.markdown_body, chapter).length > 0);
    if (!cited && !sourceMatchesChapter(draft.source, chapter)) continue;
    notes.push({
      id: draft.id,
      title: draft.title.trim() || draft.excerpt?.trim() || "Untitled note",
      journalDate: draft.journal_date ?? draft.created_at.slice(0, 10),
      updatedAt: draft.updated_at,
    });
  }
  return notes.sort((a, b) =>
    a.journalDate === b.journalDate ? b.updatedAt.localeCompare(a.updatedAt) : b.journalDate.localeCompare(a.journalDate)
  );
}
