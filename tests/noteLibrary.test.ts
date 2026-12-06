import { describe, expect, test } from "vitest";
import {
  backlinks,
  bookIndex,
  buildFolderTree,
  folderDescendants,
  folderOptions,
  notesWithTag,
  outgoingLinks,
  resolveWikiLink,
  scriptureCounts,
  searchNotes,
  switcherMatches,
  titledCreationStep,
  tagCounts,
  verseLabel,
  wikiCompletions,
  type LibraryFolder,
  type LibraryNote,
} from "../src/features/library/noteLibrary";
import { wikiTitleKey, type NoteVerseRef } from "../shared/noteLinks";
import { noteWikiLinks } from "../convex/noteMarkdown";

function ref(volume: string, book: string, chapter: number, verseStart: number | null, verseEnd = verseStart): NoteVerseRef {
  return { volume, book, chapter, verseStart, verseEnd, label: "", href: `/browse/${volume}/${book}/${chapter}` };
}

function note(id: string, title: string, extra: Partial<LibraryNote> = {}): LibraryNote {
  return {
    id,
    title,
    revision: 1,
    titleText: title,
    titleKey: wikiTitleKey(title),
    excerpt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    journalDate: "2026-12-01",
    folderId: null,
    verses: [],
    links: [],
    tags: [],
    ...extra,
  };
}

const folders: LibraryFolder[] = [
  { id: "lessons", name: "Lesson prep", parentId: null },
  { id: "sunday", name: "Sunday School", parentId: "lessons" },
  { id: "topics", name: "topics", parentId: null },
  { id: "orphan", name: "Archive", parentId: "missing" },
];

describe("folder tree", () => {
  test("nests folders by name, files notes, counts the subtree and keeps unfiled notes apart", () => {
    const notes = [
      note("a", "Light of Christ", { folderId: "topics" }),
      note("b", "Dec 7 lesson", { folderId: "sunday" }),
      note("c", "Atonement", { folderId: "topics" }),
      note("d", "Loose thought"),
      note("e", "Gone folder", { folderId: "deleted" }),
    ];
    const tree = buildFolderTree(folders, notes);
    expect(tree.roots.map((node) => [node.folder.name, node.count])).toEqual([
      ["Archive", 0],
      ["Lesson prep", 1],
      ["topics", 2],
    ]);
    expect(tree.roots[1].children.map((node) => node.folder.name)).toEqual(["Sunday School"]);
    expect(tree.roots[2].notes.map((row) => row.title)).toEqual(["Atonement", "Light of Christ"]);
    expect(tree.unfiled.map((row) => row.id)).toEqual(["e", "d"]);
  });

  test("survives a parent cycle without losing folders", () => {
    const cyclic: LibraryFolder[] = [
      { id: "x", name: "X", parentId: "y" },
      { id: "y", name: "Y", parentId: "x" },
    ];
    const tree = buildFolderTree(cyclic, []);
    const names: string[] = [];
    const walk = (nodes: typeof tree.roots) => nodes.forEach((node) => (names.push(node.folder.name), walk(node.children)));
    walk(tree.roots);
    expect(names.sort()).toEqual(["X", "Y"]);
  });

  test("lists folders depth-first for pickers and finds a folder's descendants", () => {
    expect(folderOptions(folders).map((option) => [option.name, option.depth])).toEqual([
      ["Archive", 0],
      ["Lesson prep", 0],
      ["Sunday School", 1],
      ["topics", 0],
    ]);
    expect(Array.from(folderDescendants(folders, "lessons")).sort()).toEqual(["lessons", "sunday"]);
  });
});

describe("tags", () => {
  test("counts tags and lists tagged notes newest first", () => {
    const notes = [
      note("a", "One", { tags: ["faith"], updatedAt: "2026-12-01T00:00:00.000Z" }),
      note("b", "Two", { tags: ["faith", "hope"], updatedAt: "2026-12-03T00:00:00.000Z" }),
    ];
    expect(tagCounts(notes)).toEqual([
      { tag: "faith", count: 2 },
      { tag: "hope", count: 1 },
    ]);
    expect(notesWithTag(notes, "#Faith").map((row) => row.id)).toEqual(["b", "a"]);
  });
});

describe("scripture index", () => {
  const catalog = {
    volumes: [
      { volume: "bookofmormon", title: "Book of Mormon", books: [{ book: "moroni", title: "Moroni" }] },
      { volume: "newtestament", title: "New Testament", books: [{ book: "matthew", title: "Matthew" }, { book: "john", title: "John" }] },
    ],
  };
  const notes = [
    note("a", "Light", { verses: [ref("newtestament", "john", 1, 4, 5), ref("bookofmormon", "moroni", 7, 16)] }),
    note("b", "Covenants", { verses: [ref("newtestament", "john", 3, 5), ref("newtestament", "john", 1, null)] }),
    note("c", "Unknown book", { verses: [ref("newtestament", "nowhere", 1, 1)] }),
  ];

  test("counts notes per book in catalog order, skipping empty books", () => {
    expect(scriptureCounts(notes, catalog)).toEqual([
      { volume: "bookofmormon", title: "Book of Mormon", count: 1, books: [{ volume: "bookofmormon", book: "moroni", title: "Moroni", count: 1 }] },
      { volume: "newtestament", title: "New Testament", count: 2, books: [{ volume: "newtestament", book: "john", title: "John", count: 2 }] },
    ]);
  });

  test("files a book's notes under chapters in verse order", () => {
    const index = bookIndex(notes, "newtestament", "john");
    expect(index.map(({ chapter, rows }) => [chapter, rows.map((row) => `${row.note.id}:${verseLabel(row.ref)}`)])).toEqual([
      [1, ["b:1", "a:1:4–5"]],
      [3, ["b:3:5"]],
    ]);
  });
});

describe("links between notes", () => {
  const notes = [
    note("a", "Light of Christ", { links: ["Covenants", "Missing note"] }),
    note("b", "Covenants", { links: ["light of christ"], updatedAt: "2026-12-02T00:00:00.000Z" }),
    note("c", "Lesson", { links: ["Light of Christ"], updatedAt: "2026-12-03T00:00:00.000Z" }),
  ];

  test("a long title matches however its spaces were typed, and by its shortened title too", () => {
    const heading = "word  ".repeat(40).trim();
    const saved = note("long", `${heading.slice(0, 120).trimEnd()}…`, { titleKey: wikiTitleKey(heading) });
    const notes = [saved, note("other", "Other")];
    expect(resolveWikiLink(notes, heading)?.id).toBe("long");
    expect(resolveWikiLink(notes, heading.replace(/\s+/g, " "))?.id).toBe("long");
    expect(resolveWikiLink(notes, saved.title)?.id).toBe("long");
  });

  test("a missing long title doesn't open another note that starts the same way", () => {
    const start = "word ".repeat(30);
    const saved = note("one", `${`${start}one`.slice(0, 120).trimEnd()}…`, { titleKey: wikiTitleKey(`${start}one`) });
    expect(resolveWikiLink([saved], `${start}two`)).toBeNull();
    expect(resolveWikiLink([saved], saved.title)?.id).toBe("one");
  });

  test("a link opens the note it created even when its heading reads differently", () => {
    const created = note("created", "Faith", { titleText: "Faith" });
    expect(resolveWikiLink([created], "1. Faith")?.id).toBe("created");
    expect(resolveWikiLink([created, note("numbered", "1. Faith", { titleText: "1. Faith" })], "1. Faith")?.id).toBe("numbered");
  });

  test("a backlink belongs only to the note its link opens", () => {
    const older = note("old", "Hope", { updatedAt: "2026-11-01T00:00:00.000Z" });
    const newer = note("new", "Hope", { updatedAt: "2026-12-05T00:00:00.000Z" });
    const source = note("src", "Faith", { links: ["hope"] });
    const all = [older, newer, source];
    expect(backlinks(all, newer).map((row) => row.id)).toEqual(["src"]);
    expect(backlinks(all, older)).toEqual([]);
  });

  test("matches notes by their text when a body search found them", () => {
    const notes2 = [note("a", "Alpha"), note("b", "Beta")];
    expect(searchNotes(notes2, "deep word", 50, new Set(["b"])).map((row) => row.id)).toEqual(["b"]);
  });

  test("resolves a title without case and lists what links to a note", () => {
    expect(resolveWikiLink(notes, "covenants")?.id).toBe("b");
    expect(resolveWikiLink(notes, " ")).toBeNull();
    expect(backlinks(notes, notes[0]).map((row) => row.id)).toEqual(["c", "b"]);
    expect(outgoingLinks(notes, notes[0]).map(({ title, note: target }) => [title, target?.id ?? null])).toEqual([
      ["Covenants", "b"],
      ["Missing note", null],
    ]);
  });
});

describe("search", () => {
  test("ranks title matches first, breaks ties by recency and requires every word", () => {
    const notes = [
      note("a", "Faith in Christ", { excerpt: "About hope" }),
      note("b", "Hope", { excerpt: "Faith and hope together", updatedAt: "2026-12-02T00:00:00.000Z" }),
      note("c", "Charity", { tags: ["faith"] }),
    ];
    expect(searchNotes(notes, "faith").map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(searchNotes(notes, "hope faith").map((row) => row.id)).toEqual(["b", "a"]);
    expect(searchNotes(notes, "zzz")).toEqual([]);
  });
});

describe("quick switcher", () => {
  test("lists the note a title names first, even when other notes rank higher", () => {
    const title = "light ".repeat(30).trim();
    const exact = note("exact", `${title.slice(0, 120).trimEnd()}…`, { titleKey: wikiTitleKey(title), updatedAt: "2026-01-01T00:00:00.000Z" });
    const others = Array.from({ length: 25 }, (_, index) => note(`n${index}`, `light ${index}`));
    const all = [...others, exact];
    expect(searchNotes(all, title, 20).some((row) => row.id === "exact")).toBe(false);
    const listed = switcherMatches(all, title, resolveWikiLink(all, title), 20);
    expect(listed[0].id).toBe("exact");
    expect(listed).toHaveLength(20);
    expect(new Set(listed.map((row) => row.id)).size).toBe(20);
  });
});

describe("link completion", () => {
  const make = (id: string, text: string, extra: Partial<LibraryNote> = {}) =>
    note(id, text.length > 120 ? `${text.slice(0, 120).trimEnd()}…` : text, { titleText: text, titleKey: wikiTitleKey(text), ...extra });

  test("inserts each note's full title, and tells apart notes that share their first 120 characters", () => {
    const start = "word ".repeat(30);
    const notes = [make("one", `${start}one`), make("two", `${start}two`)];
    const completions = wikiCompletions(notes);
    expect(completions.map((entry) => resolveWikiLink(notes, entry.target)?.id)).toEqual(["one", "two"]);
    expect(completions[0].label).toBe(completions[1].label);
    expect(completions.map((entry) => entry.detail?.endsWith("one") || entry.detail?.endsWith("two"))).toEqual([true, true]);
  });

  test("rows whose titles share their start and end show where they differ", () => {
    const start = "word ".repeat(30);
    const end = " and the same long ending of forty or more characters";
    const notes = [make("one", `${start}first middle${end}`), make("two", `${start}second middle${end}`)];
    const details = wikiCompletions(notes).map((entry) => entry.detail ?? "");
    expect(details[0]).not.toBe(details[1]);
    expect(details[0]).toContain("first middle");
    expect(details[1]).toContain("second middle");
  });

  test("only offers text that links back to the same note", () => {
    const notes = [
      make("pipe", "Hope | Faith"),
      make("hope", "Hope"),
      make("brackets", "A [[nested]] title"),
      make("huge", "x".repeat(2500)),
    ];
    const completions = wikiCompletions(notes);
    expect(completions.map((entry) => [entry.target, resolveWikiLink(notes, entry.target)?.id])).toEqual([
      ["Hope", "hope"],
      [`${"x".repeat(120)}…`, "huge"],
    ]);
    for (const entry of completions) expect(noteWikiLinks(`[[${entry.target}]]`)).toEqual([entry.target]);
  });

  test("a title longer than 200 characters is linked and backlinked like any other", () => {
    const text = "long ".repeat(60).trim();
    const target = make("target", text);
    const source = note("source", "Source", { links: [text] });
    expect(backlinks([target, source], target).map((row) => row.id)).toEqual(["source"]);
  });
});

describe("creating a note from a title", () => {
  const now = 1_000_000;
  test("waits while creating, reopens the new note until its title is saved, then lets go", () => {
    expect(titledCreationStep(undefined, [], now)).toEqual({ kind: "create" });
    expect(titledCreationStep({ id: null, at: now }, [], now)).toEqual({ kind: "wait" });
    expect(titledCreationStep({ id: "new", at: now - 1000 }, [], now)).toEqual({ kind: "wait" });
    const untitled = note("new", "Untitled note", { revision: 0 });
    expect(titledCreationStep({ id: "new", at: now - 1000 }, [untitled], now)).toEqual({ kind: "open", id: "new" });
    expect(titledCreationStep({ id: "new", at: now - 60_000 }, [untitled], now)).toEqual({ kind: "create" });
  });

  test("never reopens a renamed or deleted note", () => {
    expect(titledCreationStep({ id: "new", at: now - 1000 }, [note("new", "Hope")], now)).toEqual({ kind: "create" });
    expect(titledCreationStep({ id: "new", at: now - 1000 }, [note("new", "Untitled note", { revision: 2 })], now)).toEqual({ kind: "create" });
    expect(titledCreationStep({ id: "new", at: now - 5000 }, [], now)).toEqual({ kind: "create" });
  });
});
