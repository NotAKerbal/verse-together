import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { newBackend, newSession, signInAs } from "./convexAuthHarness";
import { AUTO_READ_PREFIX, autoReadKey, isAutoReading, isUnchangedAutoReading, latestDraftNote, withoutRedundantAutoReadings, type JournalEntry } from "../src/features/notes/journal";
import { AUTO_READ_PREFIX as SERVER_AUTO_READ_PREFIX } from "../convex/noteJournal";
const source = { kind: "scripture" as const, label: "1 Nephi 2", href: "/browse/bookofmormon/1-nephi/2#v-3", volume: "bookofmormon", book: "1-nephi", chapter: 2 };
// "alice" and "bob" are stable app owner keys (legacy-style clerkId), each linked to a live Better Auth session.
async function setup() {
  const t = newBackend();
  const alice = await signInAs(t, "alice");
  const bob = await signInAs(t, "bob");
  return { t, alice: alice.as, bob: bob.as, aliceSession: alice, bobSession: bob };
}

describe("journal persistence and authorization", () => {
  test("requires authentication and keeps notes scoped to owner", async () => {
    const {t,alice,bob}=await setup();
    await expect(t.mutation(api.insights.createJournalNote, {journalDate:"2026-10-21"})).rejects.toThrow();
    const {id}=await alice.mutation(api.insights.createJournalNote,{journalDate:"2026-10-21",source});
    await expect(bob.query(api.insights.getDraft,{draftId:id})).rejects.toThrow();
    await expect(bob.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"stolen",expectedRevision:0})).rejects.toThrow();
    expect(await bob.query(api.insights.listMyJournal,{})).toHaveLength(0);
  });
  test("preserves exact Markdown, stable day/source and detects concurrent edits",async()=>{
    const {alice}=await setup();
    const {id}=await alice.mutation(api.insights.createJournalNote,{journalDate:"2026-10-20",source});
    const before=(await alice.query(api.insights.getDraft,{draftId:id}))!;
    const body="## Listening\n\nA thought #faith  \n\n";
    await alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:body,expectedRevision:before.markdown_revision});
    const saved=(await alice.query(api.insights.getDraft,{draftId:id}))!;
    expect(saved.markdown_body).toBe(body);
    expect(saved.journal_date).toBe("2026-10-20");
    expect(saved.source).toEqual(source);
    await expect(alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"stale",expectedRevision:before.markdown_revision})).rejects.toThrow();
    await alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"",expectedRevision:saved.markdown_revision});
    expect((await alice.query(api.insights.getDraft,{draftId:id}))!.markdown_body).toBe("");
  });
  test("rejects invalid dates and unsafe source links",async()=>{
    const {alice}=await setup();
    for(const journalDate of ["2026-02-30","2026-13-01","October 21"]) await expect(alice.mutation(api.insights.createJournalNote,{journalDate})).rejects.toThrow();
    for(const href of ["//evil.example","javascript:alert(1)","/\\evil.example","/notes\nheader"]) await expect(alice.mutation(api.insights.createJournalNote,{journalDate:"2026-10-21",source:{...source,href}})).rejects.toThrow();
  });
  test("source metadata alone does not attach a note to verses and summaries omit full bodies",async()=>{
    const {alice}=await setup();
    await alice.mutation(api.insights.createJournalNote,{journalDate:"2026-10-21",source:{...source,verseStart:3,verseEnd:5}});
    const markers=await alice.query(api.insights.listMyScriptureRefsForChapter,{volume:"bookofmormon",book:"1-nephi",chapter:2});
    expect(markers).toEqual([]);
    expect((await alice.query(api.insights.listMyDrafts,{}))[0]).not.toHaveProperty("markdown_body");
  });
  test("verse markers follow saved backlinks rather than retained scripture blocks", async () => {
    const { alice, bob } = await setup();
    const chapter = { volume: "oldtestament", book: "jeremiah", chapter: 31 };
    const { id } = await alice.mutation(api.insights.createJournalNote, {
      journalDate: "2026-10-21",
      source: { kind: "scripture", label: "Jeremiah 31", href: "/browse/oldtestament/jeremiah/31", ...chapter },
    });
    await alice.mutation(api.insights.appendScriptureBlock, {
      draftId: id, ...chapter, verseStart: 5, verseEnd: 7,
      reference: "Jeremiah 31:5–7", text: "Selected words",
    });
    const before = (await alice.query(api.insights.getDraft, { draftId: id }))!;
    expect(before.markdown_body).toContain("[Jeremiah 31:5–7](</browse/oldtestament/jeremiah/31#v-5>)");
    expect(await alice.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([
      expect.objectContaining({ draftId: id, verseStart: 5, verseEnd: 7 }),
    ]);
    await alice.mutation(api.insights.saveJournalNote, {
      draftId: id, markdownBody: "The quote was removed. Only my thoughts remain.", expectedRevision: before.markdown_revision,
    });
    expect(await alice.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([]);
    const saved = (await alice.query(api.insights.getDraft, { draftId: id }))!;
    await alice.mutation(api.insights.saveJournalNote, {
      draftId: id, markdownBody: "[Jeremiah 31:9](</browse/oldtestament/jeremiah/31#v-9>)", expectedRevision: saved.markdown_revision,
    });
    expect(await alice.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([
      expect.objectContaining({ draftId: id, verseStart: 9, verseEnd: 9 }),
    ]);
    expect(await bob.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([]);
  });
  test("verse coordinates alone do not supply a note marker without a verse backlink", async () => {
    const { alice } = await setup();
    await alice.mutation(api.insights.createJournalNote, {
      journalDate: "2026-10-21", source: { ...source, verseStart: 3, verseEnd: 5, href: "/browse/bookofmormon/1-nephi/2" },
    });
    expect(await alice.query(api.insights.listMyScriptureRefsForChapter, {
      volume: "bookofmormon", book: "1-nephi", chapter: 2,
    })).toEqual([]);
  });
  test("projects legacy blocks and preserves them as recovery data after editing",async()=>{
    const {alice,t}=await setup();
    const {id}=await alice.mutation(api.insights.createDraft,{title:"Old note"});
    await alice.mutation(api.insights.addBlock,{draftId:id,type:"text",text:"My existing note"});
    const oldBlocks=await t.run(ctx=>ctx.db.query("insightDraftBlocks").withIndex("by_draft",q=>q.eq("draftId",id)).collect());
    const before=(await alice.query(api.insights.getDraft,{draftId:id}))!;
    expect(before.markdown_body).toContain("My existing note");
    await alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"## Revised\nPreserved original",expectedRevision:before.markdown_revision});
    expect(await t.run(ctx=>ctx.db.query("insightDraftBlocks").withIndex("by_draft",q=>q.eq("draftId",id)).collect())).toEqual(oldBlocks);
  });
  test("shares and publishes canonical text without stale block contents",async()=>{
    const {alice,bob,t}=await setup();
    const {id}=await alice.mutation(api.insights.createDraft,{title:"Legacy",visibility:"public"});
    await alice.mutation(api.insights.addBlock,{draftId:id,type:"text",text:"old sensitive snapshot"});
    const old=(await alice.query(api.insights.getDraft,{draftId:id}))!;
    await alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"# Current\nVisible body",expectedRevision:old.markdown_revision});
    const shared=(await bob.query(api.insights.getSharedDraft,{draftId:id}))!;
    expect(shared.blocks.map((b)=>b.text).join("\n")).toBe("# Current\nVisible body");
    await expect(alice.mutation(api.insights.updateBlock,{blockId:old.blocks[0].id,text:"edit stale block"})).rejects.toThrow();
    await alice.mutation(api.insights.publishDraft,{draftId:id});
    const published=await t.run(ctx=>ctx.db.query("publishedInsightBlocks").collect());
    expect(published.map(b=>b.text).join("\n")).toBe("# Current\nVisible body");
    await expect(alice.mutation(api.insights.saveJournalNote,{draftId:id,markdownBody:"no",expectedRevision:old.markdown_revision+1})).rejects.toThrow();
  });
  test("includes own legacy annotation notes with exact source while excluding other users and highlight-only records",async()=>{
    const {alice,t}=await setup();
    await t.run(async ctx=>{
      for(const [clerkId,body,verse] of [["alice","Existing annotation",3],["bob","Other user's note",4],["alice","",5]] as const)
        await ctx.db.insert("verseAnnotations",{clerkId,body,volume:"bookofmormon",book:"1-nephi",chapter:2,verse,visibility:"private",createdAt:Date.UTC(2026,9,20),updatedAt:Date.UTC(2026,9,21)});
    });
    const rows=await alice.query(api.insights.listMyJournal,{});
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).toContain("Existing annotation");
    expect(JSON.stringify(rows)).toContain("#v-3");
    expect(JSON.stringify(rows)).not.toContain("Other user's note");
  });
});

describe("reading history",()=>{
  test("logs retries once and isolates owners",async()=>{
    const {alice,bob,t}=await setup();
    const input={source,journalDate:"2026-10-21",requestId:"request-one"};
    await alice.mutation(api.readingProgress.logReading,input);
    await alice.mutation(api.readingProgress.logReading,input);
    expect(await alice.query(api.readingProgress.listMyReadingLog,{})).toHaveLength(1);
    expect(await bob.query(api.readingProgress.listMyReadingLog,{})).toHaveLength(0);
    expect(await t.run(ctx=>ctx.db.query("chapterReads").collect())).toHaveLength(0);
  });
  test("preserves the last legacy reading when rereading without duplicating later history",async()=>{
    const {alice,t}=await setup();const old=Date.UTC(2026,9,5,12);
    await t.run(ctx=>ctx.db.insert("chapterReads",{clerkId:"alice",volume:"bookofmormon",book:"1-nephi",chapter:2,readAt:old}));
    expect((await alice.query(api.readingProgress.listMyReadingLog,{}))[0].origin).toBe("legacy");
    await alice.mutation(api.readingProgress.markChapterRead,{volume:"bookofmormon",book:"1-nephi",chapter:2,journalDate:"2026-10-21",requestId:"reread-legacy"});
    let rows=await alice.query(api.readingProgress.listMyReadingLog,{});expect(rows).toHaveLength(2);expect(rows.some(r=>r.read_at===new Date(old).toISOString())).toBe(true);
    await alice.mutation(api.readingProgress.unmarkChapterRead,{volume:"bookofmormon",book:"1-nephi",chapter:2});
    rows=await alice.query(api.readingProgress.listMyReadingLog,{});expect(rows).toHaveLength(2);
  });
  test("preserves legacy reading history when unmarking a pre-feature completion",async()=>{
    const {alice,t}=await setup();const old=Date.UTC(2026,9,5,12);
    await t.run(ctx=>ctx.db.insert("chapterReads",{clerkId:"alice",volume:"bookofmormon",book:"1-nephi",chapter:3,readAt:old}));
    await alice.mutation(api.readingProgress.unmarkChapterRead,{volume:"bookofmormon",book:"1-nephi",chapter:3});
    const rows=await alice.query(api.readingProgress.listMyReadingLog,{});expect(rows).toHaveLength(1);expect(rows[0].read_at).toBe(new Date(old).toISOString());
    expect(await t.run(ctx=>ctx.db.query("chapterReads").collect())).toHaveLength(0);
  });
  test("keeps legacy completion visible and retains future history on unmark",async()=>{
    const {alice}=await setup();
    await alice.mutation(api.readingProgress.markChapterRead,{volume:"bookofmormon",book:"1-nephi",chapter:2,journalDate:"2026-10-21",requestId:"complete-2"});
    expect(await alice.query(api.readingProgress.listMyReadingLog,{})).toHaveLength(1);
    await alice.mutation(api.readingProgress.unmarkChapterRead,{volume:"bookofmormon",book:"1-nephi",chapter:2});
    expect(await alice.query(api.readingProgress.listMyReadingLog,{})).toHaveLength(1);
  });
});

const chapter = { volume: "bookofmormon", book: "1-nephi", chapter: 2 };

describe("journal and reading history authentication", () => {
  test("a bare JWT subject without a live session is not treated as the owner key", async () => {
    const { t, alice } = await setup();
    const { id } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21", source });
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-10-21", requestId: "bare-1" });
    // The pre-migration test style: a token whose subject equals the legacy owner key, with no session.
    const bare = t.withIdentity({ subject: "alice" });
    expect(await bare.query(api.insights.listMyJournal, {})).toEqual([]);
    expect(await bare.query(api.insights.getDraft, { draftId: id })).toBeNull();
    expect(await bare.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);
    await expect(bare.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21" })).rejects.toThrow(/Unauthorized/);
    await expect(bare.mutation(api.insights.saveJournalNote, { draftId: id, markdownBody: "x", expectedRevision: 0 })).rejects.toThrow(/Unauthorized/);
    await expect(bare.mutation(api.readingProgress.logReading, { source, journalDate: "2026-10-21", requestId: "bare-2" })).rejects.toThrow(/Unauthorized/);
    await expect(bare.mutation(api.readingProgress.markChapterRead, { ...chapter, journalDate: "2026-10-21", requestId: "bare-3" })).rejects.toThrow(/Unauthorized/);
  });

  test("a signed-in Better Auth user with no linked app user owns nothing and cannot write", async () => {
    const { t } = await setup();
    const { as } = await signInAs(t, "carol", "Carol", { linked: false });
    expect(await as.query(api.insights.listMyJournal, {})).toEqual([]);
    expect(await as.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);
    await expect(as.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21" })).rejects.toThrow(/Unauthorized/);
    await expect(as.mutation(api.readingProgress.logReading, { source, journalDate: "2026-10-21", requestId: "carol-1" })).rejects.toThrow(/Unauthorized/);
  });

  test("after sign-out revokes the session, private journal and reading reads go empty; writes fail; content is kept", async () => {
    const { t, alice, aliceSession } = await setup();
    const { id } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21", source });
    const draft = (await alice.query(api.insights.getDraft, { draftId: id }))!;
    await alice.mutation(api.insights.saveJournalNote, { draftId: id, markdownBody: "Kept", expectedRevision: draft.markdown_revision });
    await alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-10-21", requestId: "revoke-1" });
    await alice.mutation(api.readingProgress.markChapterRead, { ...chapter, journalDate: "2026-10-21", requestId: "revoke-2" });
    await alice.mutation(api.readingProgress.setLastPosition, { ...chapter, verse: 3 });
    expect(await alice.query(api.insights.listMyJournal, {})).toHaveLength(1);
    expect(await alice.query(api.readingProgress.listMyReadingLog, {})).toHaveLength(2);

    await aliceSession.revoke();
    for (const caller of [alice, t]) {
      expect(await caller.query(api.insights.listMyJournal, {})).toEqual([]);
      expect(await caller.query(api.insights.listMyDrafts, {})).toEqual([]);
      expect(await caller.query(api.insights.getDraft, { draftId: id })).toBeNull();
      expect(await caller.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([]);
      expect(await caller.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);
      expect(await caller.query(api.readingProgress.getMyProgressForBook, { volume: chapter.volume, book: chapter.book })).toBeNull();
      expect(await caller.query(api.readingProgress.getMyProgressForVolume, { volume: chapter.volume })).toBeNull();
      expect(await caller.query(api.readingProgress.getLastPosition, {})).toBeNull();
    }
    await expect(alice.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21" })).rejects.toThrow(/Unauthorized/);
    await expect(alice.mutation(api.insights.saveJournalNote, { draftId: id, markdownBody: "lost", expectedRevision: draft.markdown_revision + 1 })).rejects.toThrow(/Unauthorized/);
    await expect(alice.mutation(api.readingProgress.logReading, { source, journalDate: "2026-10-21", requestId: "revoke-3" })).rejects.toThrow(/Unauthorized/);
    await expect(alice.mutation(api.readingProgress.markChapterRead, { ...chapter, journalDate: "2026-10-21", requestId: "revoke-4" })).rejects.toThrow(/Unauthorized/);
    await expect(alice.mutation(api.readingProgress.unmarkChapterRead, chapter)).rejects.toThrow(/Unauthorized/);
    await expect(alice.mutation(api.readingProgress.setLastPosition, chapter)).rejects.toThrow(/Unauthorized/);

    expect((await t.run((ctx) => ctx.db.get(id)))?.markdownBody).toBe("Kept");
    expect(await t.run((ctx) => ctx.db.query("readingLogs").collect())).toHaveLength(2);
    expect(await t.run((ctx) => ctx.db.query("chapterReads").collect())).toHaveLength(1);

    // Signing in again (a new live session for the same account) restores the same owner's content.
    const again = t.withIdentity({ subject: aliceSession.authUserId, sessionId: await newSession(t, aliceSession.authUserId) });
    expect(await again.query(api.insights.listMyJournal, {})).toHaveLength(1);
    expect(await again.query(api.readingProgress.listMyReadingLog, {})).toHaveLength(2);
  });

  test("a signed-in user cannot read or change another user's journal or reading history", async () => {
    const { t, alice, bob } = await setup();
    const { id } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-10-21", source });
    await alice.mutation(api.readingProgress.markChapterRead, { ...chapter, journalDate: "2026-10-21", requestId: "shared-request" });
    await alice.mutation(api.readingProgress.setLastPosition, { ...chapter, verse: 3 });

    await expect(bob.query(api.insights.getDraft, { draftId: id })).rejects.toThrow();
    expect(await bob.query(api.insights.getSharedDraft, { draftId: id })).toBeNull();
    await expect(bob.mutation(api.insights.saveJournalNote, { draftId: id, markdownBody: "stolen", expectedRevision: 0 })).rejects.toThrow();
    expect(await bob.query(api.insights.listMyJournal, {})).toEqual([]);
    expect(await bob.query(api.insights.listMyScriptureRefsForChapter, chapter)).toEqual([]);
    expect(await bob.query(api.readingProgress.listMyReadingLog, {})).toEqual([]);
    expect(await bob.query(api.readingProgress.getLastPosition, {})).toBeNull();
    const bobBook = await bob.query(api.readingProgress.getMyProgressForBook, { volume: chapter.volume, book: chapter.book });
    expect(bobBook?.readChapters ?? []).toEqual([]);

    // The same client request id is scoped per owner: Bob's log is his own, not a "duplicate" of Alice's.
    const bobLog = await bob.mutation(api.readingProgress.markChapterRead, { ...chapter, journalDate: "2026-10-21", requestId: "shared-request" });
    expect(bobLog.duplicate).toBe(false);
    // Unmarking is scoped to the caller too.
    await bob.mutation(api.readingProgress.unmarkChapterRead, chapter);
    const reads = await t.run((ctx) => ctx.db.query("chapterReads").collect());
    expect(reads.map((row) => row.clerkId)).toEqual(["alice"]);
    expect((await alice.query(api.readingProgress.listMyReadingLog, {})).filter((row) => row.kind === "log")).toHaveLength(1);
    expect((await t.run((ctx) => ctx.db.get(id)))?.clerkId).toBe("alice");
  });
});

describe("automatic reading logs", () => {
  test("a chapter's automatic key is one per day and chapter, and is recognized on the account and the device", () => {
    const key = autoReadKey("2026-12-04", "bookofmormon", "1nephi", 3);
    expect(key).toBe("auto-read:2026-12-04:bookofmormon:1nephi:3");
    expect(isAutoReading({ request_id: key })).toBe(true);
    expect(isAutoReading({ request_id: null, id: `device-${key}` })).toBe(true);
    expect(isAutoReading({ request_id: "f3b2c1" })).toBe(false);
    expect(isAutoReading({ request_id: null })).toBe(false);
    expect(AUTO_READ_PREFIX).toBe(SERVER_AUTO_READ_PREFIX);
  });
});

describe("finding a verse's note for the selection menu", () => {
  const refs = [
    { draftId: "published", verseStart: 2, verseEnd: 2, status: "published" },
    { draftId: "range", verseStart: 1, verseEnd: 3, status: "draft" },
    { draftId: "later", verseStart: 2, verseEnd: 2, status: "draft" },
  ];

  test("a draft citing a range is found from any verse inside it, the most recent first", () => {
    expect(latestDraftNote(refs, 2)).toBe("range");
    expect(latestDraftNote(refs, 3)).toBe("range");
    expect(latestDraftNote(refs, 4)).toBeNull();
    expect(latestDraftNote(refs, undefined)).toBeNull();
    expect(latestDraftNote([{ draftId: "p", verseStart: 5, verseEnd: 5, status: "published" }], 5)).toBeNull();
  });
});

describe("automatic readings in the journal", () => {
  const chapterSource = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };
  const reading = (id: string, automatic: boolean, date = "2026-12-04"): JournalEntry => ({
    kind: "reading", id, journal_date: date, source: chapterSource, read_at: `${date}T10:00:00Z`, automatic,
  });

  test("an automatic reading is dropped only when a manual reading of the same passage that day exists", () => {
    const manual = reading("manual", false);
    const auto = reading("auto", true);
    const otherDay = reading("auto-tomorrow", true, "2026-12-05");
    expect(withoutRedundantAutoReadings([manual, auto, otherDay]).map((entry) => entry.id)).toEqual(["manual", "auto-tomorrow"]);
    expect(withoutRedundantAutoReadings([auto]).map((entry) => entry.id)).toEqual(["auto"]);
  });

  test("a manual reading linking a translation still matches the automatic reading of that chapter", () => {
    const manual = { ...reading("manual", false), source: { ...chapterSource, href: "/browse/bookofmormon/1-nephi/3?translation=kjv" } };
    expect(withoutRedundantAutoReadings([reading("auto", true), manual]).map((entry) => entry.id)).toEqual(["manual"]);
  });

  test("a device's automatic entry counts as automatic, and a manual entry of a verse range is kept beside it", () => {
    const deviceAuto: JournalEntry = {
      kind: "note", id: "device-auto-read:2026-12-04:bookofmormon:1nephi:3", title: "", status: "draft", journal_date: "2026-12-04",
      source: chapterSource, excerpt: null, has_reflection: false, markdown_revision: 0, reading_at: "2026-12-04T10:00:00Z",
      markdown_canonical: true, read_only: false, author_label: "You", created_at: "2026-12-04T10:00:00Z", updated_at: "2026-12-04T10:00:00Z",
    };
    const verses = { ...reading("verses", false), source: { ...chapterSource, label: "1 Nephi 3:7", href: "/browse/bookofmormon/1nephi/3#v-7", verseStart: 7, verseEnd: 7 } };
    expect(withoutRedundantAutoReadings([deviceAuto, verses]).map((entry) => entry.id)).toEqual([deviceAuto.id, "verses"]);
    expect(withoutRedundantAutoReadings([deviceAuto, reading("manual", false)]).map((entry) => entry.id)).toEqual(["manual"]);
  });

  test("an automatic entry edited to another passage or day is no longer automatic", () => {
    const base = {
      kind: "note" as const, title: "", status: "draft" as const, excerpt: null, has_reflection: false, markdown_revision: 1,
      reading_at: "2026-12-04T10:00:00Z", markdown_canonical: true, read_only: false as const, author_label: "You",
      created_at: "2026-12-04T10:00:00Z", updated_at: "2026-12-04T10:00:00Z", id: "device-auto-read:2026-12-04:bookofmormon:1nephi:3",
    };
    const verse = { ...chapterSource, label: "1 Nephi 3:7", href: "/browse/bookofmormon/1nephi/3#v-7", verseStart: 7, verseEnd: 7 };
    const narrowed: JournalEntry = { ...base, journal_date: "2026-12-04", source: verse };
    const manualVerse = { ...reading("manual-verse", false), source: verse };
    expect(withoutRedundantAutoReadings([narrowed, manualVerse]).map((entry) => entry.id)).toEqual([narrowed.id, "manual-verse"]);
    const moved: JournalEntry = { ...base, journal_date: "2026-12-05", source: chapterSource };
    expect(withoutRedundantAutoReadings([moved, reading("manual", false, "2026-12-05")]).map((entry) => entry.id)).toEqual([moved.id, "manual"]);
    expect(isUnchangedAutoReading({ ...base, journal_date: "2026-12-04", source: chapterSource })).toBe(true);
  });

  test("a reflection written on an automatic entry is never hidden, and an opened automatic reading still yields to a manual one", () => {
    const base = {
      kind: "note" as const, title: "", status: "draft" as const, journal_date: "2026-12-04", source: chapterSource,
      markdown_revision: 1, reading_at: "2026-12-04T10:00:00Z", markdown_canonical: true, read_only: false as const,
      author_label: "You", created_at: "2026-12-04T10:00:00Z", updated_at: "2026-12-04T10:00:00Z",
    };
    const written: JournalEntry = { ...base, id: "device-auto-read:2026-12-04:bookofmormon:1nephi:3", excerpt: "A thought", has_reflection: true };
    const opened: JournalEntry = { ...base, id: "k1", excerpt: null, has_reflection: false, automatic: true };
    const manual = reading("manual", false);
    expect(withoutRedundantAutoReadings([written, manual]).map((entry) => entry.id)).toEqual([written.id, "manual"]);
    expect(withoutRedundantAutoReadings([opened, manual]).map((entry) => entry.id)).toEqual(["manual"]);
  });
});
