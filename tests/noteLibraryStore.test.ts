import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { DeviceStudyStore, claimableBy, folderWorkFor } from "../src/features/notes/deviceStudy";
import { limitIndexRows } from "../convex/noteLibrary";
import { newBackend, signInAs } from "./convexAuthHarness";

const ALL = { paginationOpts: { numItems: 25, cursor: null } };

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

  test("signing in carries folders, nesting and filings into the account, with any folder name", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const store = newStore();
    const { id: lessons } = store.createFolder("Éther");
    const { id: budget } = store.createFolder("$Budget", lessons);
    const { id: proto } = store.createFolder("__proto__", budget);
    store.createFolder("Empty");
    const { id: filed } = store.createNote({ markdownBody: "# Filed", journalDate: "2026-12-01" });
    const { id: loose } = store.createNote({ markdownBody: "# Loose", journalDate: "2026-12-01" });
    store.assignNoteFolder(filed, proto);

    store.claim("alice");
    expect(store.folderImportBatch("bob")).toBeNull();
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
    const batch = store.folderImportBatch("alice")!;
    expect(batch.folders.map((folder) => [folder.name, folder.parentName ?? null])).toEqual([
      ["Éther", null],
      ["$Budget", "Éther"],
      ["__proto__", "$Budget"],
      ["Empty", null],
    ]);
    expect(batch.filings).toEqual([{ draftId: ids.get(filed), folderName: "__proto__", folderDeviceId: proto }]);

    await expect(alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "bob", ...batch })).rejects.toThrow(
      "account changed"
    );
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch });
    expect(await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch })).toEqual(handled);
    store.acknowledgeFolderImport("alice", handled);
    expect(store.folderImportBatch("alice")).toBeNull();
    expect(store.getSnapshot().folders).toEqual([]);

    const workspace = await alice.query(api.noteFolders.getWorkspace, {});
    const byName = new Map(workspace.folders.map((folder) => [folder.name, folder]));
    expect(byName.get("$Budget")?.parent_folder_id).toBe(byName.get("Éther")?.id);
    expect(byName.get("__proto__")?.parent_folder_id).toBe(byName.get("$Budget")?.id);
    expect(workspace.assignments).toEqual([{ draft_id: ids.get(filed), folder_id: byName.get("__proto__")?.id }]);
    expect(ids.has(loose)).toBe(true);
  });

  test("nesting survives a parent and child landing in different batches", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const store = newStore();
    const { id: parent } = store.createFolder("Parent");
    for (let index = 0; index < 99; index++) store.createFolder(`Folder ${String(index).padStart(2, "0")}`);
    store.createFolder("Child", parent);
    store.claim("alice");
    const sent: number[] = [];
    await store.importFolders("alice", (batch) => {
      sent.push(batch.folders.length);
      return alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch });
    });
    expect(sent).toEqual([100, 1]);
    const workspace = await alice.query(api.noteFolders.getWorkspace, {});
    const byName = new Map(workspace.folders.map((folder) => [folder.name, folder]));
    expect(byName.get("Child")?.parent_folder_id).toBe(byName.get("Parent")?.id);
    expect(store.folderImportBatch("alice")).toBeNull();
  });

  test("a parent renamed in the account between batches still receives its child", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const store = newStore();
    const { id: parent } = store.createFolder("Parent");
    for (let index = 0; index < 99; index++) store.createFolder(`Folder ${String(index).padStart(2, "0")}`);
    store.createFolder("Child", parent);
    store.claim("alice");
    let renamed = false;
    await store.importFolders("alice", async (batch) => {
      const handled = await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch });
      if (!renamed) {
        renamed = true;
        const parentId = handled.resolved.find((row) => row.name === "Parent")!.folderId;
        await alice.mutation(api.noteFolders.renameFolder, { folderId: parentId, name: "Renamed parent" });
      }
      return handled;
    });
    const workspace = await alice.query(api.noteFolders.getWorkspace, {});
    const byName = new Map(workspace.folders.map((folder) => [folder.name, folder]));
    expect(byName.has("Parent")).toBe(false);
    expect(byName.get("Child")?.parent_folder_id).toBe(byName.get("Renamed parent")?.id);
    expect(store.folderImportBatch("alice")).toBeNull();
  });

  test("an account id from another account is never used for a folder or its parent", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const { id: bobsFolder } = await bob.mutation(api.noteFolders.createFolder, { name: "Bob's" });
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, {
      expectedOwner: "alice",
      folders: [
        { id: "device-a", name: "Mine", parentName: "Bob's", parentAccountId: bobsFolder },
        { id: "device-b", name: "Bob's", accountId: bobsFolder },
      ],
      filings: [],
    });
    expect(handled.folders.sort()).toEqual(["device-a", "device-b"]);
    expect(handled.resolved.map((row) => row.id)).toEqual(["device-a"]);
    const mine = (await alice.query(api.noteFolders.getWorkspace, {})).folders;
    expect(mine.map((folder) => [folder.name, folder.parent_folder_id])).toEqual([["Mine", null]]);
    expect((await bob.query(api.noteFolders.getWorkspace, {})).folders.map((folder) => folder.name)).toEqual(["Bob's"]);
  });

  test("a folder whose parent can't be created stays on the device with its parent", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    await alice.mutation(api.noteFolders.createFolder, { name: "Child" });
    for (let index = 0; index < 199; index++) await alice.mutation(api.noteFolders.createFolder, { name: `Account ${index}` });
    const store = newStore();
    const { id: parent } = store.createFolder("New parent");
    store.createFolder("Child", parent);
    store.claim("alice");
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...store.folderImportBatch("alice")! });
    expect(handled.folders).toEqual([]);
    store.acknowledgeFolderImport("alice", handled);
    expect(store.getSnapshot().folders?.map((folder) => folder.name).sort()).toEqual(["Child", "New parent"]);
    await expect(
      store.importFolders("alice", (batch) => alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch }))
    ).rejects.toThrow("haven't reached the account");
    expect(store.getSnapshot().folders).toHaveLength(2);
  });

  test("a filing keeps its account folder after that folder is renamed", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const store = newStore();
    const { id: folderId } = store.createFolder("Study");
    const { id: noteId } = store.createNote({ markdownBody: "# Filed", journalDate: "2026-12-01" });
    store.assignNoteFolder(noteId, folderId);
    store.claim("alice");
    const row = store.getSnapshot().notes[0];
    const { id: draftId } = await alice.mutation(api.insights.importDeviceNote, {
      deviceId: row.id,
      expectedOwner: "alice",
      markdownBody: row.markdown_body ?? "",
      journalDate: row.journal_date!,
      createdAt: Date.parse(row.created_at),
      updatedAt: Date.parse(row.updated_at),
    });
    store.acknowledgeNote(row.id, "alice", String(draftId));
    const batch = store.folderImportBatch("alice")!;
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch, filings: [] });
    store.acknowledgeFolderImport("alice", handled);
    expect(store.getSnapshot().folders).toEqual([]);
    const accountFolder = handled.resolved[0].folderId;
    await alice.mutation(api.noteFolders.renameFolder, { folderId: accountFolder, name: "Renamed" });

    await store.importFolders("alice", (next) => alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...next }));
    expect((await alice.query(api.noteFolders.getWorkspace, {})).assignments).toEqual([{ draft_id: draftId, folder_id: accountFolder }]);
    expect(store.folderImportBatch("alice")).toBeNull();
  });

  test("a filing follows its own device folder, not another folder with the same name", () => {
    const store = newStore();
    const { id: folderId } = store.createFolder("Study");
    const { id: noteId } = store.createNote({ markdownBody: "# Filed" });
    store.assignNoteFolder(noteId, folderId);
    store.claim("alice");
    store.acknowledgeNote(noteId, "alice", "draft-1");
    store.acknowledgeFolderImport("alice", { folders: [], filings: [], resolved: [{ id: "other-folder", name: "Study", folderId: "wrong" }] });
    expect(store.getSnapshot().folder_imports?.[0].account_folder_id).toBeUndefined();
    store.acknowledgeFolderImport("alice", { folders: [], filings: [], resolved: [{ id: folderId, name: "Study", folderId: "right" }] });
    expect(store.getSnapshot().folder_imports?.[0].account_folder_id).toBe("right");
  });

  test("a lost response can't send a retried filing to a new folder with the old name", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id: draftId } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    const batch = {
      expectedOwner: "alice",
      folders: [{ id: "device-folder-study", name: "Study" }],
      filings: [{ draftId, folderName: "Study", folderDeviceId: "device-folder-study" }],
    };
    const first = await alice.mutation(api.noteFolders.importDeviceFolders, { ...batch, filings: [] });
    const original = first.resolved[0].folderId;
    await alice.mutation(api.noteFolders.renameFolder, { folderId: original, name: "Renamed" });
    const replacement = (await alice.mutation(api.noteFolders.createFolder, { name: "Study" })).id;

    const retry = await alice.mutation(api.noteFolders.importDeviceFolders, batch);
    expect(retry.resolved).toEqual([{ id: "device-folder-study", name: "Study", folderId: original }]);
    expect(retry.filings).toEqual([draftId]);
    const assignments = (await alice.query(api.noteFolders.getWorkspace, {})).assignments;
    expect(assignments).toEqual([{ draft_id: draftId, folder_id: original }]);
    expect(assignments.some((row) => row.folder_id === replacement)).toBe(false);
  });

  test("a retry after a lost response doesn't undo moving a note or folder to the top level", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id: draftId } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    const batch = {
      expectedOwner: "alice",
      folders: [
        { id: "device-folder-parent", name: "Parent" },
        { id: "device-folder-child", name: "Child", parentName: "Parent", parentDeviceId: "device-folder-parent" },
      ],
      filings: [{ draftId, folderName: "Child", folderDeviceId: "device-folder-child" }],
    };
    const first = await alice.mutation(api.noteFolders.importDeviceFolders, batch);
    const child = first.resolved.find((row) => row.name === "Child")!.folderId;
    await alice.mutation(api.noteFolders.assignDraftFolder, { draftId });
    await alice.mutation(api.noteFolders.moveFolder, { folderId: child });

    const retry = await alice.mutation(api.noteFolders.importDeviceFolders, batch);
    expect(retry.folders.sort()).toEqual(["device-folder-child", "device-folder-parent"]);
    expect(retry.filings).toEqual([draftId]);
    const workspace = await alice.query(api.noteFolders.getWorkspace, {});
    expect(workspace.assignments).toEqual([]);
    expect(workspace.folders.find((folder) => folder.id === child)?.parent_folder_id).toBeNull();
  });

  test("a note import id never stands in for a folder with the same id, or the other way round", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const note = (id: string) => ({
      deviceId: id,
      expectedOwner: "alice",
      markdownBody: "# Note",
      journalDate: "2026-12-01",
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
    const { id: draftId } = await alice.mutation(api.insights.importDeviceNote, note("device-folder-colliding"));
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, {
      expectedOwner: "alice",
      folders: [{ id: "device-folder-colliding", name: "Study" }, { id: "device-folder-later", name: "Later" }],
      filings: [{ draftId, folderName: "Study", folderDeviceId: "device-folder-colliding" }],
    });
    const study = handled.resolved.find((row) => row.name === "Study")!.folderId;
    expect((await alice.query(api.noteFolders.getWorkspace, {})).assignments).toEqual([{ draft_id: draftId, folder_id: study }]);
    const { id: laterNote } = await alice.mutation(api.insights.importDeviceNote, note("device-folder-later"));
    expect(laterNote).not.toBe(handled.resolved.find((row) => row.name === "Later")!.folderId);
    expect((await alice.query(api.insights.getDraft, { draftId: laterNote }))?.markdown_body).toBe("# Note");
  });

  test("ids too long to look up again are refused before anything changes", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const long = `device-folder-${"x".repeat(120)}`;
    await expect(
      alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", folders: [{ id: long, name: "Long" }], filings: [] })
    ).rejects.toThrow("Invalid import id");
    await expect(
      alice.mutation(api.noteFolders.importDeviceFolders, {
        expectedOwner: "alice",
        folders: [{ id: "device-folder-ok", name: "Ok", parentName: "Long", parentDeviceId: long }],
        filings: [],
      })
    ).rejects.toThrow("Invalid import id");
    expect((await alice.query(api.noteFolders.getWorkspace, {})).folders).toEqual([]);
  });

  test("a filing waits for its own folder rather than matching another by name", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id: draftId } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    await alice.mutation(api.noteFolders.createFolder, { name: "Study" });
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, {
      expectedOwner: "alice",
      folders: [],
      filings: [{ draftId, folderName: "Study", folderDeviceId: "device-folder-not-yet" }],
    });
    expect(handled.filings).toEqual([]);
    expect((await alice.query(api.noteFolders.getWorkspace, {})).assignments).toEqual([]);
  });

  test("a filing whose account folder was deleted is dropped, and another account's folder is never used", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const bob = (await signInAs(t, "bob")).as;
    const { id: draftId } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    const { id: bobsFolder } = await bob.mutation(api.noteFolders.createFolder, { name: "Bob's" });
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, {
      expectedOwner: "alice",
      folders: [],
      filings: [{ draftId, folderName: "Bob's", folderId: bobsFolder }],
    });
    expect(handled.filings).toEqual([draftId]);
    expect((await alice.query(api.noteFolders.getWorkspace, {})).assignments).toEqual([]);
    expect((await bob.query(api.noteFolders.getWorkspace, {})).assignments).toEqual([]);
  });

  test("reserving device study for an account also reserves its folders, so each note's filing travels with it", async () => {
    const store = newStore();
    const { id: folder } = store.createFolder("Lesson prep");
    store.createFolder("Empty");
    const { id: noteId } = store.createNote({ markdownBody: "# Prep", journalDate: "2026-12-01" });
    store.assignNoteFolder(noteId, folder);

    await store.reserveAll("alice", () => true);
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual(["alice", "alice"]);
    store.acknowledgeNote(noteId, "alice", "draft-1");
    expect(store.folderImportBatch("alice")?.filings).toEqual([{ draftId: "draft-1", folderName: "Lesson prep", folderDeviceId: folder }]);
  });

  test("an account that can't reserve the device's study leaves its folders alone", async () => {
    const store = newStore();
    store.createFolder("Lesson prep");
    await store.reserveAll("alice", () => false);
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual([null]);
  });

  test("a note filed after the reservation brings its folder and the folder's parents with it", async () => {
    const store = newStore();
    await store.reserveAll("alice", () => true);
    const { id: outer } = store.createFolder("Lessons");
    const { id: inner } = store.createFolder("Sunday", outer);
    const { id: noteId } = store.createNote({ markdownBody: "# Late", journalDate: "2026-12-01" });
    store.assignNoteFolder(noteId, inner);

    const claimed = await store.claimExclusive("notes", noteId, "alice");
    expect(claimed?.owner).toBe("alice");
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual(["alice", "alice"]);
    store.acknowledgeNote(noteId, "alice", "draft-late");
    expect(store.folderImportBatch("alice")?.filings).toEqual([{ draftId: "draft-late", folderName: "Sunday", folderDeviceId: inner }]);
  });

  test("a note claims its folder tree with the other notes filed in it, and another account can't take any of them", async () => {
    const store = newStore();
    const { id: folder } = store.createFolder("Shared");
    const { id: bobs } = store.createNote({ markdownBody: "# Bob's", journalDate: "2026-12-01" });
    const { id: guest } = store.createNote({ markdownBody: "# Guest", journalDate: "2026-12-01" });
    store.assignNoteFolder(bobs, folder);
    store.assignNoteFolder(guest, folder);
    expect(await store.claimExclusive("notes", bobs, "bob")).not.toBeNull();

    await store.reserveAll("alice", () => true);
    const data = store.getSnapshot();
    expect(data.folders?.map((row) => row.owner)).toEqual(["bob"]);
    expect(data.notes.find((row) => row.id === guest)?.owner).toBe("bob");
    expect(await store.claimExclusive("notes", guest, "alice")).toBeNull();
  });

  test("a folder tree goes to one account together, with the note that claimed it", async () => {
    const store = newStore();
    const { id: parent } = store.createFolder("Lessons");
    store.createFolder("Empty child", parent);
    const { id: bobs } = store.createNote({ markdownBody: "# Bob's", journalDate: "2026-12-01" });
    store.assignNoteFolder(bobs, parent);
    expect(await store.claimExclusive("notes", bobs, "bob")).not.toBeNull();

    expect(store.getSnapshot().folders?.map((row) => [row.name, row.owner])).toEqual([
      ["Lessons", "bob"],
      ["Empty child", "bob"],
    ]);
    await store.reserveAll("alice", () => true);
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual(["bob", "bob"]);
  });

  test("a late note claims its whole folder tree, so an empty child can't become another account's root", async () => {
    const store = newStore();
    await store.reserveAll("alice", () => true);
    const { id: parent } = store.createFolder("Lessons");
    const { id: child } = store.createFolder("Empty child", parent);
    const { id: noteId } = store.createNote({ markdownBody: "# Late", journalDate: "2026-12-01" });
    store.assignNoteFolder(noteId, parent);

    expect(await store.claimExclusive("notes", noteId, "alice")).not.toBeNull();
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual(["alice", "alice"]);
    await store.reserveAll("bob", () => true);
    expect(store.getSnapshot().folders?.map((row) => row.owner)).toEqual(["alice", "alice"]);
    store.acknowledgeNote(noteId, "alice", "draft-late");
    const batch = store.folderImportBatch("alice")!;
    expect(batch.folders.map((row) => [row.id, row.parentDeviceId ?? null])).toEqual([
      [parent, null],
      [child, parent],
    ]);
  });

  test("a folder whose notes were claimed together stays until those notes are uploaded", async () => {
    const store = newStore();
    await store.reserveAll("alice", () => true);
    const { id: folder } = store.createFolder("Lessons");
    const { id: first } = store.createNote({ markdownBody: "# First", journalDate: "2026-12-01" });
    const { id: second } = store.createNote({ markdownBody: "# Second", journalDate: "2026-12-01" });
    store.assignNoteFolder(first, folder);
    store.assignNoteFolder(second, folder);

    expect(await store.claimExclusive("notes", first, "alice")).not.toBeNull();
    expect(store.getSnapshot().notes.map((row) => row.owner)).toEqual(["alice", "alice"]);
    store.acknowledgeNote(first, "alice", "draft-first");
    store.acknowledgeFolderImport("alice", { folders: [folder], filings: ["draft-first"], resolved: [{ id: folder, name: "Lessons", folderId: "account-folder" }] });
    expect(store.getSnapshot().folders?.map((row) => [row.id, row.owner])).toEqual([[folder, "alice"]]);
    await store.reserveAll("bob", () => true);
    expect(store.getSnapshot().notes.find((row) => row.id === second)?.owner).toBe("alice");
  });

  test("notes already given to two accounts in one folder both still sync, and neither files into the other's folder", () => {
    const store = newStore();
    const { id: folder } = store.createFolder("Shared");
    const { id: alices } = store.createNote({ markdownBody: "# Alice", journalDate: "2026-12-01" });
    const { id: bobs } = store.createNote({ markdownBody: "# Bob", journalDate: "2026-12-01" });
    store.assignNoteFolder(alices, folder);
    store.assignNoteFolder(bobs, folder);
    const raw = JSON.parse(JSON.stringify(store.getSnapshot()));
    raw.notes = raw.notes.map((row: { id: string }) => ({ ...row, owner: row.id === alices ? "alice" : "bob" }));
    raw.folders = raw.folders.map((row: object) => ({ ...row, owner: "bob" }));
    const port = storage();
    port.setItem("vt_device_study_v1", JSON.stringify(raw));
    const split = new DeviceStudyStore(() => port);
    split.refresh();
    const data = split.getSnapshot();
    expect(claimableBy(data, "notes", data.notes.find((row) => row.id === alices)!, "alice")).toBe(true);
    expect(claimableBy(data, "notes", data.notes.find((row) => row.id === bobs)!, "bob")).toBe(true);
    expect(split.claimOne("notes", alices, "alice")?.owner).toBe("alice");
    split.acknowledgeNote(alices, "alice", "draft-alice");
    expect(split.folderImportBatch("alice")).toBeNull();
  });

  test("an owned mark syncs without taking its guest copy out of another account's folder", () => {
    const port = storage();
    const store = new DeviceStudyStore(() => port);
    store.saveAnnotation({ volume: "bookofmormon", book: "1nephi", chapter: 3, verse: 7 }, "A thought", { highlightColor: "yellow" });
    store.migrateVerseNotes();
    const { id: folder } = store.createFolder("Bob's");
    const copy = store.getSnapshot().notes[0].id;
    store.assignNoteFolder(copy, folder);
    const raw = JSON.parse(JSON.stringify(store.getSnapshot()));
    raw.annotations = raw.annotations.map((row: object) => ({ ...row, owner: "alice" }));
    raw.folders = raw.folders.map((row: object) => ({ ...row, owner: "bob" }));
    port.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();

    const annotation = store.getSnapshot().annotations[0];
    expect(store.claimOne("annotations", annotation.id, "alice")?.owner).toBe("alice");
    expect(store.getSnapshot().notes.find((row) => row.id === copy)?.owner).toBeNull();
    expect(store.claimOne("notes", copy, "alice")).toBeNull();
  });

  test("a folder already sent to one account stays on the device while a guest note still uses it, and isn't sent again", () => {
    const port = storage();
    const store = new DeviceStudyStore(() => port);
    const { id: folder } = store.createFolder("Bob's");
    const { id: guest } = store.createNote({ markdownBody: "# Guest", journalDate: "2026-12-01" });
    store.assignNoteFolder(guest, folder);
    const raw = JSON.parse(JSON.stringify(store.getSnapshot()));
    raw.folders = raw.folders.map((row: object) => ({ ...row, owner: "bob" }));
    port.setItem("vt_device_study_v1", JSON.stringify(raw));
    store.refresh();

    expect(store.folderImportBatch("bob")?.folders.map((row) => row.id)).toEqual([folder]);
    store.acknowledgeFolderImport("bob", { folders: [folder], filings: [], resolved: [{ id: folder, name: "Bob's", folderId: "account-folder" }] });
    expect(store.getSnapshot().folders?.map((row) => [row.owner, row.uploaded, row.account_id])).toEqual([["bob", true, "account-folder"]]);
    expect(store.folderImportBatch("bob")).toBeNull();
    expect(folderWorkFor(store.getSnapshot(), "bob")).toBe(false);
    expect(store.claimOne("notes", guest, "alice")).toBeNull();

    expect(store.claimOne("notes", guest, "bob")?.owner).toBe("bob");
    store.acknowledgeNote(guest, "bob", "draft-guest");
    expect(store.getSnapshot().folders).toEqual([]);
    expect(store.folderImportBatch("bob")?.filings).toEqual([{ draftId: "draft-guest", folderName: "Bob's", folderId: "account-folder", folderDeviceId: folder }]);
  });

  test("only the records the account confirms leave the device", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    for (let index = 0; index < 199; index++) await alice.mutation(api.noteFolders.createFolder, { name: `Account ${index}` });
    const port = storage();
    const store = new DeviceStudyStore(() => port);
    const otherTab = new DeviceStudyStore(() => port);
    store.createFolder("Fits");
    store.createFolder("Over the limit");
    store.claim("alice");
    const batch = store.folderImportBatch("alice")!;

    otherTab.createFolder("Made meanwhile");
    otherTab.claim("alice");
    const handled = await alice.mutation(api.noteFolders.importDeviceFolders, { expectedOwner: "alice", ...batch });
    store.acknowledgeFolderImport("alice", handled);

    expect(store.getSnapshot().folders?.map((folder) => folder.name).sort()).toEqual(["Made meanwhile", "Over the limit"]);
    expect((await alice.query(api.noteFolders.getWorkspace, {})).folders).toHaveLength(200);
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

    expect((await t.query(api.noteLibrary.listMyNoteIndex, ALL)).page).toEqual([]);
    const rows = (await alice.query(api.noteLibrary.listMyNoteIndex, ALL)).page;
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(id);
    expect(rows[0].links).toEqual(["Covenants"]);
    expect(rows[0].tags).toEqual(["faith"]);
    expect(rows[0].verses.map((row) => [row.book, row.chapter, row.verseStart])).toEqual([
      ["john", 1, null],
      ["moroni", 7, 16],
    ]);
    expect((await bob.query(api.noteLibrary.listMyNoteIndex, ALL)).page).toHaveLength(1);
  });

  test("says whether each note has text, as the Journal does", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id: empty } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    const { id: heading } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    await alice.mutation(api.insights.saveJournalNote, { draftId: heading, markdownBody: "# Untitled note", expectedRevision: 0 });
    const rows = new Map(((await alice.query(api.noteLibrary.listMyNoteIndex, ALL)).page).map((row) => [row.id, row.has_text]));
    expect(rows.get(empty)).toBe(false);
    expect(rows.get(heading)).toBe(true);
  });

  test("sends a note's full first line only when it is short enough to link to", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id: short } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    await alice.mutation(api.insights.saveJournalNote, { draftId: short, markdownBody: `# ${"word ".repeat(40)}end`, expectedRevision: 0 });
    const { id: huge } = await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    await alice.mutation(api.insights.saveJournalNote, { draftId: huge, markdownBody: `# ${"x".repeat(5000)}`, expectedRevision: 0 });
    const rows = new Map(((await alice.query(api.noteLibrary.listMyNoteIndex, ALL)).page).map((row) => [row.id, row]));
    expect(rows.get(short)?.title_text).toBe(`${"word ".repeat(40)}end`);
    expect(rows.get(huge)?.title_text).toBeUndefined();
  });

  test("rows past the byte budget keep their id, text flag and full title, and drop only links, tags and verses", () => {
    const wide = "信".repeat(1000);
    const rows = ["a", "b", "c"].map((id) => ({ id, has_text: true, title_text: wide, verses: [], links: [wide], tags: [] }));
    const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
    const bareBytes = bytes({ ...rows[0], links: [] });
    const extraBytes = bytes(rows[0]) - bareBytes;
    expect(extraBytes).toBeGreaterThan(2900);
    const budget = bareBytes * 3 + extraBytes * 2 + 100;
    const limited = limitIndexRows(rows, budget);
    expect(limited[0]).toBe(rows[0]);
    expect(limited[1]).toBe(rows[1]);
    expect(limited[2]).toEqual({ id: "c", has_text: true, title_text: wide, verses: [], links: [], tags: [] });
    expect(new TextEncoder().encode(JSON.stringify(limited)).length).toBeLessThan(budget + 100);
  });

  test("pages through a large notebook, at most 25 notes at a time", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    for (let index = 0; index < 30; index++) await alice.mutation(api.insights.createJournalNote, { journalDate: "2026-12-01" });
    const first = await alice.query(api.noteLibrary.listMyNoteIndex, { paginationOpts: { numItems: 500, cursor: null } });
    expect(first.page).toHaveLength(25);
    expect(first.isDone).toBe(false);
    const second = await alice.query(api.noteLibrary.listMyNoteIndex, { paginationOpts: { numItems: 25, cursor: first.continueCursor } });
    expect(second.page).toHaveLength(5);
    expect(new Set([...first.page, ...second.page].map((row) => row.id)).size).toBe(30);
  });

  test("indexes older block notes through their Markdown projection", async () => {
    const t = newBackend();
    const alice = (await signInAs(t, "alice")).as;
    const { id } = await alice.mutation(api.insights.createDraft, { title: "Old note" });
    await alice.mutation(api.insights.addBlock, { draftId: id, type: "text", text: "Linked to [[Hope]] #legacy" });
    const rows = (await alice.query(api.noteLibrary.listMyNoteIndex, ALL)).page;
    expect(rows.find((row) => row.id === id)).toMatchObject({ links: ["Hope"], tags: ["legacy"] });
  });
});
