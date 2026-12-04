import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { DeviceStudyStore } from "../src/features/notes/deviceStudy";
import { newBackend, signInAs } from "./convexAuthHarness";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function newStore() {
  const port = storage();
  return new DeviceStudyStore(() => port);
}

describe("device folders", () => {
  test("create, rename, nest, file and delete folders for a signed-out reader", () => {
    const store = newStore();
    const { id: lessons } = store.createFolder("  Lesson   prep ");
    const { id: sunday } = store.createFolder("Sunday School", lessons);
    expect(() => store.createFolder("lesson PREP")).toThrow("already exists");
    expect(() => store.createFolder("   ")).toThrow("name");
    expect(() => store.createFolder("x".repeat(121))).toThrow("too long");
    expect(() => store.createFolder("Orphan", "missing")).toThrow("Folder not found");

    store.renameFolder(sunday, "Gospel Doctrine");
    expect(() => store.renameFolder(sunday, "lesson prep")).toThrow("already exists");
    expect(() => store.moveFolder(lessons, sunday)).toThrow("inside itself");

    const { id: noteId } = store.createNote({ markdownBody: "# Prep" });
    store.assignNoteFolder(noteId, sunday);
    expect(() => store.assignNoteFolder(noteId, "missing")).toThrow("Folder not found");
    expect(store.getSnapshot().notes[0].folder_id).toBe(sunday);

    store.deleteFolder(lessons);
    const data = store.getSnapshot();
    expect(data.folders?.map((folder) => [folder.name, folder.parent_id])).toEqual([["Gospel Doctrine", null]]);
    expect(data.notes[0].folder_id).toBe(sunday);

    store.deleteFolder(sunday);
    expect(store.getSnapshot().notes[0].folder_id).toBeNull();
  });

  test("signing in carries folders and filings into the account", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const store = newStore();
    const { id: lessons } = store.createFolder("Lesson prep");
    const { id: sunday } = store.createFolder("Sunday School", lessons);
    store.createFolder("Empty");
    const { id: filed } = store.createNote({ markdownBody: "# Filed", journalDate: "2026-12-01" });
    const { id: loose } = store.createNote({ markdownBody: "# Loose", journalDate: "2026-12-01" });
    store.assignNoteFolder(filed, sunday);

    store.claim("alice");
    expect(store.folderImportPlan("bob")).toBeNull();
    const ids = new Map<string, string>();
    for (const row of store.getSnapshot().notes) {
      const { id } = await alice.mutation(api.insights.importDeviceNote, {
        deviceId: row.id,
        expectedOwner: "alice",
        markdownBody: row.markdown_body ?? "",
        journalDate: row.journal_date!,
        createdAt: Date.parse(row.created_at),
        updatedAt: Date.parse(row.updated_at),
      });
      ids.set(row.id, String(id));
      store.acknowledgeNote(row.id, "alice", String(id));
    }
    const plan = store.folderImportPlan("alice");
    expect(plan).toEqual({
      folderNames: ["Lesson prep", "Sunday School", "Empty"],
      parentMap: { "Sunday School": "Lesson prep" },
      noteFolderMap: { [ids.get(filed)!]: "Sunday School" },
    });
    await alice.mutation(api.noteFolders.importLocalFolders, plan!);
    store.acknowledgeFolders("alice");
    expect(store.folderImportPlan("alice")).toBeNull();
    expect(store.getSnapshot().folders).toEqual([]);

    const workspace = await alice.query(api.noteFolders.getWorkspace, {});
    const byName = new Map(workspace.folders.map((folder) => [folder.name, folder]));
    expect(byName.get("Sunday School")?.parent_folder_id).toBe(byName.get("Lesson prep")?.id);
    expect(workspace.assignments).toEqual([{ draft_id: ids.get(filed), folder_id: byName.get("Sunday School")?.id }]);
    expect(ids.has(loose)).toBe(true);
  });
});

describe("note link index query", () => {
  test("returns only the signed-in owner's notes, with verses, links and tags", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const { id } = await alice.mutation(api.insights.createJournalNote, {
      journalDate: "2026-12-01",
      source: { kind: "scripture", label: "John 1", href: "/browse/newtestament/john/1", volume: "newtestament", book: "john", chapter: 1 },
    });
    await alice.mutation(api.insights.saveJournalNote, {
      draftId: id,
      markdownBody: "# Light\n\nSee [[Covenants]] and [Moroni 7:16](/browse/bookofmormon/moroni/7#v-16). #Faith",
      expectedRevision: 0,
    });
    await bob.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });

    expect(await t.query(api.noteLibrary.listMyNoteIndex, {})).toEqual([]);
    const rows = await alice.query(api.noteLibrary.listMyNoteIndex, {});
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(id);
    expect(rows[0].links).toEqual(["Covenants"]);
    expect(rows[0].tags).toEqual(["faith"]);
    expect(rows[0].verses.map((row) => [row.book, row.chapter, row.verseStart])).toEqual([
      ["john", 1, null],
      ["moroni", 7, 16],
    ]);
    expect(await bob.query(api.noteLibrary.listMyNoteIndex, {})).toHaveLength(1);
  });

  test("indexes older block notes through their Markdown projection", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id } = await alice.mutation(api.insights.createDraft, { title: "Old note" });
    await alice.mutation(api.insights.addBlock, { draftId: id, type: "text", text: "Linked to [[Hope]] #legacy" });
    const rows = await alice.query(api.noteLibrary.listMyNoteIndex, {});
    expect(rows.find((row) => row.id === id)).toMatchObject({ links: ["Hope"], tags: ["legacy"] });
  });
});
