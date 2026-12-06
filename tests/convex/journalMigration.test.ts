import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import { JOURNAL_MIGRATION_BATCH_SIZE, journalDateInZone } from "../../convex/journalMigration";
import { guideNoteKey, isMigrationKey, verseNoteKey } from "../../convex/noteJournal";
import { scriptureLinksForChapter } from "../../convex/noteScriptureLinks";
import { newBackend, signInAs, type Backend } from "../convexAuthHarness";

const created = Date.UTC(2026, 2, 14, 18, 30);
const updated = Date.UTC(2026, 3, 2, 9, 0);
const chapter = { volume: "bookofmormon", book: "1-nephi", chapter: 3 };
const guide = "2026-01-05";
const span = {
  part: "reader" as const,
  startBlock: "p-1",
  startOffset: 0,
  endBlock: "p-1",
  endOffset: 20,
  exact: "Comfort ye my people\nSpeak comfortably",
  prefix: "",
  suffix: "",
};

async function setup() {
  const t = newBackend();
  const alice = await signInAs(t, "alice");
  const bob = await signInAs(t, "bob");
  return { t, alice: alice.as, bob: bob.as, revokeAlice: alice.revoke };
}

async function addVerseNote(t: Backend, clerkId: string, verse: number, body: string, at = created) {
  return await t.run((ctx) =>
    ctx.db.insert("verseAnnotations", {
      clerkId,
      ...chapter,
      verse,
      body,
      visibility: "private",
      highlightColor: "yellow",
      createdAt: at,
      updatedAt: at === created ? updated : at,
    })
  );
}

async function addGuideNote(t: Backend, clerkId: string, guideKey: string, body: string | undefined) {
  return await t.run((ctx) =>
    ctx.db.insert("guideHighlights", {
      clerkId,
      guide: guideKey,
      ...span,
      highlightColor: "green",
      body,
      createdAt: created,
      updatedAt: updated,
    })
  );
}

async function entriesFor(t: Backend, clerkId: string) {
  return await t.run((ctx) =>
    ctx.db
      .query("insightDrafts")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId))
      .collect()
  );
}

describe("moving verse and guide notes into the journal", () => {
  test("a verse note becomes one journal entry linking its verse, once", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "  I will go and do  ");
    await addVerseNote(t, "alice", 8, "   ");

    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 1, remaining: false });
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0, remaining: false });

    const [entry] = await entriesFor(t, "alice");
    expect(await entriesFor(t, "alice")).toHaveLength(1);
    expect(entry).toMatchObject({
      status: "draft",
      visibility: "private",
      title: "1 Nephi 3:7",
      markdownBody: "[1 Nephi 3:7](</browse/bookofmormon/1nephi/3#v-7>)\n\nI will go and do",
      markdownRevision: 0,
      journalDate: "2026-03-14",
      source: {
        kind: "scripture",
        label: "1 Nephi 3:7",
        href: "/browse/bookofmormon/1nephi/3#v-7",
        ...chapter,
        book: "1nephi",
        verseStart: 7,
        verseEnd: 7,
      },
      entryRequestId: verseNoteKey(id, "I will go and do"),
      createdAt: created,
      updatedAt: updated,
      lastActiveAt: updated,
    });
    expect(entry.readingAt).toBeUndefined();
    expect(scriptureLinksForChapter(entry.markdownBody!, chapter)).toEqual([{ verseStart: 7, verseEnd: 7 }]);
    expect(await alice.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([
      expect.objectContaining({ draftId: entry._id, verseStart: 7, verseEnd: 7 }),
    ]);
    expect(await alice.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);

    const original = await t.run((ctx) => ctx.db.get(id));
    expect(original).toMatchObject({ body: "  I will go and do  ", highlightColor: "yellow" });
  });

  test("a deleted migrated entry is not created again", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "A note");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [entry] = await entriesFor(t, "alice");
    await alice.mutation(api.insights.deleteDraft, { draftId: entry._id });

    const tombstones = await t.run((ctx) => ctx.db.query("journalEntryDeletions").collect());
    expect(tombstones).toEqual([expect.objectContaining({ clerkId: "alice", key: verseNoteKey(id, "A note") })]);
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0, remaining: false });
    expect(await entriesFor(t, "alice")).toEqual([]);
    expect(await alice.query(api.insights.listMyJournal, {})).toEqual([]);
  });

  test("moves notes a page at a time, following the cursor until done", async () => {
    const { t, alice } = await setup();
    const total = JOURNAL_MIGRATION_BATCH_SIZE + 5;
    for (let verse = 1; verse <= total; verse++) {
      await addVerseNote(t, "alice", verse, `Note ${verse}`, created + (total - verse) * 1000);
    }

    const first = await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    expect(first).toMatchObject({ remaining: true });
    expect(first.cursor).toEqual(expect.any(String));
    expect(first.created).toBeLessThanOrEqual(JOURNAL_MIGRATION_BATCH_SIZE);
    let result = first;
    let moved = first.created;
    while (result.remaining) {
      result = await alice.mutation(api.journalMigration.migrateMyVerseNotes, { cursor: result.cursor });
      moved += result.created;
    }
    expect(moved).toBe(total);
    expect(result.cursor).toBeNull();
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0 });
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(total);
    expect(new Set(entries.map((entry) => entry.entryRequestId)).size).toBe(total);
  });

  test("moves only the caller's notes", async () => {
    const { t, alice, bob } = await setup();
    const bobNote = await addVerseNote(t, "bob", 7, "Bob's note");
    await addGuideNote(t, "bob", guide, "Bob's guide note");

    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0, remaining: false });
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" })).toMatchObject({
      created: 0,
      remaining: false,
    });
    expect(await entriesFor(t, "bob")).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("insightDrafts").collect())).toEqual([]);
    expect(await bob.query(api.insights.listMyJournal, {})).toEqual([
      expect.objectContaining({ kind: "verse_annotation", id: bobNote, body: "Bob's note" }),
    ]);

    expect(await bob.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 1, remaining: false });
    expect(await entriesFor(t, "alice")).toEqual([]);
  });

  test("the journal lists a verse note once: as its entry after moving, as before until then", async () => {
    const { t, alice } = await setup();
    const moved = await addVerseNote(t, "alice", 7, "Moved");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const notMoved = await addVerseNote(t, "alice", 9, "Not moved yet");

    const journal = await alice.query(api.insights.listMyJournal, {});
    expect(journal).toHaveLength(2);
    expect(journal.find((row) => row.kind === "note")).toMatchObject({ title: "1 Nephi 3:7", journal_date: "2026-03-14" });
    expect(journal.find((row) => row.kind === "verse_annotation")).toEqual({
      kind: "verse_annotation",
      id: notMoved,
      title: null,
      body: "Not moved yet",
      journal_date: "2026-03-14",
      source: expect.objectContaining({ href: "/browse/bookofmormon/1-nephi/3#v-9", verseStart: 9 }),
      highlight_color: "yellow",
      read_only: true,
      author_label: "alice",
      created_at: new Date(created).toISOString(),
      updated_at: new Date(updated).toISOString(),
    });
    expect(journal.some((row) => row.id === moved)).toBe(false);
  });

  test("a verse note edited in an older app after moving updates an untouched copy in place", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "First thought");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    await t.run((ctx) => ctx.db.patch(id, { body: "Second thought", updatedAt: updated + 1000 }));
    const before = await alice.query(api.insights.listMyJournal, {});
    expect(before.map((row) => row.kind).sort()).toEqual(["note", "verse_annotation"]);
    expect(before).toContainEqual(expect.objectContaining({ kind: "verse_annotation", body: "Second thought" }));
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 1 });
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ markdownRevision: 1, entryRequestId: verseNoteKey(id, "Second thought") });
    expect(entries[0].markdownBody).toMatch(/Second thought$/);
    expect((await alice.query(api.insights.listMyJournal, {})).map((row) => row.kind)).toEqual(["note"]);
  });

  test("a shared copy is never rewritten with a later private edit; that edit arrives as its own private entry", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "First thought");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [copy] = await entriesFor(t, "alice");
    await t.run((ctx) => ctx.db.patch(copy._id, { visibility: "link" }));
    await t.run((ctx) => ctx.db.patch(id, { body: "Private second thought", updatedAt: updated + 1000 }));
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry._id === copy._id)?.markdownBody).toMatch(/First thought$/);
    expect(entries.find((entry) => entry._id !== copy._id)).toMatchObject({ visibility: "private", markdownBody: expect.stringMatching(/Private second thought$/) });
  });

  test("an older app's edit keeps a title the reader gave the untouched copy", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "First thought");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [copy] = await entriesFor(t, "alice");
    await alice.mutation(api.insights.renameDraft, { draftId: copy._id, title: "My own title" });
    await t.run((ctx) => ctx.db.patch(id, { body: "Second thought", updatedAt: updated + 1000 }));
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [entry] = await entriesFor(t, "alice");
    expect(entry.markdownBody).toMatch(/Second thought$/);
    expect(entry.title).toBe("My own title");
  });

  test("a later edit after the copy was changed or deleted arrives as its own entry", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "First thought");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [copy] = await entriesFor(t, "alice");
    await t.run((ctx) => ctx.db.patch(copy._id, { markdownBody: `${copy.markdownBody}\n\nMore`, markdownRevision: 1 }));
    await t.run((ctx) => ctx.db.patch(id, { body: "Second thought", updatedAt: updated + 1000 }));
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry._id === copy._id)?.markdownBody).toMatch(/More$/);

    const second = entries.find((entry) => entry._id !== copy._id)!;
    await alice.mutation(api.insights.deleteDraft, { draftId: second._id });
    await t.run((ctx) => ctx.db.patch(id, { body: "Third thought", updatedAt: updated + 2000 }));
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const bodies = (await entriesFor(t, "alice")).map((entry) => entry.markdownBody?.split("\n\n").pop());
    expect(bodies.sort()).toEqual(["More", "Third thought"]);
  });

  test("a change to marks alone moves nothing again", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "First thought");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    await t.run((ctx) => ctx.db.patch(id, { highlightColor: "blue", updatedAt: updated + 1000 }));
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0 });
    expect((await entriesFor(t, "alice"))[0].markdownRevision).toBe(0);
  });

  test("a client can't claim a migration key for its own entry", async () => {
    const { t, alice } = await setup();
    const id = await addVerseNote(t, "alice", 7, "A note");
    const highlight = await addGuideNote(t, "alice", guide, "A guide note");
    for (const requestId of [verseNoteKey(id, "A note"), guideNoteKey(highlight, "A guide note"), "verse-note:anything", "guide-note:x"]) {
      expect(isMigrationKey(requestId)).toBe(true);
      await expect(
        alice.mutation(api.insights.createJournalEntry, {
          journalDate: "2026-03-14",
          markdownBody: "Mine",
          logReading: false,
          requestId,
        })
      ).rejects.toThrow("Invalid request id");
    }
    expect(isMigrationKey("verse-notes")).toBe(false);
    expect(await entriesFor(t, "alice")).toEqual([]);
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 1, remaining: false });
  });

  test("a guide note becomes an entry quoting its passage and linking its lesson", async () => {
    const { t, alice } = await setup();
    const id = await addGuideNote(t, "alice", guide, "  Peace in trials  ");
    await addGuideNote(t, "alice", guide, undefined);
    await addGuideNote(t, "alice", guide, "  ");
    await addGuideNote(t, "alice", "2026-01-12", "Another week");

    const label = "  Moses 1; Abraham 3: I Am a Child of God  ";
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label })).toMatchObject({
      created: 1,
      remaining: false,
    });
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label })).toMatchObject({
      created: 0,
      remaining: false,
    });
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "draft",
      visibility: "private",
      title: "Comfort ye my people",
      markdownBody: "> Comfort ye my people\n> Speak comfortably\n\nPeace in trials",
      markdownRevision: 0,
      journalDate: "2026-03-14",
      source: { kind: "guide", label: "Moses 1; Abraham 3: I Am a Child of God", href: "/come-follow-me/2026-01-05" },
      entryRequestId: guideNoteKey(id, "Peace in trials"),
      createdAt: created,
      updatedAt: updated,
      lastActiveAt: updated,
    });
    expect(entries[0].readingAt).toBeUndefined();

    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide: "2026-01-12", label: " " })).toMatchObject({
      created: 1,
      remaining: false,
    });
    const other = (await entriesFor(t, "alice")).find((entry) => entry.source?.href === "/come-follow-me/2026-01-12");
    expect(other?.source).toEqual({ kind: "guide", label: "Come, Follow Me", href: "/come-follow-me/2026-01-12" });
  });

  test("a guest guide note merged into an already moved span reaches the journal as the new version", async () => {
    const { t, alice } = await setup();
    const anchor = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 4, exact: "Text", prefix: "", suffix: "" };
    await t.run((ctx) =>
      ctx.db.insert("guideHighlights", { clerkId: "alice", guide, ...anchor, highlightColor: "green", body: "Account note", createdAt: created, updatedAt: updated })
    );
    await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" });
    await alice.mutation(api.annotations.saveGuideHighlight, {
      deviceImportId: "guest-span",
      deviceImportOwner: "alice",
      guide,
      ...anchor,
      highlightColor: "green",
      body: "Guest note",
    });
    await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "" });
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(1);
    expect(entries[0].markdownBody).toContain("Guest note");
    expect(entries[0].markdownBody).toContain("Account note");
  });

  test("a deleted guide entry is not created again", async () => {
    const { t, alice } = await setup();
    await addGuideNote(t, "alice", guide, "A guide note");
    await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" });
    const [entry] = await entriesFor(t, "alice");
    await alice.mutation(api.insights.deleteDraft, { draftId: entry._id });
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" })).toMatchObject({
      created: 0,
      remaining: false,
    });
  });

  test("a note on an AI chapter guide becomes an entry linking that guide's page", async () => {
    const { t, alice } = await setup();
    const aiGuide = "ai-guide-bookofmormon-alma-32";
    await addGuideNote(t, "alice", aiGuide, "Faith is like a seed");
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide: aiGuide, label: "Alma 32: Chapter guide" })).toMatchObject({
      created: 1,
      remaining: false,
    });
    const [entry] = await entriesFor(t, "alice");
    expect(entry.source).toEqual({ kind: "page", label: "Alma 32: Chapter guide", href: "/chapter-guides/bookofmormon/alma/32" });
    expect(entry.markdownBody).toBe("> Comfort ye my people\n> Speak comfortably\n\nFaith is like a seed");
  });

  test("moves every guide's notes for the caller a page at a time, without opening each guide", async () => {
    const { t, alice } = await setup();
    const total = JOURNAL_MIGRATION_BATCH_SIZE + 3;
    for (let index = 0; index < total; index++) {
      await addGuideNote(t, "alice", index % 2 ? "2026-01-12" : "ai-guide-bookofmormon-alma-32", `Guide note ${index}`);
    }
    await addGuideNote(t, "alice", "lesson", "Can't be placed");
    await addGuideNote(t, "alice", "2026-02-30", "Not a real day");
    await addGuideNote(t, "alice", "ai-guide-newtestament-john-0", "No such chapter");
    await addGuideNote(t, "alice", guide, undefined);
    await addGuideNote(t, "bob", guide, "Bob's guide note");

    let result = await alice.mutation(api.journalMigration.migrateMyGuideNotesPage, {});
    expect(result.remaining).toBe(true);
    let moved = result.created;
    while (result.remaining) {
      result = await alice.mutation(api.journalMigration.migrateMyGuideNotesPage, { cursor: result.cursor });
      moved += result.created;
    }
    expect(moved).toBe(total + 3);
    expect(result.cursor).toBeNull();
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotesPage, {})).toMatchObject({ created: 0 });
    const entries = await entriesFor(t, "alice");
    expect(entries).toHaveLength(total + 3);
    expect(new Set(entries.map((entry) => entry.source?.href))).toEqual(
      new Set(["/come-follow-me/2026-01-12", "/chapter-guides/bookofmormon/alma/32", undefined])
    );
    const unplaced = entries.filter((entry) => entry.source === undefined).map((entry) => entry.markdownBody);
    expect(unplaced.sort()).toEqual([
      expect.stringMatching(/Can't be placed$/),
      expect.stringMatching(/No such chapter$/),
      expect.stringMatching(/Not a real day$/),
    ]);
    expect(entries.find((entry) => entry.source?.kind === "guide")?.source?.label).toBe("Come, Follow Me");
    expect(await alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide: "2026-01-12", label: "Lesson" })).toMatchObject({ created: 0 });
    expect(await entriesFor(t, "bob")).toEqual([]);
  });

  test("a device import keeps the row's own time, so its journal copy lands on the day it was written", async () => {
    const { t, alice } = await setup();
    const written = Date.UTC(2026, 9, 1, 15, 0);
    await alice.mutation(api.annotations.upsertVerseAnnotation, {
      deviceImportId: "device-row-1", deviceImportOwner: "alice", deviceCreatedAt: written,
      ...chapter, verse: 9, body: "Written in October", highlightColor: "yellow",
    });
    await alice.mutation(api.annotations.upsertVerseAnnotation, {
      deviceImportId: "device-row-2", deviceImportOwner: "alice", deviceCreatedAt: Date.now() + 10 * 24 * 60 * 60 * 1000,
      ...chapter, verse: 10, body: "From a fast clock", highlightColor: "yellow",
    });
    const rows = await t.run((ctx) => ctx.db.query("verseAnnotations").collect());
    expect(rows.find((row) => row.verse === 9)?.createdAt).toBe(written);
    expect(rows.find((row) => row.verse === 10)!.createdAt).toBeLessThanOrEqual(Date.now());
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const entries = await entriesFor(t, "alice");
    expect(entries.find((entry) => /Written in October$/.test(entry.markdownBody ?? ""))?.journalDate).toBe("2026-10-01");
  });

  test("a moved note lands on the reader's own day, in the time zone they send", async () => {
    const { t, alice } = await setup();
    const evening = Date.UTC(2026, 9, 1, 1, 0);
    await addVerseNote(t, "alice", 11, "Written on a Denver evening", evening);
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, { timeZone: "America/Denver" });
    const entries = await entriesFor(t, "alice");
    expect(entries.find((entry) => /Denver evening$/.test(entry.markdownBody ?? ""))?.journalDate).toBe("2026-09-30");
    expect(journalDateInZone(evening, "Not/AZone")).toBe("2026-10-01");
    expect(journalDateInZone(evening, undefined)).toBe("2026-10-01");
  });

  test("Note on a verse resolves its older note to one journal entry, whatever the scans have reached", async () => {
    const { t, alice, bob } = await setup();
    await addVerseNote(t, "alice", 12, "Written in an older app");
    const args = { ...chapter, verse: 12 };
    const first = await alice.mutation(api.journalMigration.resolveMyVerseNote, args);
    expect(first).not.toBeNull();
    expect(await alice.mutation(api.journalMigration.resolveMyVerseNote, args)).toBe(first);
    expect(await alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).toMatchObject({ created: 0 });
    expect(await entriesFor(t, "alice")).toHaveLength(1);
    expect(await bob.mutation(api.journalMigration.resolveMyVerseNote, args)).toBeNull();
    expect(await alice.mutation(api.journalMigration.resolveMyVerseNote, { ...chapter, verse: 13 })).toBeNull();
    await alice.mutation(api.insights.deleteDraft, { draftId: first! });
    expect(await alice.mutation(api.journalMigration.resolveMyVerseNote, args)).toBeNull();
    await expect(t.mutation(api.journalMigration.resolveMyVerseNote, args)).rejects.toThrow("Unauthorized");
  });

  test("Note finds an older note stored under another spelling of the volume or book", async () => {
    const { t, alice } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("verseAnnotations", {
        clerkId: "alice", volume: "old-testament", book: "1-kings", chapter: 8, verse: 23,
        body: "Stored with an older spelling", visibility: "private", createdAt: created, updatedAt: updated,
      })
    );
    await t.run((ctx) =>
      ctx.db.insert("verseAnnotations", {
        clerkId: "alice", volume: "oldtestament", book: "1 Kings", chapter: 9, verse: 3,
        body: "Stored with a spaced name", visibility: "private", createdAt: created, updatedAt: updated,
      })
    );
    expect(await alice.mutation(api.journalMigration.resolveMyVerseNote, { volume: "oldtestament", book: "1kings", chapter: 9, verse: 3 })).not.toBeNull();
    await t.run(async (ctx) => {
      const spaced = (await ctx.db.query("insightDrafts").collect()).find((entry) => /spaced name$/.test(entry.markdownBody ?? ""));
      if (spaced) await ctx.db.delete(spaced._id);
    });
    const found = await alice.mutation(api.journalMigration.resolveMyVerseNote, { volume: "oldtestament", book: "1kings", chapter: 8, verse: 23 });
    expect(found).not.toBeNull();
    expect((await entriesFor(t, "alice")).map((entry) => entry._id)).toEqual([found]);
    const [entry] = await entriesFor(t, "alice");
    expect(entry.source).toMatchObject({ volume: "oldtestament", book: "1kings", chapter: 8, verseStart: 23 });
    expect(entry.source?.href).toBe("/browse/oldtestament/1kings/8#v-23");
  });

  test("a mark-only device import keeps the account span's note exactly as stored, and drafts say whether they have text", async () => {
    const { t, alice } = await setup();
    const validSpan = { ...span, endOffset: span.startOffset + span.exact.length };
    const stored = "First paragraph\n\nSecond paragraph";
    const id = await t.run((ctx) => ctx.db.insert("guideHighlights", { clerkId: "alice", guide, ...validSpan, body: stored, createdAt: created, updatedAt: updated }));
    await alice.mutation(api.annotations.saveGuideHighlight, { deviceImportId: "device-span-10", deviceImportOwner: "alice", guide, ...validSpan, highlightColor: "blue" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.body).toBe(stored);
    const { id: heading } = await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-heading", expectedOwner: "alice", markdownBody: "# Untitled note", journalDate: "2026-01-05", createdAt: created, updatedAt: updated,
    });
    const drafts = await alice.query(api.insights.listMyDrafts, {});
    expect(drafts.find((draft) => draft.id === heading)).toMatchObject({ has_reflection: true });
  });

  test("an entry whose text no longer cites its verse is still marked on the verse it was written on", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3:7", href: "/browse/bookofmormon/1nephi/3#v-7", volume: "bookofmormon", book: "1nephi", chapter: 3, verseStart: 7, verseEnd: 7 };
    const written = await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-verse-note-copy-1", expectedOwner: "alice", markdownBody: "My own words, no link", journalDate: "2026-01-05", source, createdAt: created, updatedAt: updated,
    });
    await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-reading-only-1", expectedOwner: "alice", markdownBody: "", journalDate: "2026-01-05",
      source: { ...source, label: "1 Nephi 3:9", href: "/browse/bookofmormon/1nephi/3#v-9", verseStart: 9, verseEnd: 9 }, createdAt: created, updatedAt: updated, readingAt: updated,
    });
    const refs = await alice.query(api.insights.listMyScriptureRefsForChapter, { volume: "bookofmormon", book: "1nephi", chapter: 3 });
    expect(refs.map((ref) => [ref.draftId, ref.verseStart])).toEqual([[written.id, 7]]);
  });

  test("a moved verse note keeps its own verse when its link is changed to another verse, and an ordinary note doesn't", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3:7", href: "/browse/bookofmormon/1nephi/3#v-7", volume: "bookofmormon", book: "1nephi", chapter: 3, verseStart: 7, verseEnd: 7 };
    const moved = await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-verse-note-row-2", expectedOwner: "alice", markdownBody: "[1 Nephi 3:9](</browse/bookofmormon/1nephi/3#v-9>)\n\nNow about 9",
      journalDate: "2026-01-05", source, createdAt: created, updatedAt: updated,
    });
    await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-ordinary-1", expectedOwner: "alice", markdownBody: "A thought with no link", journalDate: "2026-01-05",
      source: { ...source, label: "1 Nephi 3:11", href: "/browse/bookofmormon/1nephi/3#v-11", verseStart: 11, verseEnd: 11 }, createdAt: created, updatedAt: updated,
    });
    const refs = await alice.query(api.insights.listMyScriptureRefsForChapter, { volume: "bookofmormon", book: "1nephi", chapter: 3 });
    expect(refs.map((ref) => [ref.draftId, ref.verseStart]).sort()).toEqual([[moved.id, 7], [moved.id, 9]].sort());
  });

  test("a moved verse note stays on its verse after its link and text move to another verse", async () => {
    const { t, alice } = await setup();
    await addVerseNote(t, "alice", 7, "Go and do");
    await alice.mutation(api.journalMigration.migrateMyVerseNotes, {});
    const [entry] = await entriesFor(t, "alice");
    expect(entry.verseAnchor).toEqual({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 });
    await t.run((ctx) =>
      ctx.db.patch(entry._id, {
        markdownBody: "My own words, no link",
        source: { ...entry.source!, label: "1 Nephi 3:12", href: "/browse/bookofmormon/1nephi/3#v-12", verseStart: 12, verseEnd: 12 } as typeof entry.source,
      })
    );
    const refs = await alice.query(api.insights.listMyScriptureRefsForChapter, chapter);
    expect(refs.map((ref) => [ref.draftId, ref.verseStart])).toEqual([[entry._id, 7]]);
  });

  test("a device verse copy imported on sign-in keeps the verse it was written on", async () => {
    const { t, alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3:12", href: "/browse/bookofmormon/1nephi/3#v-12", volume: "bookofmormon", book: "1nephi", chapter: 3, verseStart: 12, verseEnd: 12 };
    const imported = await alice.mutation(api.insights.importDeviceNote, {
      deviceId: "device-verse-note-row-9", expectedOwner: "alice", markdownBody: "Words", journalDate: "2026-01-05", source, createdAt: created, updatedAt: updated,
      verseAnchor: { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 },
    });
    expect((await t.run((ctx) => ctx.db.get(imported.id as never)))).toMatchObject({ verseAnchor: { verse: 7 } });
    const refs = await alice.query(api.insights.listMyScriptureRefsForChapter, chapter);
    expect(refs.map((ref) => [ref.draftId, ref.verseStart])).toEqual([[imported.id, 7]]);
  });

  test("refuses guide keys it can't place", async () => {
    const { t, alice } = await setup();
    for (const key of ["2026-02-30", "lesson", "ai-guide-bookofmormon-alma"]) {
      const error = await alice
        .mutation(api.journalMigration.migrateMyGuideNotes, { guide: key, label: "Lesson" })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ConvexError);
      expect((error as ConvexError<{ code: string }>).data.code).toBe("GUIDE_NOT_MIGRATABLE");
    }
    expect(await entriesFor(t, "alice")).toEqual([]);
  });

  test("signed-out callers can't move notes", async () => {
    const { t, revokeAlice, alice } = await setup();
    await addVerseNote(t, "alice", 7, "A note");
    await addGuideNote(t, "alice", guide, "A guide note");
    await expect(t.mutation(api.journalMigration.migrateMyVerseNotes, {})).rejects.toThrow("Unauthorized");
    await expect(t.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" })).rejects.toThrow("Unauthorized");
    await expect(t.mutation(api.journalMigration.migrateMyGuideNotesPage, {})).rejects.toThrow("Unauthorized");
    await revokeAlice();
    await expect(alice.mutation(api.journalMigration.migrateMyGuideNotesPage, {})).rejects.toThrow("Unauthorized");
    await expect(alice.mutation(api.journalMigration.migrateMyVerseNotes, {})).rejects.toThrow("Unauthorized");
    await expect(alice.mutation(api.journalMigration.migrateMyGuideNotes, { guide, label: "Lesson" })).rejects.toThrow("Unauthorized");
    expect(await t.run((ctx) => ctx.db.query("insightDrafts").collect())).toEqual([]);
  });
});

describe("automatic chapter reading logs", () => {
  test("logReading accepts an auto-read request id and lists it", async () => {
    const { alice } = await setup();
    const requestId = "auto-read:2026-12-04:bookofmormon:1nephi:3";
    const source = {
      kind: "scripture" as const,
      label: "1 Nephi 3",
      href: "/browse/bookofmormon/1-nephi/3",
      ...chapter,
    };
    const first = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId });
    expect(first.duplicate).toBe(false);
    expect(await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId })).toEqual({
      id: first.id,
      duplicate: true,
    });
    expect(await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true })).toEqual([
      expect.objectContaining({
        id: first.id,
        kind: "log",
        origin: "manual",
        request_id: requestId,
        journal_date: "2026-12-04",
        source,
      }),
    ]);
  });

  test("automatic readings are listed only for a caller that asks for them, so released apps don't show them", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId: "auto-read:2026-12-04:bookofmormon:1nephi:3" });
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId: "manual-read-1" });
    expect((await alice.query(api.readingProgress.listMyReadingLog, {})).map((row) => row.request_id)).toEqual(["manual-read-1"]);
    expect(await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true })).toHaveLength(2);
  });

  test("a device import of an automatic reading is refused for another account", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    const args = { source, journalDate: "2026-12-04", requestId: "auto-read:2026-12-04:bookofmormon:1nephi:3" };
    await expect(alice.mutation(api.readingProgress.logReading, { ...args, expectedOwner: "bob" })).rejects.toThrow("account changed");
    expect(await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true })).toEqual([]);
    expect(await alice.mutation(api.readingProgress.logReading, { ...args, expectedOwner: "alice" })).toMatchObject({ duplicate: false });
  });

  test("an imported device reading keeps its original time, but never a future one", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    const readAt = Date.UTC(2026, 11, 3, 15, 0);
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId: "auto-read:2026-12-03:bookofmormon:1nephi:3", expectedOwner: "alice", readAt });
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId: "auto-read:2026-12-04:bookofmormon:1nephi:3", readAt: Date.now() + 86_400_000 });
    const log = await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true });
    expect(log.find((row) => row.journal_date === "2026-12-03")?.read_at).toBe(new Date(readAt).toISOString());
    expect(Date.parse(log.find((row) => row.journal_date === "2026-12-04")!.read_at)).toBeLessThanOrEqual(Date.now());
  });

  test("importing a guest reading the account already logged keeps the earlier read time on the same row", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    const requestId = "auto-read:2026-12-03:bookofmormon:1nephi:3";
    const first = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId, readAt: Date.UTC(2026, 11, 3, 19, 0) });
    const earlier = Date.UTC(2026, 11, 3, 15, 0);
    expect(await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId, expectedOwner: "alice", readAt: earlier })).toEqual({ id: first.id, duplicate: true });
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId, readAt: Date.UTC(2026, 11, 3, 21, 0) });
    const log = await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ id: first.id, read_at: new Date(earlier).toISOString() });
  });

  test("an earlier imported time also moves an entry opened from that reading", async () => {
    const { alice } = await setup();
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    const requestId = "auto-read:2026-12-03:bookofmormon:1nephi:3";
    const { id } = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId, readAt: Date.UTC(2026, 11, 3, 19, 0) });
    const opened = await alice.mutation(api.insights.openReadingEntry, { readingId: id });
    const earlier = Date.UTC(2026, 11, 3, 15, 0);
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-03", requestId, expectedOwner: "alice", readAt: earlier });
    const journal = await alice.query(api.insights.listMyJournal, {});
    expect(journal.find((row) => row.id === opened.id)).toMatchObject({ reading_at: new Date(earlier).toISOString() });
    const log = await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true });
    expect(log[0]).toMatchObject({ note_id: opened.id, read_at: new Date(earlier).toISOString() });
  });

  test("an opened automatic reading stays out of released apps until the reader writes in it", async () => {
    const { alice } = await setup();
    const requestId = "auto-read:2026-12-04:bookofmormon:1nephi:3";
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };
    const { id } = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId });
    const opened = await alice.mutation(api.insights.openReadingEntry, { readingId: id });
    expect(await alice.query(api.insights.listMyJournal, {})).toEqual([]);
    expect(await alice.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);
    expect(await alice.query(api.insights.listMyJournal, { includeAutomatic: true })).toHaveLength(1);
    const draft = (await alice.query(api.insights.getDraft, { draftId: opened.id }))!;
    await alice.mutation(api.insights.saveJournalNote, { draftId: opened.id, markdownBody: "A thought", expectedRevision: draft.markdown_revision });
    expect(await alice.query(api.insights.listMyJournal, {})).toHaveLength(1);
    expect(await alice.query(api.readingProgress.listMyReadingLog, {})).toHaveLength(1);
  });

  test("an opened automatic reading isn't a search result until the reader writes in it", async () => {
    const { alice } = await setup();
    const requestId = "auto-read:2026-12-04:bookofmormon:1nephi:3";
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };
    const { id } = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId });
    const opened = await alice.mutation(api.insights.openReadingEntry, { readingId: id });
    expect((await alice.query(api.insights.searchMyJournal, { query: "Nephi" })).results).toEqual([]);
    const draft = (await alice.query(api.insights.getDraft, { draftId: opened.id }))!;
    await alice.mutation(api.insights.saveJournalNote, { draftId: opened.id, markdownBody: "Nephi went and did", expectedRevision: draft.markdown_revision });
    expect((await alice.query(api.insights.searchMyJournal, { query: "Nephi" })).results).toEqual([expect.objectContaining({ id: opened.id })]);
  });

  test("an automatic reading opened as an entry keeps its automatic request id in the reading log", async () => {
    const { alice } = await setup();
    const requestId = "auto-read:2026-12-04:bookofmormon:1nephi:3";
    const source = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1-nephi/3", ...chapter };
    const { id } = await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-12-04", requestId });
    const opened = await alice.mutation(api.insights.openReadingEntry, { readingId: id });
    const log = await alice.query(api.readingProgress.listMyReadingLog, { includeAutomatic: true });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ note_id: opened.id, request_id: requestId });
  });
});
