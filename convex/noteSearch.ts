import { markdownPlainText, type NoteSource } from "./noteJournal";

export type SourceGroup = { key: string; label: string };

export const PERSONAL_GROUP: SourceGroup = { key: "personal", label: "Personal notes" };

export function sourceGroup(source: NoteSource | null | undefined): SourceGroup {
  if (!source) return PERSONAL_GROUP;
  if (source.kind === "guide") return { key: "guide", label: "Come, Follow Me" };
  if (source.kind === "scripture") {
    const label = source.label.replace(/\s+\d+(?::[\d\s,–—-]+)?$/, "").trim() || source.label;
    const key = source.volume && source.book ? `${source.volume}|${source.book}` : label.toLowerCase();
    return { key: `scripture:${key}`, label };
  }
  return { key: `page:${source.label.toLowerCase()}`, label: source.label };
}

export const SEARCH_QUERY_MAX = 200;
const SNIPPET_RADIUS = 70;
const MAX_TERMS = 32;
const MAX_INDEX_TOKENS = 12;

export function searchTerms(query: string): string[] {
  const terms = query
    .slice(0, SEARCH_QUERY_MAX)
    .toLowerCase()
    .split(/[^\p{L}\p{N}'’]+/u)
    .map((term) => term.replace(/^['’]+|['’]+$/g, ""))
    .filter(Boolean);
  return [...new Set(terms)].slice(0, MAX_TERMS);
}

export function indexSearchText(terms: readonly string[]): string {
  const tokens = new Set<string>();
  for (const term of terms) {
    for (const token of term.split(/[^\p{L}\p{N}]+/u)) if (token) tokens.add(token);
  }
  return [...tokens].slice(0, MAX_INDEX_TOKENS).join(" ");
}

export function matchesSearch(text: string, terms: readonly string[]): boolean {
  if (terms.length === 0) return false;
  const haystack = text.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function withoutTitleLine(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const title = lines.findIndex((line) => markdownPlainText(line) !== "");
  return title < 0 ? "" : lines.slice(title + 1).join("\n");
}

export function searchSnippet(markdown: string, terms: readonly string[]): string | null {
  const plain = markdownPlainText(withoutTitleLine(markdown));
  if (!plain) return null;
  const lower = plain.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const index = lower.indexOf(term);
    if (index >= 0 && (at < 0 || index < at)) at = index;
  }
  if (at < 0) return plain.length > SNIPPET_RADIUS * 2 ? `${plain.slice(0, SNIPPET_RADIUS * 2).trimEnd()}…` : plain;
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(plain.length, at + SNIPPET_RADIUS);
  const head = start > 0 ? `…${plain.slice(start, end).replace(/^\S*\s/, "")}` : plain.slice(start, end);
  return end < plain.length ? `${head.replace(/\s\S*$/, "")}…` : head;
}
