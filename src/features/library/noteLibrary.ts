import { noteTitleLine } from "../../../convex/noteJournal";
import { normalizeTag, wikiTitleKey, type NoteVerseRef } from "../../../shared/noteLinks";
import { noteWikiLinks } from "../../../convex/noteMarkdown";

export type LibraryFolder = { id: string; name: string; parentId: string | null };

export type LibraryNote = {
  id: string;
  title: string;
  revision: number;
  titleText: string;
  titleKey: string;
  excerpt: string | null;
  updatedAt: string;
  journalDate: string;
  folderId: string | null;
  verses: NoteVerseRef[];
  links: string[];
  tags: string[];
};

export type FolderNode = { folder: LibraryFolder; children: FolderNode[]; notes: LibraryNote[]; count: number };

export type FolderTree = { roots: FolderNode[]; unfiled: LibraryNote[] };

export type CatalogShape = {
  volumes: { volume: string; title: string; books: { book: string; title: string }[] }[];
};

export type ScriptureBookCount = { volume: string; book: string; title: string; count: number };
export type ScriptureVolumeCount = { volume: string; title: string; count: number; books: ScriptureBookCount[] };
export type BookIndexRow = { note: LibraryNote; ref: NoteVerseRef };
export type BookIndexChapter = { chapter: number; rows: BookIndexRow[] };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
const byTitle = (a: LibraryNote, b: LibraryNote) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

export function buildFolderTree(folders: LibraryFolder[], notes: LibraryNote[]): FolderTree {
  const known = new Map(folders.map((folder) => [folder.id, folder]));
  const childrenOf = new Map<string | null, LibraryFolder[]>();
  for (const folder of folders) {
    const parent = folder.parentId && known.has(folder.parentId) ? folder.parentId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), folder]);
  }
  const notesIn = new Map<string, LibraryNote[]>();
  const unfiled: LibraryNote[] = [];
  for (const note of notes) {
    if (note.folderId && known.has(note.folderId)) notesIn.set(note.folderId, [...(notesIn.get(note.folderId) ?? []), note]);
    else unfiled.push(note);
  }
  const visited = new Set<string>();
  const build = (folder: LibraryFolder): FolderNode => {
    visited.add(folder.id);
    const children = (childrenOf.get(folder.id) ?? []).filter((child) => !visited.has(child.id)).sort(byName).map(build);
    const own = (notesIn.get(folder.id) ?? []).sort(byTitle);
    return { folder, children, notes: own, count: own.length + children.reduce((sum, child) => sum + child.count, 0) };
  };
  const roots = (childrenOf.get(null) ?? []).sort(byName).map(build);
  for (const folder of folders.filter((row) => !visited.has(row.id)).sort(byName)) {
    if (!visited.has(folder.id)) roots.push(build(folder));
  }
  return { roots, unfiled: unfiled.sort(byTitle) };
}

export function folderOptions(folders: LibraryFolder[]): { id: string; name: string; depth: number }[] {
  const options: { id: string; name: string; depth: number }[] = [];
  const walk = (nodes: FolderNode[], depth: number) => {
    for (const node of nodes) {
      options.push({ id: node.folder.id, name: node.folder.name, depth });
      walk(node.children, depth + 1);
    }
  };
  walk(buildFolderTree(folders, []).roots, 0);
  return options;
}

export function folderDescendants(folders: LibraryFolder[], id: string): Set<string> {
  const result = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && result.has(folder.parentId) && !result.has(folder.id)) {
        result.add(folder.id);
        grew = true;
      }
    }
  }
  return result;
}

export function tagCounts(notes: LibraryNote[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const note of notes) for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return Array.from(counts, ([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function notesWithTag(notes: LibraryNote[], tag: string): LibraryNote[] {
  const key = normalizeTag(tag);
  return notes.filter((note) => note.tags.includes(key)).sort(byRecent);
}

export function byRecent(a: LibraryNote, b: LibraryNote): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

export function scriptureCounts(notes: LibraryNote[], catalog: CatalogShape): ScriptureVolumeCount[] {
  const perBook = new Map<string, Set<string>>();
  for (const note of notes) {
    for (const ref of note.verses) {
      const key = `${ref.volume}|${ref.book}`;
      perBook.set(key, (perBook.get(key) ?? new Set()).add(note.id));
    }
  }
  const volumes: ScriptureVolumeCount[] = [];
  for (const volume of catalog.volumes) {
    const books = volume.books.flatMap((book) => {
      const count = perBook.get(`${volume.volume}|${book.book}`)?.size ?? 0;
      return count ? [{ volume: volume.volume, book: book.book, title: book.title, count }] : [];
    });
    if (!books.length) continue;
    const ids = new Set(books.flatMap((book) => Array.from(perBook.get(`${volume.volume}|${book.book}`) ?? [])));
    volumes.push({ volume: volume.volume, title: volume.title, count: ids.size, books });
  }
  return volumes;
}

export function bookIndex(notes: LibraryNote[], volume: string, book: string): BookIndexChapter[] {
  const chapters = new Map<number, BookIndexRow[]>();
  for (const note of notes) {
    for (const ref of note.verses) {
      if (ref.volume !== volume || ref.book !== book) continue;
      chapters.set(ref.chapter, [...(chapters.get(ref.chapter) ?? []), { note, ref }]);
    }
  }
  return Array.from(chapters, ([chapter, rows]) => ({
    chapter,
    rows: rows.sort(
      (a, b) =>
        (a.ref.verseStart ?? 0) - (b.ref.verseStart ?? 0) ||
        (a.ref.verseEnd ?? 0) - (b.ref.verseEnd ?? 0) ||
        byTitle(a.note, b.note)
    ),
  })).sort((a, b) => a.chapter - b.chapter);
}

export function verseLabel(ref: NoteVerseRef): string {
  if (ref.verseStart === null) return String(ref.chapter);
  if (ref.verseEnd === null || ref.verseEnd === ref.verseStart) return `${ref.chapter}:${ref.verseStart}`;
  return `${ref.chapter}:${ref.verseStart}–${ref.verseEnd}`;
}

export function wikiResolver(notes: LibraryNote[]): (title: string) => LibraryNote | null {
  const byFull = new Map<string, LibraryNote>();
  const byShown = new Map<string, LibraryNote>();
  for (const note of [...notes].sort(byRecent).reverse()) {
    if (note.titleKey) byFull.set(note.titleKey, note);
    const shown = wikiTitleKey(note.title);
    if (shown) byShown.set(shown, note);
  }
  return (title) => {
    const key = wikiTitleKey(title);
    if (!key) return null;
    const created = wikiTitleKey(noteTitleLine(`# ${title}`) ?? title);
    return byFull.get(key) ?? byShown.get(key) ?? byFull.get(created) ?? null;
  };
}

export function resolveWikiLink(notes: LibraryNote[], title: string): LibraryNote | null {
  return wikiResolver(notes)(title);
}

export function backlinks(notes: LibraryNote[], target: LibraryNote): LibraryNote[] {
  const resolve = wikiResolver(notes);
  return notes
    .filter((note) => note.id !== target.id && note.links.some((link) => resolve(link)?.id === target.id))
    .sort(byRecent);
}

export function outgoingLinks(notes: LibraryNote[], source: LibraryNote): { title: string; note: LibraryNote | null }[] {
  const resolve = wikiResolver(notes);
  return source.links.map((title) => ({ title, note: resolve(title) }));
}

export function searchNotes(
  notes: LibraryNote[],
  query: string,
  limit = 50,
  bodyMatches: ReadonlySet<string> = new Set()
): LibraryNote[] {
  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...notes].sort(byRecent).slice(0, limit);
  const scored: { note: LibraryNote; score: number }[] = [];
  for (const note of notes) {
    const title = note.title.toLocaleLowerCase();
    const body = `${note.excerpt ?? ""} ${note.tags.map((tag) => `#${tag}`).join(" ")}`.toLocaleLowerCase();
    let score = 0;
    for (const term of terms) {
      if (title.startsWith(term)) score += 4;
      else if (title.includes(term)) score += 3;
      else if (body.includes(term)) score += 1;
      else {
        score = 0;
        break;
      }
    }
    if (score === 0 && bodyMatches.has(note.id)) score = 0.5;
    if (score > 0) scored.push({ note, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || byRecent(a.note, b.note))
    .slice(0, limit)
    .map((row) => row.note);
}

export function switcherMatches(
  notes: LibraryNote[],
  query: string,
  exact: LibraryNote | null,
  limit: number,
  bodyMatches: ReadonlySet<string> = new Set()
): LibraryNote[] {
  const found = searchNotes(notes, query, limit, bodyMatches);
  return exact ? [exact, ...found.filter((note) => note.id !== exact.id)].slice(0, limit) : found;
}

export type WikiCompletion = { label: string; target: string; detail?: string };

const DETAIL_LEAD = 12;
const DETAIL_LENGTH = 48;

function commonPrefixLength(a: string, b: string): number {
  let index = 0;
  while (index < a.length && index < b.length && a[index] === b[index]) index += 1;
  return index;
}

function parsesAs(target: string): boolean {
  const parsed = noteWikiLinks(`[[${target}]]`);
  return parsed.length === 1 && parsed[0] === target;
}

export function wikiCompletions(notes: LibraryNote[]): WikiCompletion[] {
  const resolve = wikiResolver(notes);
  const entries = notes.flatMap((note) => {
    const target = [note.titleText.trim(), note.title.trim()].find(
      (candidate) => candidate && parsesAs(candidate) && resolve(candidate)?.id === note.id
    );
    return target ? [{ label: note.title, target }] : [];
  });
  const groups = new Map<string, WikiCompletion[]>();
  for (const entry of entries) groups.set(entry.label, [...(groups.get(entry.label) ?? []), entry]);
  return entries.map((entry) => {
    const group = groups.get(entry.label) ?? [];
    if (group.length < 2) return entry;
    const differs = Math.max(
      ...group.filter((other) => other !== entry).map((other) => commonPrefixLength(entry.target, other.target))
    );
    const start = Math.max(0, differs - DETAIL_LEAD);
    const piece = entry.target.slice(start, start + DETAIL_LENGTH).trim();
    const detail = `${start > 0 ? "…" : ""}${piece}${start + DETAIL_LENGTH < entry.target.length ? "…" : ""}`;
    return { ...entry, detail };
  });
}

export type TitledCreation = { id: string | null; at: number };
export type TitledCreationStep = { kind: "create" } | { kind: "wait" } | { kind: "open"; id: string };

const RECENT_CREATION_MS = 30_000;
const LISTING_GRACE_MS = 3_000;

export function titledCreationStep(entry: TitledCreation | undefined, notes: LibraryNote[], now: number): TitledCreationStep {
  if (!entry) return { kind: "create" };
  if (entry.id === null) return { kind: "wait" };
  const listed = notes.find((note) => note.id === entry.id);
  const age = now - entry.at;
  if (listed && listed.revision === 0 && age < RECENT_CREATION_MS) return { kind: "open", id: entry.id };
  if (!listed && age < LISTING_GRACE_MS) return { kind: "wait" };
  return { kind: "create" };
}
