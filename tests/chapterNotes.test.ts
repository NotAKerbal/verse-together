import { describe, expect, test } from "vitest";
import type { InsightDraftSummary } from "../src/lib/appData";
import { chapterNotes } from "../src/features/notes/chapterNotes";
import { latestEntryForPage } from "../src/features/notes/entryDraft";
import type { NoteSource } from "../src/features/notes/journal";

const chapter = { volume: "bookofmormon", book: "1nephi", chapter: 3 };
const page: NoteSource = { kind: "scripture", label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", ...chapter };

function draft(id: string, fields: Partial<InsightDraftSummary> = {}): InsightDraftSummary {
  return {
    id,
    title: `Note ${id}`,
    status: "draft",
    visibility: "private",
    tags: [],
    created_at: "2026-11-20T08:00:00Z",
    updated_at: "2026-11-20T08:00:00Z",
    last_active_at: "2026-11-20T08:00:00Z",
    journal_date: "2026-11-20",
    source: null,
    markdown_canonical: true,
    excerpt: "Some text",
    ...fields,
  };
}

describe("notes on a chapter", () => {
  test("lists notes linked to the chapter or citing its verses, newest first, without reading-only entries", () => {
    const drafts = [
      draft("linked", { source: page, journal_date: "2026-11-02" }),
      draft("cited", { journal_date: "2026-11-25" }),
      draft("device", { markdown_body: "See [1 Nephi 3:7](/browse/bookofmormon/1nephi/3#v-7)", journal_date: "2026-11-10" }),
      draft("reading-only", { source: page, excerpt: null, markdown_body: "" }),
      draft("elsewhere", { source: { ...page, chapter: 4, href: "/browse/bookofmormon/1nephi/4" } }),
      draft("archived", { source: page, status: "archived" }),
    ];
    const notes = chapterNotes(drafts, new Set(["cited"]), chapter, null);
    expect(notes.map((note) => note.id)).toEqual(["cited", "device", "linked"]);
    expect(chapterNotes(drafts, new Set(["cited"]), chapter, "cited").map((note) => note.id)).toEqual(["device", "linked"]);
  });
});

describe("Log on a chapter already written about today", () => {
  test("finds the latest of today's draft entries for the same page, ignoring its query and hash", () => {
    const entries = [
      draft("old", { source: page, journal_date: "2026-11-19" }),
      draft("first", { source: page, updated_at: "2026-11-20T08:00:00Z" }),
      draft("latest", { source: { ...page, href: "/browse/bookofmormon/1nephi/3?t=kjv#v-2" }, updated_at: "2026-11-20T09:00:00Z" }),
      draft("published", { source: page, status: "published", updated_at: "2026-11-20T10:00:00Z" }),
      draft("other", { source: { ...page, href: "/browse/bookofmormon/1nephi/4" }, updated_at: "2026-11-20T11:00:00Z" }),
    ];
    expect(latestEntryForPage(entries, page, "2026-11-20")?.id).toBe("latest");
    expect(latestEntryForPage(entries, page, "2026-11-21")).toBeNull();
  });
});
