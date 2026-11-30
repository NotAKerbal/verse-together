import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { indexSearchText, matchesSearch, searchSnippet, searchTerms } from "../convex/noteSearch";
import type { JournalAnnotationEntry, JournalNoteEntry } from "../src/features/notes/journal";
import { searchJournal, sourceGroup, sourceGroups } from "../src/features/notes/journalSearch";
import { newBackend, signInAs } from "./convexAuthHarness";

const nephi = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };
const alma = { kind: "scripture" as const, label: "Alma 32:21", href: "/browse/bookofmormon/alma/32#v-21", volume: "bookofmormon", book: "alma", chapter: 32 };

function note(id: string, fields: Partial<JournalNoteEntry> = {}): JournalNoteEntry {
  return {
    kind: "note",
    id,
    title: `Note ${id}`,
    status: "draft",
    journal_date: "2026-11-20",
    source: nephi,
    excerpt: null,
    markdown_revision: 1,
    markdown_canonical: true,
    read_only: false,
    author_label: "You",
    created_at: "2026-11-20T08:00:00Z",
    updated_at: "2026-11-20T08:00:00Z",
    ...fields,
  };
}

const annotation: JournalAnnotationEntry = {
  kind: "verse_annotation",
  id: "v1",
  title: null,
  body: "Faith is like a seed",
  journal_date: "2026-11-01",
  source: alma,
  highlight_color: null,
  read_only: true,
  author_label: "You",
  created_at: "2026-11-01T08:00:00Z",
  updated_at: "2026-11-01T08:00:00Z",
};

describe("note search terms and snippets", () => {
  test("terms are lowercase words; every term must appear", () => {
    expect(searchTerms("  Faith, HOPE & charity's ")).toEqual(["faith", "hope", "charity's"]);
    expect(searchTerms("   ")).toEqual([]);
    expect(matchesSearch("Hope and faith", ["faith", "hope"])).toBe(true);
    expect(matchesSearch("Hope alone", ["faith", "hope"])).toBe(false);
  });

  test("a snippet is plain text around the first match", () => {
    const body = `# Title\n\n${"Lorem ipsum dolor sit amet. ".repeat(10)}The **Lord** prepares a way. ${"More words here. ".repeat(10)}`;
    const snippet = searchSnippet(body, ["prepares"])!;
    expect(snippet).toContain("Lord prepares a way");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet).not.toContain("**");
  });
});

describe("journal search", () => {
  const entries = [
    note("a", { title: "Prepare a way", journal_date: "2026-11-02" }),
    note("b", { title: "Morning", source: alma, journal_date: "2026-11-21" }),
    note("c", { title: "Family", source: null, journal_date: "2026-11-10" }),
    annotation,
  ];

  test("groups sources by book, with guides together and personal notes last", () => {
    expect(sourceGroup(nephi).label).toBe("1 Nephi");
    expect(sourceGroup(alma)).toEqual({ key: "scripture:bookofmormon|alma", label: "Alma" });
    expect(sourceGroup({ kind: "guide", label: "Week 3", href: "/come-follow-me/2026/3" }).label).toBe("Come, Follow Me");
    expect(sourceGroups(entries).map((group) => group.label)).toEqual(["1 Nephi", "Alma", "Personal notes"]);
  });

  test("matches titles, full bodies and source labels, newest first", () => {
    const bodies = new Map([["b", "Morning\n\nPlanted the word like a seed this morning"], ["c", "Family"]]);
    expect(searchJournal(entries, { terms: ["seed"], bodies }).map((hit) => hit.entry.id)).toEqual(["b", "v1"]);
    expect(searchJournal(entries, { terms: ["prepare"] }).map((hit) => hit.entry.id)).toEqual(["a"]);
    expect(searchJournal(entries, { terms: ["nephi"] }).map((hit) => hit.entry.id)).toEqual(["a"]);
    expect(searchJournal(entries, { terms: ["seed"], bodies })[0].snippet).toBe("Planted the word like a seed this morning");
    expect(searchJournal(entries, { terms: ["family"], bodies })[0].snippet).toBeNull();
  });

  test("server hits count even when the client only has an excerpt, and a book filter alone lists its notes", () => {
    const serverHits = new Map([["note:c", "…a deep thought…"]]);
    expect(searchJournal(entries, { terms: ["deep"], serverHits })).toEqual([{ entry: entries[2], snippet: "…a deep thought…" }]);
    expect(searchJournal(entries, { terms: [], group: "scripture:bookofmormon|alma" }).map((hit) => hit.entry.id)).toEqual(["b", "v1"]);
  });
});

describe("searchMyJournal", () => {
  type Caller = Awaited<ReturnType<typeof signInAs>>["as"];
  const search = async (as: Caller, args: { query: string; group?: string }) =>
    (await as.query(api.insights.searchMyJournal, args)).results;

  test("searches only the owner's notes", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const base = { journalDate: "2026-11-20", logReading: false };
    const mine = await alice.mutation(api.insights.createJournalEntry, {
      ...base, requestId: "a-1", markdownBody: "# Morning\n\nThe Lord prepares a way for his children",
    });
    await alice.mutation(api.insights.createJournalEntry, { ...base, requestId: "a-2", markdownBody: "Nothing related" });
    await bob.mutation(api.insights.createJournalEntry, { ...base, requestId: "b-1", markdownBody: "Bob also prepares" });
    const hits = await search(alice, { query: "prepares" });
    expect(hits).toEqual([expect.objectContaining({ kind: "note", id: mine.id })]);
    expect(hits[0].snippet).toContain("prepares a way");
    expect(await alice.query(api.insights.searchMyJournal, { query: "  " })).toEqual({ results: [], complete: true, limited: false });
  });

  test("every word must match, and long or apostrophe-heavy queries stay within the index's limits", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const base = { journalDate: "2026-11-20", logReading: false };
    await alice.mutation(api.insights.createJournalEntry, { ...base, requestId: "f", markdownBody: "Thoughts on faith alone" });
    const both = await alice.mutation(api.insights.createJournalEntry, { ...base, requestId: "fh", markdownBody: "Faith, hope and charity" });
    expect(await search(alice, { query: "faith hope" })).toEqual([expect.objectContaining({ id: both.id })]);
    const pasted = "faith hope and charity are the pure love of christ that endureth forever and whoso is found possessed";
    expect(searchTerms(pasted)).toHaveLength(17);
    expect(indexSearchText(searchTerms(pasted)).split(" ")).toHaveLength(12);
    const apostrophes = "a's b's c's d's e's f's g's h's i's faith";
    expect(indexSearchText(searchTerms(apostrophes)).split(" ").length).toBeLessThanOrEqual(12);
    await expect(search(alice, { query: pasted })).resolves.toEqual([]);
    await expect(search(alice, { query: apostrophes })).resolves.toEqual([]);
  });

  test("a book filter reads past the index's candidates, using the source the Journal shows", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const base = { journalDate: "2026-11-20", logReading: false };
    const target = await alice.mutation(api.insights.createJournalEntry, {
      ...base, requestId: "alma", source: alma, markdownBody: "Plant the seed",
    });
    for (let index = 0; index < 60; index += 1) {
      await alice.mutation(api.insights.createJournalEntry, {
        ...base, requestId: `nephi-${index}`, source: nephi, markdownBody: `A seed thought ${index}`,
      });
    }
    const converted = await t.run(async (ctx) => {
      const owner = (await ctx.db.get(target.id!))!.clerkId;
      const now = Date.now();
      const id = await ctx.db.insert("insightDrafts", {
        clerkId: owner, title: "Converted", status: "draft", markdownBody: "Converted\n\nAn older seed note",
        markdownRevision: 1, createdAt: now, updatedAt: now, lastActiveAt: now - 1_000_000,
      });
      await ctx.db.insert("insightDraftBlocks", {
        draftId: id, order: 0, type: "scripture", text: "And now as I said concerning faith",
        scriptureRef: { volume: "bookofmormon", book: "alma", chapter: 32, verseStart: 21, verseEnd: 21, reference: "Alma 32:21" },
        createdAt: now, updatedAt: now,
      });
      return id;
    });
    const unfiltered = await alice.query(api.insights.searchMyJournal, { query: "seed" });
    expect(unfiltered.results).toHaveLength(50);
    expect(unfiltered.limited).toBe(true);
    const inAlma = await alice.query(api.insights.searchMyJournal, { query: "seed", group: "scripture:bookofmormon|alma" });
    expect(inAlma.complete).toBe(true);
    expect(inAlma.results.map((hit) => hit.id).sort()).toEqual([target.id, converted].sort());
    await bob.mutation(api.annotations.upsertVerseAnnotation, { volume: "bookofmormon", book: "alma", chapter: 32, verse: 21, body: "Bob's seed note" });
    await alice.mutation(api.annotations.upsertVerseAnnotation, { volume: "bookofmormon", book: "alma", chapter: 32, verse: 28, body: "My seed note" });
    expect((await search(alice, { query: "seed note" })).map((hit) => hit.kind)).not.toContain("verse_annotation");
    expect(await search(bob, { query: "seed" })).toEqual([]);
  });

  test("a filtered search over very large notes stops within its read budget and says so", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const filler = `${"word ".repeat(39_000)}seed`;
    for (let index = 0; index < 48; index += 1) {
      await alice.mutation(api.insights.createJournalEntry, {
        journalDate: "2026-11-20", logReading: false, requestId: `big-${index}`, source: nephi, markdownBody: filler,
      });
    }
    const result = await alice.query(api.insights.searchMyJournal, { query: "seed", group: "scripture:bookofmormon|alma" });
    expect(result).toEqual({ results: [], complete: false, limited: false });
  }, 60_000);

  test("a filtered search stops before too many block lookups, and an older block-only note is searched in full", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const first = await alice.mutation(api.insights.createJournalEntry, {
      journalDate: "2026-11-20", logReading: false, requestId: "first", markdownBody: "Opening note",
    });
    const legacy = await t.run(async (ctx) => {
      const owner = (await ctx.db.get(first.id!))!.clerkId;
      const now = Date.now();
      const id = await ctx.db.insert("insightDrafts", {
        clerkId: owner, title: "Old insight", status: "draft", createdAt: now, updatedAt: now, lastActiveAt: now,
      });
      await ctx.db.insert("insightDraftBlocks", {
        draftId: id, order: 0, type: "text", text: `${"filler words ".repeat(40)}the word melchizedek appears late`,
        createdAt: now, updatedAt: now,
      });
      for (let index = 0; index < 2_050; index += 1) {
        await ctx.db.insert("insightDrafts", {
          clerkId: owner, title: `Plain ${index}`, status: "draft", markdownBody: `Plain ${index}`,
          markdownRevision: 0, createdAt: now - index - 10, updatedAt: now - index - 10, lastActiveAt: now - index - 10,
        });
      }
      return id;
    });
    const unfiltered = await alice.query(api.insights.searchMyJournal, { query: "melchizedek" });
    expect(unfiltered.results).toEqual([expect.objectContaining({ kind: "note", id: legacy })]);
    const filtered = await alice.query(api.insights.searchMyJournal, { query: "absentword", group: "personal" });
    expect(filtered.complete).toBe(false);
  }, 120_000);
});
