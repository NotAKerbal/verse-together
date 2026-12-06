import { describe, expect, test } from "vitest";
import { DeviceStudyStore, guideRowImport, verseRowImport, annotationImport, deviceJournal, guideHighlightImport, guideNoteImport, guideNoteSource, untouchedAutoReading, verseCopyAnchor, verseNoteImport, verseNotePending, deviceNoteImport, claimableBy } from "../src/features/notes/deviceStudy";
import { newBackend, signInAs } from "./convexAuthHarness";
import { api } from "../convex/_generated/api";

const source = {
  kind: "scripture" as const,
  label: "1 Nephi 1",
  href: "/browse/bookofmormon/1nephi/1",
  volume: "bookofmormon",
  book: "1nephi",
  chapter: 1,
};
/** The guest's own rows on one chapter, by verse (as the reader shows them). */
function guestVerses(store: DeviceStudyStore, chapter: number) {
  const out: Record<number, ReturnType<DeviceStudyStore["getSnapshot"]>["annotations"]> = {};
  for (const row of store.getSnapshot().annotations) {
    if (row.owner !== null || row.volume !== "dnc" || row.book !== "sections" || row.chapter !== chapter) continue;
    (out[row.verse] ??= []).push(row);
  }
  return out;
}
function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("device study persistence", () => {
  test("saves guest goals across reloads and tabs without modifying notes or reading", () => {
    const disk = storage();
    const first = new DeviceStudyStore(() => disk);
    first.createNote({ markdownBody: "Keep this thought", source, logReading: true });
    const notes = first.getSnapshot().notes;
    first.saveJournalGoals({ studyDays: 6, reflections: 4 });
    const reopened = new DeviceStudyStore(() => disk);
    reopened.refresh();
    expect(reopened.getSnapshot().journalGoals).toEqual({ studyDays: 6, reflections: 4 });
    expect(reopened.getSnapshot().notes).toEqual(notes);
    reopened.saveJournalGoals({ studyDays: 2, reflections: 1 });
    first.refresh();
    expect(first.getSnapshot().journalGoals).toEqual({ studyDays: 2, reflections: 1 });
    expect(first.getSnapshot().notes).toEqual(notes);
    expect(() => first.saveJournalGoals({ studyDays: 8, reflections: 1 })).toThrow();
    expect(first.getSnapshot().journalGoals).toEqual({ studyDays: 2, reflections: 1 });
  });

  test("goal storage failure retains the previous targets and existing notes", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.createNote({ markdownBody: "Keep this" });
    store.saveJournalGoals({ studyDays: 5, reflections: 3 });
    const before = store.getSnapshot();
    disk.setItem = () => { throw new Error("QuotaExceededError"); };
    expect(() => store.saveJournalGoals({ studyDays: 7, reflections: 5 })).toThrow("QuotaExceededError");
    expect(store.getSnapshot()).toBe(before);
  });

  test("creates, edits and reopens one note with its reading, then removes both", () => {
    const disk = storage();
    const first = new DeviceStudyStore(() => disk);
    const { id } = first.createNote({
      requestId: "one",
      markdownBody: "Original",
      source,
      journalDate: "2026-10-24",
      logReading: true,
    });
    expect(first.createNote({ requestId: "one", markdownBody: "Duplicate" }).id).toBe(id);
    first.saveNote(id, "# Saved thought\n\nExact text  \n", 0);
    const reopened = new DeviceStudyStore(() => disk);
    reopened.refresh();
    expect(reopened.getSnapshot().notes).toHaveLength(1);
    expect(deviceJournal(reopened.getSnapshot())[0]).toMatchObject({
      title: "Saved thought",
      source,
      journal_date: "2026-10-24",
      markdown_revision: 1,
      reading_at: expect.any(String),
    });
    expect(reopened.getSnapshot().notes[0].markdown_body).toBe("# Saved thought\n\nExact text  \n");
    expect(() => first.saveNote(id, "Stale tab", 0)).toThrow("changed somewhere else");
    reopened.setReading(id, { source, journalDate: "2026-10-23" });
    reopened.remove("notes", id);
    first.refresh();
    expect(deviceJournal(first.getSnapshot())).toEqual([]);
  });

  test("refuses success when storage is full and preserves unreadable data", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.createNote({ markdownBody: "Keep me" });
    const before = store.getSnapshot();
    disk.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    expect(() => store.createNote({ markdownBody: "Can't save" })).toThrow("QuotaExceededError");
    expect(store.getSnapshot()).toBe(before);
    const corrupt = {
      getItem: () => "not JSON",
      setItem: () => {
        throw new Error("must never overwrite");
      },
    };
    expect(() => new DeviceStudyStore(() => corrupt).createNote({ markdownBody: "new" })).toThrow();
  });

  test("annotations and guide highlights persist across reload and are editable/deletable", () => {
    const disk = storage();
    const first = new DeviceStudyStore(() => disk);
    first.saveAnnotation(
      { volume: "doctrineandcovenants", book: "sections", chapter: 1, verse: 3 },
      "A verse note",
      { highlightColor: "yellow" },
    );
    first.saveHighlight({
      guide: "2026-10-19",
      part: "reader",
      startBlock: "p-1",
      startOffset: 0,
      endBlock: "p-1",
      endOffset: 4,
      exact: "Text",
      prefix: "",
      suffix: "",
      highlightColor: "green",
    });
    const reopened = new DeviceStudyStore(() => disk);
    reopened.refresh();
    expect(reopened.getSnapshot().annotations[0]).toMatchObject({
      volume: "dnc",
      body: "A verse note",
      highlight_color: "yellow",
    });
    const highlight = reopened.getSnapshot().highlights[0];
    reopened.saveHighlight({ ...highlight, highlightColor: "blue" });
    expect(reopened.getSnapshot().highlights).toHaveLength(1);
    expect(reopened.getSnapshot().highlights[0].highlightColor).toBe("blue");
    reopened.remove("annotations", reopened.getSnapshot().annotations[0].id);
    reopened.remove("highlights", highlight.id);
    expect(reopened.getSnapshot().annotations).toEqual([]);
    expect(reopened.getSnapshot().highlights).toEqual([]);
  });

  test("guest marks: red highlights, colored underlines, and quick marks persist without touching notes", () => {
    const disk = storage();
    const first = new DeviceStudyStore(() => disk);
    const chapter = { volume: "doctrineandcovenants", book: "sections", chapter: 4 };
    first.saveAnnotation({ ...chapter, verse: 2 }, "Keep this", { highlightColor: "red", underlineColor: "blue" });
    first.saveAnnotation({ ...chapter, verse: 5 }, "", { underlineColor: "purple" });
    expect(() => first.saveAnnotation({ ...chapter, verse: 6 }, " ", {})).toThrow();
    // A quick mark on verses with and without rows: the note stays, the other mark stays, a new row is mark-only.
    first.setVerseMarks(chapter, [2, 3, 3], { underlineColor: "green" });
    first.setVerseMarks(chapter, [3], { highlightColor: "pink" });
    const reopened = new DeviceStudyStore(() => disk);
    reopened.refresh();
    const byVerse = guestVerses(reopened, 4);
    expect(byVerse[2]).toEqual([
      expect.objectContaining({ body: "Keep this", highlight_color: "red", underline: true, underline_color: "green" }),
    ]);
    expect(byVerse[3]).toEqual([
      expect.objectContaining({ body: "", highlight_color: "pink", underline: true, underline_color: "green" }),
    ]);
    expect(byVerse[5]).toEqual([expect.objectContaining({ body: "", highlight_color: null, underline_color: "purple" })]);
    // Removing every mark keeps a verse with a note and drops a mark-only verse.
    reopened.setVerseMarks(chapter, [2, 3], { underline: false });
    reopened.setVerseMarks(chapter, [2, 3], { highlightColor: null });
    const after = guestVerses(reopened, 4);
    expect(after[2]).toEqual([
      expect.objectContaining({ body: "Keep this", highlight_color: null, underline: false, underline_color: null }),
    ]);
    expect(after[3]).toBeUndefined();
    expect(() => reopened.setVerseMarks(chapter, [], { highlightColor: "red" })).toThrow();
    expect(() => reopened.setVerseMarks(chapter, [1], {})).toThrow();
    // A claimed row awaiting import is not the guest's to change.
    reopened.claim("alice");
    reopened.setVerseMarks(chapter, [5], { underline: false });
    expect(reopened.getSnapshot().annotations.find((row) => row.verse === 5)).toMatchObject({
      owner: "alice",
      underline_color: "purple",
    });
  });

  test("claims local records for one account before sync and retains them until acknowledgement", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const { id } = store.createNote({ markdownBody: "Private" });
    store.claim("alice");
    store.claim("bob");
    store.acknowledge("notes", id, "bob");
    expect(store.getSnapshot().notes[0].owner).toBe("alice");
    expect(deviceJournal(store.getSnapshot())).toEqual([]);
    store.acknowledge("notes", id, "alice");
    expect(store.getSnapshot().notes).toEqual([]);
  });
});

describe("device imports", () => {
  test("imports note and reading once with original dates; retries cannot overwrite or resurrect account notes", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const input = {
      deviceId: "device-note-one",
      expectedOwner: "alice",
      markdownBody: "Local thought",
      source,
      journalDate: "2026-10-24",
      createdAt: 1700000000000,
      updatedAt: 1700000000100,
      readingAt: 1700000000000,
    };
    await expect(t.mutation(api.insights.importDeviceNote, input)).rejects.toThrow();
    await expect(bob.mutation(api.insights.importDeviceNote, input)).rejects.toThrow("account changed");
    const result = await alice.mutation(api.insights.importDeviceNote, input);
    expect(await alice.mutation(api.insights.importDeviceNote, input)).toEqual(result);
    expect(await alice.query(api.insights.listMyJournal, {})).toHaveLength(1);
    const readings = await alice.query(api.readingProgress.listMyReadingLog, {});
    expect(readings).toHaveLength(1);
    expect(readings[0].read_at).toBe(new Date(input.readingAt).toISOString());
    const note = (await alice.query(api.insights.getDraft, { draftId: result.id }))!;
    expect(note.created_at).toBe(new Date(input.createdAt).toISOString());
    await alice.mutation(api.insights.saveJournalNote, {
      draftId: result.id,
      markdownBody: "Account edit",
      expectedRevision: 0,
    });
    await alice.mutation(api.insights.importDeviceNote, input);
    expect((await alice.query(api.insights.getDraft, { draftId: result.id }))!.markdown_body).toBe("Account edit");
    await alice.mutation(api.insights.deleteDraft, { draftId: result.id });
    await alice.mutation(api.insights.importDeviceNote, input);
    expect(await alice.query(api.insights.listMyJournal, {})).toHaveLength(0);
  });

  test("merges imported verse text once, preserves an existing account highlight and binds import to its owner", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const target = { volume: "bookofmormon", book: "1nephi", chapter: 1, verse: 1 };
    await alice.mutation(api.annotations.upsertVerseAnnotation, {
      ...target,
      body: "Account note",
      highlightColor: "blue",
    });
    const input = {
      ...target,
      body: "Device note",
      highlightColor: "yellow" as const,
      deviceImportId: "device-verse-one",
      deviceImportOwner: "alice",
    };
    await expect(bob.mutation(api.annotations.upsertVerseAnnotation, input)).rejects.toThrow("account changed");
    await alice.mutation(api.annotations.upsertVerseAnnotation, input);
    await alice.mutation(api.annotations.upsertVerseAnnotation, input);
    const rows = (
      await alice.query(api.annotations.getChapterAnnotations, { volume: target.volume, book: target.book, chapter: 1 })
    ).by_verse[1];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: "Account note\n\nDevice note", highlight_color: "blue" });
  });

  test("imports guest highlights and colored underlines, keeping marks the account already has", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const chapter = { volume: "bookofmormon", book: "alma", chapter: 32 };
    await alice.mutation(api.annotations.upsertVerseAnnotation, { ...chapter, verse: 21, body: "Faith", highlightColor: "blue" });
    await alice.mutation(api.annotations.setVerseMarks, { ...chapter, verses: [27], underlineColor: "yellow" });
    const disk = storage();
    const device = new DeviceStudyStore(() => disk);
    device.setVerseMarks(chapter, [21, 27, 28], { highlightColor: "red" });
    device.setVerseMarks(chapter, [21, 27, 28], { underlineColor: "purple" });
    device.saveAnnotation({ ...chapter, verse: 30 }, "Note only", {});
    // A row saved before guest underlines existed has no underline fields at all.
    const legacy = { ...device.getSnapshot().annotations.find((row) => row.verse === 30)!, id: "device-legacy", verse: 31 };
    delete (legacy as { underline?: boolean }).underline;
    delete (legacy as { underline_color?: unknown }).underline_color;
    device.claim("alice");
    for (const row of [...device.getSnapshot().annotations, { ...legacy, owner: "alice" }]) {
      const note = verseNoteImport(row);
      if (note) {
        await alice.mutation(api.insights.importDeviceNote, { ...note, expectedOwner: "alice" });
        await alice.mutation(api.insights.importDeviceNote, { ...note, expectedOwner: "alice" });
      }
      const args = annotationImport(row, "alice", { marksOnly: true });
      if (args.body || args.highlightColor || args.underlineColor || args.textMarks?.length) {
        await alice.mutation(api.annotations.upsertVerseAnnotation, args);
        await alice.mutation(api.annotations.upsertVerseAnnotation, args);
      }
      device.acknowledge("annotations", row.id, "alice");
    }
    expect(device.getSnapshot().annotations).toEqual([]);
    const byVerse = (await alice.query(api.annotations.getChapterAnnotations, chapter)).by_verse;
    for (const verse of [21, 27, 28]) expect(byVerse[verse]).toHaveLength(1);
    // Existing account highlight kept; the device's underline added.
    expect(byVerse[21][0]).toMatchObject({ body: "Faith", highlight_color: "blue", underline: true, underline_color: "purple" });
    // Existing account underline kept; the device's highlight added.
    expect(byVerse[27][0]).toMatchObject({ body: "", highlight_color: "red", underline: true, underline_color: "yellow" });
    // New verse: both guest marks, nothing dropped.
    expect(byVerse[28][0]).toMatchObject({ body: "", highlight_color: "red", underline: true, underline_color: "purple" });
    expect(byVerse[30]).toBeUndefined();
    expect(byVerse[31]).toBeUndefined();
    const notes = (await alice.query(api.insights.listMyJournal, {})).filter((entry) => entry.kind === "note");
    expect(notes.map((entry) => entry.excerpt)).toEqual([expect.stringContaining("Note only"), expect.stringContaining("Note only")]);
  });

  test("guide imports retry safely and preserve the account's existing color", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const highlight = {
      guide: "2026-10-19",
      part: "reader" as const,
      startBlock: "p-1",
      startOffset: 0,
      endBlock: "p-1",
      endOffset: 4,
      exact: "Text",
      prefix: "",
      suffix: "",
      highlightColor: "blue" as const,
    };
    await alice.mutation(api.annotations.saveGuideHighlight, highlight);
    const imported = {
      ...highlight,
      highlightColor: "yellow" as const,
      deviceImportId: "device-guide-one",
      deviceImportOwner: "alice",
    };
    await alice.mutation(api.annotations.saveGuideHighlight, imported);
    await alice.mutation(api.annotations.saveGuideHighlight, imported);
    expect(await alice.query(api.annotations.getGuideHighlights, { guide: highlight.guide })).toEqual([
      expect.objectContaining({ highlightColor: "blue" }),
    ]);
  });
});

describe("device journal autosave", () => {
  test("updates the same persisted entry and refuses to overwrite another tab's edits", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const input = { requestId: "autosave", markdownBody: "Thoughts", journalDate: "2026-11-01", source, logReading: true };
    const { id } = store.createEntry(input);
    store.createEntry({ ...input, markdownBody: "Thoughts\n\n> Verse" });
    expect(store.getSnapshot().notes).toHaveLength(1);
    const reopened = new DeviceStudyStore(() => disk);
    reopened.refresh();
    expect(reopened.getSnapshot().notes[0]).toMatchObject({ markdown_body: "Thoughts\n\n> Verse", journal_date: input.journalDate });
    reopened.saveNote(id!, "Changed elsewhere", 1);
    expect(() => store.createEntry({ ...input, markdownBody: "More thoughts" })).toThrow();
    expect(store.getSnapshot().notes[0].markdown_body).toBe("Changed elsewhere");
  });

  test("does not recreate an autosaved entry deleted in another tab", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const input = { requestId: "deleted-autosave", markdownBody: "Thoughts", journalDate: "2026-11-01", source, logReading: true };
    const { id } = store.createEntry(input);
    new DeviceStudyStore(() => disk).remove("notes", id!);
    expect(store.createEntry(input)).toEqual({ id: null });
  });
});

describe("device notes move into the journal", () => {
  test("a verse note becomes one journal entry; the original keeps its text and leaves the journal list", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 8 }, "", { highlightColor: "blue" });
    expect(store.migrateVerseNotes()).toBe(1);
    expect(store.migrateVerseNotes()).toBe(0);
    const { notes, annotations } = store.getSnapshot();
    expect(notes).toHaveLength(1);
    expect(notes[0].markdown_body).toBe("[1 Nephi 3:7](</browse/bookofmormon/1nephi/3#v-7>)\n\nGo and do");
    expect(notes[0].source).toMatchObject({ kind: "scripture", chapter: 3, verseStart: 7, verseEnd: 7 });
    expect(notes[0].reading_at).toBeNull();
    const original = annotations.find((row) => row.verse === 7)!;
    expect(original.body).toBe("Go and do");
    expect(store.getSnapshot().noteCopies?.[`verse:${original.id}`]).toEqual({ id: notes[0].id, bodyHash: expect.any(String), contentHash: expect.any(String) });
    expect(JSON.stringify(store.getSnapshot().noteCopies)).not.toContain("Go and do");
    expect(deviceJournal(store.getSnapshot()).map((entry) => entry.kind)).toEqual(["note"]);
  });

  test("a copy kept after an older tab changed its verse note still knows its own verse, and imports with it", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", {});
    store.migrateVerseNotes();
    const [first] = store.getSnapshot().notes;
    store.saveNote(first.id, "My own words", first.markdown_revision ?? 0);
    store.setReading(first.id, { source: { ...source, chapter: 3, label: "1 Nephi 3:12", href: "/browse/bookofmormon/1nephi/3#v-12", verseStart: 12, verseEnd: 12 } as never, journalDate: "2026-01-05" });
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].body = "Changed in an older tab";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.migrateVerseNotes();
    const kept = store.getSnapshot().notes.find((note) => note.id === first.id)!;
    expect(store.getSnapshot().notes).toHaveLength(2);
    expect(verseCopyAnchor(store.getSnapshot(), kept.id)).toEqual({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 });
    expect(deviceNoteImport(kept).verseAnchor).toEqual({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 });
  });

  test("a verse note's copy knows the verse it was written on, and other notes don't", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", {});
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    expect(verseCopyAnchor(store.getSnapshot(), copy.id)).toEqual({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 });
    expect(verseCopyAnchor(store.getSnapshot(), "device-note-other")).toBeUndefined();
  });

  test("a deleted migrated note stays deleted, and a migrated row imports its marks without the note", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const [note] = store.getSnapshot().notes;
    store.remove("notes", note.id);
    expect(store.migrateVerseNotes()).toBe(0);
    expect(store.getSnapshot().notes).toHaveLength(0);
    const row = store.getSnapshot().annotations[0];
    expect(annotationImport(row, "owner", { marksOnly: true })).toMatchObject({ body: "", highlightColor: "yellow" });
    expect(verseNoteImport(row, store.getSnapshot().noteCopies)).toBeNull();
  });

  test("a guide note becomes an entry on the lesson, quoting the passage", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const anchor = {
      guide: "2026-10-19",
      part: "reader" as const,
      startBlock: "p-1",
      startOffset: 0,
      endBlock: "p-1",
      endOffset: 13,
      exact: "He delighteth",
      prefix: "",
      suffix: "",
    };
    store.setGuideAnnotation(anchor, { body: "Mercy first" });
    const lesson = { kind: "guide" as const, label: "Micah 1–7: He Delighteth in Mercy", href: "/come-follow-me/2026-10-19" };
    expect(store.migrateGuideNotes("2026-10-19", lesson)).toBe(1);
    expect(store.migrateGuideNotes("2026-10-19", lesson)).toBe(0);
    const [note] = store.getSnapshot().notes;
    expect(note.markdown_body).toBe("> He delighteth\n\nMercy first");
    expect(note.source).toEqual(lesson);
  });
});

describe("a device's automatic reading on sign-in", () => {
  const requestId = "auto-read:2026-12-04:bookofmormon:1nephi:3";
  const chapterSource = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };

  test("only an untouched automatic reading is imported as that same automatic log", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.createNote({ requestId, journalDate: "2026-12-04", source: chapterSource, logReading: true });
    const note = () => store.getSnapshot().notes[0];
    expect(untouchedAutoReading(note(), requestId)).toBe(true);
    store.setReading(note().id, { source: chapterSource, journalDate: "2026-12-05" });
    expect(untouchedAutoReading(note(), requestId)).toBe(false);
    store.setReading(note().id, { source: { ...chapterSource, href: "/browse/bookofmormon/1nephi/3#v-7", verseStart: 7, verseEnd: 7 }, journalDate: "2026-12-04" });
    expect(untouchedAutoReading(note(), requestId)).toBe(false);
    store.setReading(note().id, { source: chapterSource, journalDate: "2026-12-04" });
    expect(untouchedAutoReading(note(), requestId)).toBe(true);
    store.saveNote(note().id, "A thought", note().markdown_revision!);
    expect(untouchedAutoReading(note(), requestId)).toBe(false);
  });
});

describe("signing in with unmoved verse notes", () => {
  test("rows already claimed by the account are moved into journal entries that keep that owner", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    store.claim("alice");
    expect(store.migrateVerseNotes()).toBe(0);
    expect(store.migrateVerseNotes("alice")).toBe(1);
    const [note] = store.getSnapshot().notes;
    expect(note.owner).toBe("alice");
    expect(annotationImport(store.getSnapshot().annotations[0], "alice", { marksOnly: true })).toMatchObject({ body: "", highlightColor: "yellow" });
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)).toBeNull();
  });
});

describe("signing in with guest guide notes", () => {
  const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };

  test("each guide note becomes its own journal entry before upload, and the span uploads marks only", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "Mercy first", highlightColor: "green" });
    store.setGuideAnnotation({ ...span, guide: "ai-guide-bookofmormon-alma-32" }, { body: "A seed" });
    store.claim("alice");
    expect(store.migrateGuideNotes(null, null, "alice")).toBe(2);
    expect(store.migrateGuideNotes(null, null, "alice")).toBe(0);
    const notes = store.getSnapshot().notes;
    expect(notes.map((note) => note.source)).toEqual(
      expect.arrayContaining([
        { kind: "guide", label: "Come, Follow Me", href: "/come-follow-me/2026-10-19" },
        { kind: "page", label: "Chapter guide", href: "/chapter-guides/bookofmormon/alma/32" },
      ])
    );
    expect(notes.every((note) => note.owner === "alice")).toBe(true);
    const lesson = store.getSnapshot().highlights.find((row) => row.guide === "2026-10-19")!;
    expect(guideHighlightImport(lesson, "alice", { marksOnly: true })).toMatchObject({ body: undefined, highlightColor: "green" });
    expect(guideNoteImport(lesson, store.getSnapshot().noteCopies)).toBeNull();
  });

  test("guide keys it can't place keep their note on the span", () => {
    expect(guideNoteSource("lesson")).toBeNull();
  });
});

describe("deleting a guest's automatic reading", () => {
  test("the same chapter and day isn't logged again after a reload", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const today = new Date().toISOString().slice(0, 10);
    const requestId = `auto-read:${today}:bookofmormon:1nephi:3`;
    const chapterSource = { kind: "scripture" as const, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", volume: "bookofmormon", book: "1nephi", chapter: 3 };
    store.createNote({ requestId, journalDate: today, source: chapterSource, logReading: true });
    store.remove("notes", `device-${requestId}`);
    const reopened = new DeviceStudyStore(() => disk);
    reopened.createNote({ requestId, journalDate: today, source: chapterSource, logReading: true });
    expect(reopened.getSnapshot().notes).toHaveLength(0);
    reopened.createNote({ requestId: `auto-read:${today}:bookofmormon:1nephi:4`, journalDate: today, source: { ...chapterSource, chapter: 4 }, logReading: true });
    expect(reopened.getSnapshot().notes).toHaveLength(1);
  });
});

describe("an older tab editing a note after it moved", () => {
  test("a verse note's new text replaces its untouched copy and is not dropped from the import", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
    store.saveAnnotation(target, "First thought", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].body = "Second thought";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)?.markdownBody).toMatch(/Second thought$/);
    expect(store.migrateVerseNotes()).toBe(1);
    const [note] = store.getSnapshot().notes;
    expect(store.getSnapshot().notes).toHaveLength(1);
    expect(note.markdown_body).toMatch(/Second thought$/);
    expect(annotationImport(store.getSnapshot().annotations[0], "alice", { marksOnly: true }).body).toBe("");
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)).toBeNull();
  });

  test("an untouched copy filed in a folder hands its folder to the copy that replaces it", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
    store.saveAnnotation(target, "First thought", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const { id: folder } = store.createFolder("Faith");
    store.assignNoteFolder(store.getSnapshot().notes[0].id, folder);
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].body = "Second thought";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    expect(store.migrateVerseNotes()).toBe(1);
    const notes = store.getSnapshot().notes;
    expect(notes).toHaveLength(1);
    expect(notes[0].markdown_body).toMatch(/Second thought$/);
    expect(notes[0].folder_id).toBe(folder);
  });

  test("an edited copy is kept and the new text becomes its own note; guide notes behave the same", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const anchor = { guide: "2026-10-19", part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    store.setGuideAnnotation(anchor, { body: "First", highlightColor: "green" });
    store.migrateGuideNotes(null, null);
    const [copy] = store.getSnapshot().notes;
    store.saveNote(copy.id, `${copy.markdown_body}\n\nMine`, copy.markdown_revision!);
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.highlights[0].body = "Second";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    expect(guideNoteImport(store.getSnapshot().highlights[0], store.getSnapshot().noteCopies)?.markdownBody).toMatch(/Second$/);
    expect(store.migrateGuideNotes(null, null)).toBe(1);
    const bodies = store.getSnapshot().notes.map((note) => note.markdown_body?.split("\n\n").pop()).sort();
    expect(bodies).toEqual(["Mine", "Second"]);
    expect(guideHighlightImport(store.getSnapshot().highlights[0], "alice", { marksOnly: true }).body).toBeUndefined();
    expect(guideNoteImport(store.getSnapshot().highlights[0], store.getSnapshot().noteCopies)).toBeNull();
  });
});

describe("the earlier editor replacing a moved verse note", () => {
  test("a whole-row rewrite keeps the copy record, so the new text updates the copy and is still imported", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
    store.saveAnnotation(target, "First thought", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    const { id, owner, volume, book, chapter, verse, visibility, highlight_color, user_id, is_mine, created_at } = raw.annotations[0];
    const legacyWrite = { ...raw, annotations: [{ id, owner, volume, book, chapter, verse, visibility, highlight_color, user_id, is_mine, created_at, body: "Second thought", updated_at: new Date().toISOString() }] };
    disk.setItem("vt_device_study_v1", JSON.stringify(legacyWrite));
    store.refresh();
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)?.markdownBody).toMatch(/Second thought$/);
    store.migrateVerseNotes();
    expect(store.getSnapshot().notes).toHaveLength(1);
    expect(store.getSnapshot().notes[0].markdown_body).toMatch(/Second thought$/);
    expect(annotationImport(store.getSnapshot().annotations[0], "alice", { marksOnly: true }).body).toBe("");
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)).toBeNull();
  });
});

describe("copy records after sync", () => {
  test("acknowledging the source row removes its copy record, so no trace of the note remains", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Private thought", { highlightColor: "yellow" });
    store.setGuideAnnotation({ guide: "2026-10-19", part: "reader", startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 4, exact: "Text", prefix: "", suffix: "" }, { body: "Guide thought", highlightColor: "green" });
    store.migrateVerseNotes();
    store.migrateGuideNotes(null, null);
    store.claim("alice");
    const data = store.getSnapshot();
    for (const note of data.notes) store.acknowledge("notes", note.id, "alice");
    for (const row of data.annotations) store.acknowledge("annotations", row.id, "alice");
    for (const row of data.highlights) store.acknowledge("highlights", row.id, "alice");
    expect(store.getSnapshot().noteCopies).toEqual({});
    expect(disk.getItem("vt_device_study_v1")).not.toMatch(/Private thought|Guide thought/);
  });
});

describe("device notes when storage is nearly full", () => {
  test("a copy that can't be written leaves the note to import as its own journal entry", () => {
    const disk = storage();
    let limit = Infinity;
    const tight = {
      getItem: disk.getItem,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new Error("QuotaExceededError");
        disk.setItem(key, value);
      },
    };
    const store = new DeviceStudyStore(() => tight);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Keep this", { highlightColor: "yellow" });
    limit = disk.getItem("vt_device_study_v1")!.length + 40;
    expect(() => store.migrateVerseNotes()).toThrow();
    store.refresh();
    expect(store.getSnapshot().notes).toHaveLength(0);
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)?.markdownBody).toMatch(/Keep this$/);
    expect(annotationImport(store.getSnapshot().annotations[0], "alice", { marksOnly: true }).body).toBe("");
  });

  test("a guide span removed by an earlier editor leaves no copy record behind", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.setGuideAnnotation({ guide: "2026-10-19", part: "reader", startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 4, exact: "Text", prefix: "", suffix: "" }, { body: "Only a note" });
    store.migrateGuideNotes(null, null);
    expect(Object.keys(store.getSnapshot().noteCopies ?? {})).toHaveLength(1);
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    disk.setItem("vt_device_study_v1", JSON.stringify({ ...raw, highlights: [] }));
    store.refresh();
    store.migrateGuideNotes(null, null);
    expect(store.getSnapshot().noteCopies).toEqual({});
  });
});

describe("signing in with very little storage left", () => {
  test("rows are claimed and released one at a time, so a claim that fits for one row still moves everything", () => {
    const disk = storage();
    let limit = Infinity;
    const tight = {
      getItem: disk.getItem,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new Error("QuotaExceededError");
        disk.setItem(key, value);
      },
    };
    const store = new DeviceStudyStore(() => tight);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "First", { highlightColor: "yellow" });
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 8 }, "Second", { highlightColor: "blue" });
    const owner = "a".repeat(64);
    limit = disk.getItem("vt_device_study_v1")!.length + 100;
    expect(() => store.claim(owner)).toThrow();
    for (const id of store.getSnapshot().annotations.map((row) => row.id)) {
      const row = store.claimOne("annotations", id, owner);
      expect(row?.owner).toBe(owner);
      expect(verseNoteImport(row!, store.getSnapshot().noteCopies)?.markdownBody).toMatch(/(First|Second)$/);
      store.acknowledge("annotations", id, owner);
    }
    expect(store.getSnapshot().annotations).toEqual([]);
  });

  test("a guide note on a key that can't be placed still becomes a journal entry, without a link", () => {
    const row = {
      id: "odd", owner: "alice", guide: "lesson", part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 4,
      exact: "Text", prefix: "", suffix: "", highlightColor: null, underlineColor: null, body: "Keep me", updatedAt: "2026-11-01T10:00:00.000Z",
    };
    const note = guideNoteImport(row as never);
    expect(note).toMatchObject({ markdownBody: "> Text\n\nKeep me", journalDate: "2026-11-01" });
    expect(note?.source).toBeUndefined();
  });

  test("a copied note is never imported a second time at sign-in, and each edit gets its own import id", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Same text", {});
    const before = verseNoteImport(store.getSnapshot().annotations[0])!;
    store.migrateVerseNotes();
    expect(verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)).toBeNull();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0] = { ...raw.annotations[0], body: "Same text", updated_at: "2026-12-05T10:00:00.000Z" };
    disk.setItem("vt_device_study_v1", JSON.stringify({ ...raw, noteCopies: {} }));
    store.refresh();
    expect(verseNoteImport(store.getSnapshot().annotations[0])!.deviceId).not.toBe(before.deviceId);
  });
});

describe("copies that already left for the account", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
  const editRow = (disk: ReturnType<typeof storage>, body: string) => {
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0] = { ...raw.annotations[0], body };
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
  };

  test("a claimed copy is never rewritten; a later correction becomes its own note", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "First", {});
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    store.claimOne("notes", copy.id, "alice");
    editRow(disk, "Corrected");
    store.refresh();
    store.migrateVerseNotes();
    const notes = store.getSnapshot().notes;
    expect(notes.find((note) => note.id === copy.id)?.markdown_body).toMatch(/First$/);
    const row = store.claimOne("annotations", store.getSnapshot().annotations[0].id, "alice")!;
    expect(verseNoteImport(row, store.getSnapshot().noteCopies)?.markdownBody).toMatch(/Corrected$/);
  });

  test("returning to earlier wording keeps it when the copy was edited separately", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Version A", {});
    store.migrateVerseNotes();
    editRow(disk, "Version B");
    store.refresh();
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    store.saveNote(copy.id, `${copy.markdown_body}\n\nMy own words`, copy.markdown_revision!);
    editRow(disk, "Version A");
    store.refresh();
    store.migrateVerseNotes();
    const bodies = store.getSnapshot().notes.map((note) => note.markdown_body?.split("\n\n").slice(1).join(" | "));
    expect(bodies.sort()).toEqual(["Version A", "Version B | My own words"]);
  });
});

describe("version ids for device copies", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
  const editRow = (disk: ReturnType<typeof storage>, body: string) => {
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0] = { ...raw.annotations[0], body };
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
  };

  test("each copy's id names the wording it holds, so restoring wording before sign-in imports it under its own id", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Version A", {});
    store.migrateVerseNotes();
    const a = store.getSnapshot().notes[0].id;
    editRow(disk, "Version B");
    store.refresh();
    store.migrateVerseNotes();
    const [copyB] = store.getSnapshot().notes;
    expect(store.getSnapshot().notes).toHaveLength(1);
    expect(copyB.id).not.toBe(a);
    editRow(disk, "Version A");
    store.refresh();
    const row = store.getSnapshot().annotations[0];
    const pending = verseNoteImport(row, store.getSnapshot().noteCopies)!;
    expect(pending.deviceId).not.toBe(copyB.id);
    expect(pending.markdownBody).toMatch(/Version A$/);
  });

  test("an id held by another account's copy is never reused for a guest's note", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Same words", {});
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    store.claimOne("notes", copy.id, "alice");
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    disk.setItem("vt_device_study_v1", JSON.stringify({ ...raw, noteCopies: {} }));
    store.refresh();
    const pending = verseNoteImport(store.getSnapshot().annotations[0], store.getSnapshot().noteCopies)!;
    expect(pending.deviceId).not.toBe(copy.id);
  });

  test("a date-shaped guide key that isn't a real date gets no link", () => {
    expect(guideNoteSource("2026-02-30")).toBeNull();
    expect(guideNoteSource("2026-02-23")).toMatchObject({ href: "/come-follow-me/2026-02-23" });
  });
});

describe("round-trip edits around a copy", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
  const editRow = (disk: ReturnType<typeof storage>, body: string, at: string) => {
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0] = { ...raw.annotations[0], body, updated_at: at };
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
  };

  test("reading logged on a copy keeps that copy when the original note changes", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "First", {});
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    store.setReading(copy.id, { source: copy.source!, journalDate: "2026-11-02" });
    editRow(disk, "Second", "2026-12-05T10:00:00.000Z");
    store.refresh();
    store.migrateVerseNotes();
    const kept = store.getSnapshot().notes.find((note) => note.id === copy.id);
    expect(kept).toMatchObject({ journal_date: "2026-11-02" });
    expect(kept?.reading_at).toBeTruthy();
    expect(store.getSnapshot().notes).toHaveLength(2);
  });

  test("restored wording after earlier copies left the device imports under a new id", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Version A", {});
    store.migrateVerseNotes();
    const firstCopy = store.getSnapshot().notes[0].id;
    store.claimOne("notes", firstCopy, "alice");
    store.acknowledge("notes", firstCopy, "alice");
    editRow(disk, "Version A", "2026-12-06T10:00:00.000Z");
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    disk.setItem("vt_device_study_v1", JSON.stringify({ ...raw, noteCopies: {} }));
    store.refresh();
    expect(verseNoteImport(store.getSnapshot().annotations[0])!.deviceId).not.toBe(firstCopy);
  });

  test("a guide key with extra text after the date gets no link", () => {
    expect(guideNoteSource("2026-02-27-extra")).toBeNull();
  });
});

describe("wording that comes back", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
  const editRow = (disk: ReturnType<typeof storage>, body: string) => {
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0] = { ...raw.annotations[0], body };
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
  };

  test("A → B → A → C never deletes the copy of A that holds a reading", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "A", {});
    store.migrateVerseNotes();
    const [copyA] = store.getSnapshot().notes;
    store.setReading(copyA.id, { source: copyA.source!, journalDate: "2026-11-02" });
    for (const body of ["B", "A", "C"]) {
      editRow(disk, body);
      store.refresh();
      store.migrateVerseNotes();
    }
    const kept = store.getSnapshot().notes.find((note) => note.id === copyA.id);
    expect(kept?.reading_at).toBeTruthy();
    expect(kept?.journal_date).toBe("2026-11-02");
  });

  test("every new copy gets a fresh id, even for wording that had a copy before", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "A", {});
    store.migrateVerseNotes();
    const first = store.getSnapshot().notes[0].id;
    for (const body of ["B", "A"]) {
      editRow(disk, body);
      store.refresh();
      store.migrateVerseNotes();
    }
    const ids = store.getSnapshot().notes.map((note) => note.id);
    expect(ids).not.toContain(first);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("claiming a moved note with its verse", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };

  test("claiming the journal copy claims its verse row too, so another account can't take the mark", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const [copy] = store.getSnapshot().notes;
    store.claimOne("notes", copy.id, "alice");
    store.acknowledge("notes", copy.id, "alice");
    const [row] = store.getSnapshot().annotations;
    expect(row.owner).toBe("alice");
    expect(store.claimOne("annotations", row.id, "bob")).toBeNull();
  });

  test("claiming the verse row claims a copy made after the sync began, so another account can't take the note", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    const [row] = store.getSnapshot().annotations;
    new DeviceStudyStore(() => disk).migrateVerseNotes();
    store.claimOne("annotations", row.id, "alice");
    const [copy] = store.getSnapshot().notes;
    expect(copy.owner).toBe("alice");
    expect(store.claimOne("notes", copy.id, "bob")).toBeNull();
  });

  test("a copy whose verse row already belongs to another account isn't claimed", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].owner = "alice";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    const [copy] = store.getSnapshot().notes;
    expect(store.claimOne("notes", copy.id, "bob")).toBeNull();
    expect(store.getSnapshot().notes[0].owner).toBeNull();
    expect(store.claimOne("notes", copy.id, "alice")?.owner).toBe("alice");
  });

  test("reserving for another account leaves a copy whose verse row already belongs to someone else", async () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].owner = "alice";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    await store.reserveAll("bob", () => true);
    const [copy] = store.getSnapshot().notes;
    expect(copy.owner).toBeNull();
    expect(store.claimOne("notes", copy.id, "alice")?.owner).toBe("alice");
    expect(store.claimOne("annotations", store.getSnapshot().annotations[0].id, "alice")?.owner).toBe("alice");
  });

  test("a copy held back for another account's verse row isn't that account's backlog", async () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].owner = "alice";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    const data = store.getSnapshot();
    expect(claimableBy(data, "notes", data.notes[0], "bob")).toBe(false);
    expect(claimableBy(data, "annotations", data.annotations[0], "bob")).toBe(false);
    expect(claimableBy(data, "notes", data.notes[0], "alice")).toBe(true);
  });

  test("a note that imported stays settled in this tab even when the device can't record it", async () => {
    const values = new Map<string, string>();
    let full = false;
    const disk = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new Error("QuotaExceededError");
        values.set(key, value);
      },
    };
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", {});
    store.createNote({ markdownBody: "A thought", source, logReading: false });
    await store.reserveAll("alice", () => true);
    const [row] = store.getSnapshot().annotations;
    const [note] = store.getSnapshot().notes;
    full = true;
    expect(store.recordNoteImport(row.id, "alice", row.body.trim())).toBe(false);
    expect(store.noteImported(store.getSnapshot().annotations[0])).toBe(true);
    store.markUploaded("notes", note);
    expect(store.wasUploaded("notes", store.getSnapshot().notes.find((entry) => entry.id === note.id)!)).toBe(true);
  });

  test("a full device doesn't stop sync when its only unowned rows are held for another account", async () => {
    const values = new Map<string, string>();
    let full = false;
    const disk = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new Error("QuotaExceededError");
        values.set(key, value);
      },
    };
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const raw = JSON.parse(disk.getItem("vt_device_study_v1")!);
    raw.annotations[0].owner = "alice";
    disk.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();
    full = true;
    await expect(store.reserveAll("bob", () => true)).resolves.toBeUndefined();
  });

  test("a verse row whose note imported doesn't import it again or count as pending while its marks retry", async () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    await store.reserveAll("alice", () => true);
    const [row] = store.getSnapshot().annotations;
    expect(verseNotePending(row)).toBe(true);
    expect(verseRowImport(row, "alice").note).not.toBeNull();
    expect(store.recordNoteImport(row.id, "alice", row.body.trim())).toBe(true);
    const [recorded] = store.getSnapshot().annotations;
    expect(verseNotePending(recorded)).toBe(false);
    expect(verseRowImport(recorded, "alice").note).toBeNull();
    expect(verseRowImport(recorded, "alice").annotation.highlightColor).toBe("yellow");
    const edited = { ...recorded, body: "A new thought" };
    expect(verseNotePending(edited)).toBe(true);
    expect(verseRowImport(edited, "alice").note).not.toBeNull();
  });

  test("an older row claimed before this version still counts as pending and keeps its legacy import", () => {
    const store = new DeviceStudyStore(() => storage());
    store.saveAnnotation(target, "Go and do", {});
    const row = { ...store.getSnapshot().annotations[0], owner: "alice" };
    expect(verseNotePending(row)).toBe(true);
    expect(verseRowImport(row, "alice").legacy).toBe(true);
  });

  test("claims from two tabs for different accounts are serialized, so only the first account gets the note", async () => {
    const disk = storage();
    const first = new DeviceStudyStore(() => disk);
    const second = new DeviceStudyStore(() => disk);
    first.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    first.migrateVerseNotes();
    second.refresh();
    const [row] = second.getSnapshot().annotations;
    let held = Promise.resolve();
    const requested: string[] = [];
    const locks = {
      request: async <T,>(name: string, callback: () => T) => {
        requested.push(name);
        const previous = held;
        let release = () => {};
        held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return callback();
        } finally {
          release();
        }
      },
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
    try {
      const [alice, bob] = await Promise.all([first.claimExclusive("annotations", row.id, "alice"), second.claimExclusive("annotations", row.id, "bob")]);
      expect(alice?.owner).toBe("alice");
      expect(bob).toBeNull();
      expect(requested).toEqual(["vt_device_study_claim", "vt_device_study_claim"]);
      first.refresh();
      expect(first.getSnapshot().notes.every((note) => note.owner === "alice")).toBe(true);
    } finally {
      if (original) Object.defineProperty(globalThis, "navigator", original);
      else Reflect.deleteProperty(globalThis, "navigator");
    }
  });

  test("a guide copy and its span are claimed together", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "Mercy first", highlightColor: "green" });
    store.migrateGuideNotes(null, null);
    const [copy] = store.getSnapshot().notes;
    store.claimOne("notes", copy.id, "alice");
    expect(store.getSnapshot().highlights[0].owner).toBe("alice");
  });
});

describe("import helpers used by the mobile copy", () => {
  test("without marksOnly, a verse or guide row still carries its note text", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 8 }, "Note only", {});
    store.migrateVerseNotes();
    const rows = store.getSnapshot().annotations;
    expect(rows.map((row) => annotationImport(row, "alice").body).sort()).toEqual(["Go and do", "Note only"]);
    const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "Mercy first" });
    store.migrateGuideNotes(null, null);
    expect(guideHighlightImport(store.getSnapshot().highlights[0], "alice").body).toBe("Mercy first");
  });
});

describe("guest guide notes that couldn't be copied", () => {
  test("stay readable in the journal until their copy is saved", () => {
    const disk = storage();
    let limit = Infinity;
    const tight = {
      getItem: disk.getItem,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new Error("QuotaExceededError");
        disk.setItem(key, value);
      },
    };
    const store = new DeviceStudyStore(() => tight);
    const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "Mercy first" });
    limit = disk.getItem("vt_device_study_v1")!.length + 40;
    expect(() => store.migrateGuideNotes(null, null)).toThrow();
    store.refresh();
    const listed = deviceJournal(store.getSnapshot()).filter((entry) => entry.kind === "verse_annotation");
    expect(listed).toEqual([
      expect.objectContaining({ origin: "guide", body: "Mercy first\n\n“He delighteth”", source: expect.objectContaining({ href: "/come-follow-me/2026-10-19" }) }),
    ]);
    limit = Infinity;
    store.migrateGuideNotes(null, null);
    expect(deviceJournal(store.getSnapshot()).map((entry) => entry.kind)).toEqual(["note"]);
  });
});

describe("a claim queued across an account change", () => {
  test("claims nothing once the account it was for is no longer signed in", async () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const [row] = store.getSnapshot().annotations;
    expect(await store.claimExclusive("annotations", row.id, "alice", () => false)).toBeNull();
    expect(store.getSnapshot().annotations[0].owner).toBeNull();
    expect(store.getSnapshot().notes[0].owner).toBeNull();
  });
});

describe("guest guide notes whose guide key can't be placed", () => {
  test("still become editable journal entries, without a link", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    const now = new Date().toISOString();
    disk.setItem("vt_device_study_v1", JSON.stringify({ version: 1, notes: [], annotations: [], highlights: [
      { id: "legacy-span", owner: null, guide: "lesson", ...span, highlightColor: null, body: "Old lesson note", updatedAt: now },
    ] }));
    store.refresh();
    expect(store.migrateGuideNotes(null, null)).toBe(1);
    const [note] = store.getSnapshot().notes;
    expect(note.source).toBeNull();
    expect(note.markdown_body).toMatch(/Old lesson note$/);
    expect(deviceJournal(store.getSnapshot()).map((entry) => entry.kind)).toEqual(["note"]);
  });
});

describe("legacy note text that looks like markup", () => {
  test("is kept as plain text in the journal copy, its title and its rendering", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: NoteMarkdown } = await import("../src/features/notes/NoteMarkdown");
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "<faith> & a\\b" });
    store.migrateGuideNotes(null, null);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "<faith> first", {});
    store.migrateVerseNotes();
    const notes = store.getSnapshot().notes;
    for (const note of notes) {
      const html = renderToStaticMarkup(createElement(NoteMarkdown, { markdown: note.markdown_body ?? "" }));
      expect(html).toContain("&lt;faith&gt;");
    }
    expect(notes.find((note) => note.source?.kind === "guide")?.markdown_body).toBe("> He delighteth\n\n\\<faith\\> \\& a\\\\b");
  });
});

describe("rows a sync started before this version", () => {
  const target = { volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 };
  const span = { part: "reader" as const, startBlock: "p-1", startOffset: 0, endBlock: "p-1", endOffset: 13, exact: "He delighteth", prefix: "", suffix: "" };

  test("a row claimed by an earlier version finishes its earlier import with the note, under the same receipt", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    store.setGuideAnnotation({ ...span, guide: "2026-10-19" }, { body: "Mercy first", highlightColor: "green" });
    store.claim("alice");
    const verse = verseRowImport(store.getSnapshot().annotations[0], "alice", store.getSnapshot().noteCopies);
    expect(verse.note).toBeNull();
    expect(verse.annotation).toMatchObject({ deviceImportId: store.getSnapshot().annotations[0].id, body: "Go and do" });
    const guide = guideRowImport(store.getSnapshot().highlights[0], "alice", store.getSnapshot().noteCopies);
    expect(guide.note).toBeNull();
    expect(guide.legacy).toBe(true);
    expect(guide.highlight).toMatchObject({ body: "Mercy first", highlightColor: "green" });
  });

  test("a row this version claims sends its note to the journal and its marks alone", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.saveAnnotation(target, "Go and do", { highlightColor: "yellow" });
    const row = store.claimOne("annotations", store.getSnapshot().annotations[0].id, "alice")!;
    expect(row.journal_import).toBe(true);
    const plan = verseRowImport(row, "alice", store.getSnapshot().noteCopies);
    expect(plan.note?.markdownBody).toMatch(/Go and do$/);
    expect(plan.annotation.body).toBe("");
  });

  test("a guide mark saved under a key the journal can't link still uploads its mark", () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    const now = new Date().toISOString();
    disk.setItem("vt_device_study_v1", JSON.stringify({ version: 1, notes: [], annotations: [], highlights: [
      { id: "odd-day", owner: null, guide: "2026-02-30", ...span, highlightColor: "blue", body: "", updatedAt: now },
    ] }));
    store.refresh();
    const row = store.claimOne("highlights", "odd-day", "alice")!;
    expect(guideRowImport(row, "alice").highlight).toMatchObject({ guide: "2026-02-30", highlightColor: "blue" });
  });
});

describe("legacy note text round-trips as plain text", () => {
  const cases = [
    "<faith>",
    "[reference]: /browse/newtestament/john/1",
    "# not a heading",
    "- not a list",
    "+ not a list",
    "1. not a list",
    "2) not a list",
    "*not emphasis* and a_b_c",
    "`not code`",
    "> not a quote",
    "x & y &amp; z",
    "back\\slash",
    "| a | b |",
    "![not an image](x)",
    "---",
    "Setext",
    "===",
    "[link](http://example.com)",
  ];

  test("every construct renders exactly as typed", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: NoteMarkdown } = await import("../src/features/notes/NoteMarkdown");
    const { legacyNoteText, deriveNoteTitle } = await import("../convex/noteJournal");
    const decode = (html: string) =>
      html
        .replace(/<[^>]+>/g, "\n")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")
        .replace(/&amp;/g, "&");
    for (const text of cases) {
      const html = renderToStaticMarkup(createElement(NoteMarkdown, { markdown: legacyNoteText(text) }));
      expect(html, text).not.toMatch(/<(h\d|ul|ol|li|em|strong|code|blockquote|hr|table|a|img)\b/);
      expect(decode(html).split("\n").map((line) => line.trim()).filter(Boolean).join("\n"), text).toBe(text);
      if (!["---", "==="].includes(text)) expect(deriveNoteTitle(legacyNoteText(text)), text).toBe(text);
    }
    const all = cases.join("\n");
    const html = renderToStaticMarkup(createElement(NoteMarkdown, { markdown: legacyNoteText(all) }));
    expect(decode(html).split("\n").map((line) => line.trim()).filter(Boolean)).toEqual(cases);
  });
});

describe("legacy text edge cases", () => {
  test("an indented line after a blank line stays ordinary text, not a code block", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: NoteMarkdown } = await import("../src/features/notes/NoteMarkdown");
    const { legacyNoteText } = await import("../convex/noteJournal");
    const html = renderToStaticMarkup(createElement(NoteMarkdown, { markdown: legacyNoteText("First line\n\n    *indented thought*\n\tand a tab") }));
    expect(html).not.toMatch(/<(pre|code|em)\b/);
    expect(html).toContain("*indented thought*");
    expect(html).not.toContain("\\*");
  });

  test("titles keep characters from the private-use area as they are", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    expect(deriveNoteTitle("Mark  here ")).toBe("Mark  here ");
    expect(deriveNoteTitle("**Bold** and [a link](/x) with \\*stars\\*")).toBe("Bold and a link with *stars*");
  });
});

describe("titles and legacy text, more edge cases", () => {
  test("adjacent links and runs of backslashes derive the title a reader sees", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    expect(deriveNoteTitle("[John](/john)[Alma](/alma)")).toBe("JohnAlma");
    expect(deriveNoteTitle("a\\\\*b*")).toBe("a\\b");
    expect(deriveNoteTitle("\\\\\\*not emphasis\\*")).toBe("\\*not emphasis*");
    expect(deriveNoteTitle("![alt](/x) and [**bold** link](/y)")).toBe("alt and bold link");
  });

  test("a line of spaces still separates paragraphs", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: NoteMarkdown } = await import("../src/features/notes/NoteMarkdown");
    const { legacyNoteText } = await import("../convex/noteJournal");
    const html = renderToStaticMarkup(createElement(NoteMarkdown, { markdown: legacyNoteText("First\n    \nSecond") }));
    expect(html.match(/<p>/g)).toHaveLength(2);
  });
});

describe("title derivation stays fast and literal", () => {
  test("a long line of brackets whose closers are escaped derives quickly", async () => {
    const { deriveNoteTitle, markdownExcerpt } = await import("../convex/noteJournal");
    const line = "[a\\]".repeat(45_000);
    const started = performance.now();
    deriveNoteTitle(line);
    markdownExcerpt(`Title\n${line}`);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test("inline code keeps its backslashes and brackets, and adjacent links keep their labels", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    expect(deriveNoteTitle("Path `C:\\notes\\[draft\\].md` here")).toBe("Path C:\\notes\\[draft\\].md here");
    expect(deriveNoteTitle("[John](/john)[Alma](/alma)")).toBe("JohnAlma");
    expect(deriveNoteTitle("Unclosed `tick and *em*")).toBe("Unclosed tick and em");
  });
});

describe("code spans that end in a backslash", () => {
  test("keep the backslash in the title, with single and double delimiters", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    expect(deriveNoteTitle("Path `C:\\` here")).toBe("Path C:\\ here");
    expect(deriveNoteTitle("Path ``C:\\`` here")).toBe("Path C:\\ here");
    expect(deriveNoteTitle("Not code \\`x` here")).toBe("Not code `x here");
  });
});

describe("a line padded with spaces", () => {
  test("derives its title quickly, and closing heading marks still drop", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    const started = performance.now();
    expect(deriveNoteTitle(`A${" ".repeat(40_000)}B`).startsWith("A")).toBe(true);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(deriveNoteTitle("## Heading ##")).toBe("Heading");
    expect(deriveNoteTitle("Issue #42")).toBe("Issue #42");
    expect(deriveNoteTitle("C# notes")).toBe("C# notes");
  });
});

describe("code span closers", () => {
  test("only a whole run of backticks closes a span", async () => {
    const { deriveNoteTitle } = await import("../convex/noteJournal");
    expect(deriveNoteTitle("`a\\`` *b*`")).toBe("a\\`` *b*");
  });
});

describe("reserving the device's study at sign-in", () => {
  test("claims every unowned row for the account in one write, and nothing once the account changed", async () => {
    const disk = storage();
    const store = new DeviceStudyStore(() => disk);
    store.createNote({ markdownBody: "First" });
    store.createNote({ markdownBody: "Second" });
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "Go and do", { highlightColor: "yellow" });
    await store.reserveAll("bob", () => false);
    expect(store.getSnapshot().notes.every((note) => note.owner === null)).toBe(true);
    await store.reserveAll("alice", () => true);
    const snapshot = store.getSnapshot();
    expect(snapshot.notes.every((note) => note.owner === "alice")).toBe(true);
    expect(snapshot.annotations[0]).toMatchObject({ owner: "alice", journal_import: true });
    expect(store.claimOne("notes", snapshot.notes[1].id, "bob")).toBeNull();
  });
});
