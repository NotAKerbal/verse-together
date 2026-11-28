import { matchesSearch, searchSnippet } from "../../../convex/noteSearch";
import type { JournalAnnotationEntry, JournalNoteEntry, NoteSource } from "./journal";

export type SearchableEntry = JournalNoteEntry | JournalAnnotationEntry;
export type JournalSearchHit = { entry: SearchableEntry; snippet: string | null };
export type SourceGroup = { key: string; label: string };

export const PERSONAL_GROUP: SourceGroup = { key: "personal", label: "Personal notes" };

export function sourceGroup(source: NoteSource | null): SourceGroup {
  if (!source) return PERSONAL_GROUP;
  if (source.kind === "guide") return { key: "guide", label: "Come, Follow Me" };
  if (source.kind === "scripture") {
    const label = source.label.replace(/\s+\d+(?::[\d\s,–—-]+)?$/, "").trim() || source.label;
    const key = source.volume && source.book ? `${source.volume}|${source.book}` : label.toLowerCase();
    return { key: `scripture:${key}`, label };
  }
  return { key: `page:${source.label.toLowerCase()}`, label: source.label };
}

export function sourceGroups(entries: readonly SearchableEntry[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const entry of entries) {
    const group = sourceGroup(entry.source);
    if (!groups.has(group.key)) groups.set(group.key, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.key === PERSONAL_GROUP.key ? 1 : b.key === PERSONAL_GROUP.key ? -1 : a.label.localeCompare(b.label)
  );
}

export function isSearchable(entry: { kind: string }): entry is SearchableEntry {
  return entry.kind === "note" || entry.kind === "verse_annotation";
}

export function searchJournal(
  entries: readonly SearchableEntry[],
  {
    terms,
    group = null,
    bodies,
    serverHits = null,
  }: {
    terms: readonly string[];
    group?: string | null;
    bodies?: ReadonlyMap<string, string>;
    serverHits?: ReadonlyMap<string, string | null> | null;
  }
): JournalSearchHit[] {
  const hits: JournalSearchHit[] = [];
  for (const entry of entries) {
    if (group && sourceGroup(entry.source).key !== group) continue;
    const body = entry.kind === "verse_annotation" ? entry.body : bodies?.get(entry.id);
    if (terms.length === 0) {
      hits.push({ entry, snippet: entry.kind === "verse_annotation" ? entry.body : entry.excerpt });
      continue;
    }
    const key = `${entry.kind}:${entry.id}`;
    const fromServer = serverHits?.has(key) ?? false;
    const text = [entry.title ?? "", entry.kind === "note" ? entry.excerpt ?? "" : "", body ?? "", entry.source?.label ?? ""].join(" ");
    if (!fromServer && !matchesSearch(text, terms)) continue;
    const snippet = fromServer ? serverHits?.get(key) ?? null : body ? searchSnippet(body, terms) : entry.kind === "note" ? entry.excerpt : null;
    hits.push({ entry, snippet });
  }
  return hits.sort((a, b) =>
    a.entry.journal_date === b.entry.journal_date
      ? b.entry.updated_at.localeCompare(a.entry.updated_at)
      : b.entry.journal_date.localeCompare(a.entry.journal_date)
  );
}
