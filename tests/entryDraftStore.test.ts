import { ConvexError } from "convex/values";
import { describe, expect, test, vi } from "vitest";
import { EntryDraftProblem } from "../src/features/notes/entryDraft";
import type { NoteSource } from "../src/features/notes/journal";
import { EntryDraftStore, entryConflictOf, type CreateJournalEntry, type PromoteEntry } from "../src/features/notes/useEntryDraftStore";

const chapter2: NoteSource = { kind: "scripture", label: "1 Nephi 2", href: "/browse/bookofmormon/1nephi/2", volume: "bookofmormon", book: "1nephi", chapter: 2 };
const chapter3: NoteSource = { ...chapter2, label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3", chapter: 3 };

/** A create whose response the test releases (or fails) by hand. */
function slowCreate() {
  const calls: { input: Parameters<CreateJournalEntry>[0]; resolve: (id: string | null) => void; reject: (error: unknown) => void }[] = [];
  const create = vi.fn<CreateJournalEntry>(
    (input) => new Promise((resolve, reject) => calls.push({ input, resolve: (id) => resolve({ id }), reject }))
  );
  return { create, calls };
}

function storeWith(create: CreateJournalEntry) {
  const activate = vi.fn<(id: string) => void>();
  const store = new EntryDraftStore(create, activate);
  store.change((draft) => ({ ...draft, source: chapter2, logReading: true, journalDate: "2026-10-25" }));
  return { store, activate };
}

describe("the entry draft's save, shared by every composer", () => {
  test("a save in flight is shared: a remounted composer sees it and joins it rather than sending again", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "Morning thoughts" }));
    const first = store.save();
    expect(store.getSnapshot().save).toEqual({ status: "saving" });
    // Closing and reopening the sheet mounts a new composer, which reads the provider's state and may save again.
    const second = store.save();
    expect(second).toBe(first);
    expect(create).toHaveBeenCalledTimes(1);
    calls[0].resolve("entry-1");
    expect(await first).toEqual({ id: "entry-1", journalDate: "2026-10-25" });
    expect(store.getSnapshot().draft.text).toBe("");
    expect(store.getSnapshot().save).toEqual({ status: "idle" });
  });

  test("text added while a slow save runs is kept, under a new request id, never cleared by the old response", async () => {
    const { create, calls } = slowCreate();
    const { store, activate } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "Morning thoughts" }));
    const requestId = store.getSnapshot().draft.requestId;
    const saving = store.save();
    store.change((draft) => ({ ...draft, text: "Morning thoughts, and more" }));
    calls[0].resolve("entry-1");
    expect(await saving).toEqual({ id: null });
    const { draft, save } = store.getSnapshot();
    expect(draft.text).toBe("Morning thoughts, and more");
    expect(draft.requestId).not.toBe(requestId);
    expect(save).toEqual({ status: "kept", id: "entry-1", journalDate: "2026-10-25" });
    expect(activate).toHaveBeenCalledWith("entry-1", 0);
    expect(store.openSavedEntry()).toEqual({ id: "entry-1", journalDate: "2026-10-25" });
    // Saving the kept changes makes a separate entry.
    void store.save();
    expect(calls[1].input).toMatchObject({ markdownBody: "Morning thoughts, and more", requestId: draft.requestId });
  });

  test("an untouched reading that followed the page meanwhile is simply replaced, not kept", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    const saving = store.save();
    store.change((draft) => ({ ...draft, source: chapter3 }));
    calls[0].resolve("entry-1");
    expect(await saving).toEqual({ id: "entry-1", journalDate: "2026-10-25" });
    expect(store.getSnapshot().draft).toMatchObject({ text: "", source: chapter3, edited: false });
    expect(store.getSnapshot().save.status).toBe("idle");
  });

  test("a failed save keeps the text and request id, so Try again names the same entry", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "A thought" }));
    const saving = store.save();
    calls[0].reject(new Error("network"));
    expect(await saving).toEqual({ id: null });
    expect(store.getSnapshot().save).toEqual({ status: "failed" });
    expect(store.getSnapshot().draft.text).toBe("A thought");
    void store.save();
    expect(calls[1].input.requestId).toBe(calls[0].input.requestId);
  });

  test("a conflict keeps the text under a new request id and names the entry, which can be opened", async () => {
    const { create, calls } = slowCreate();
    const { store, activate } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "Written here, after an edit elsewhere" }));
    const saving = store.save();
    calls[0].reject(new ConvexError({ code: "ENTRY_CONFLICT", id: "entry-1", journalDate: "2026-10-24" }));
    expect(await saving).toEqual({ id: null });
    const { draft, save } = store.getSnapshot();
    expect(save).toEqual({ status: "conflict", id: "entry-1", journalDate: "2026-10-24" });
    expect(draft.text).toBe("Written here, after an edit elsewhere");
    expect(draft.requestId).not.toBe(calls[0].input.requestId);
    expect(activate).not.toHaveBeenCalled();
    expect(store.openSavedEntry()).toEqual({ id: "entry-1", journalDate: "2026-10-24" });
    expect(activate).toHaveBeenCalledWith("entry-1", 0);
    expect(store.getSnapshot().draft.text).toBe("Written here, after an edit elsewhere");
    void store.save();
    expect(calls[1].input.requestId).toBe(draft.requestId);
  });

  test("an entry deleted elsewhere keeps the text for a new entry", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "Still mine" }));
    const saving = store.save();
    calls[0].resolve(null);
    expect(await saving).toEqual({ id: null });
    expect(store.getSnapshot().save).toEqual({ status: "deleted" });
    expect(store.getSnapshot().draft.text).toBe("Still mine");
    expect(store.getSnapshot().draft.requestId).not.toBe(calls[0].input.requestId);
  });

  test("a save outlived by an account change doesn't touch the new account's draft", async () => {
    const { create, calls } = slowCreate();
    const { store, activate } = storeWith(create);
    store.change((draft) => ({ ...draft, text: "Alice's note" }));
    const saving = store.save();
    store.reset();
    store.change((draft) => ({ ...draft, text: "Bob's note" }));
    calls[0].resolve("entry-1");
    expect(await saving).toEqual({ id: null });
    expect(activate).not.toHaveBeenCalled();
    expect(store.getSnapshot().draft.text).toBe("Bob's note");
    expect(store.getSnapshot().save.status).toBe("idle");
    // And a new save isn't joined to the old one.
    void store.save();
    expect(create).toHaveBeenCalledTimes(2);
  });

  test("an incomplete draft is refused before anything is sent", async () => {
    const create = vi.fn<CreateJournalEntry>();
    const { store } = storeWith(create);
    store.change((draft) => ({ ...draft, logReading: false }));
    await expect(store.save()).rejects.toBeInstanceOf(EntryDraftProblem);
    expect(create).not.toHaveBeenCalled();
    expect(store.getSnapshot().save.status).toBe("idle");
  });

  test("only the server's ENTRY_CONFLICT counts as a conflict", () => {
    expect(entryConflictOf(new ConvexError({ code: "ENTRY_CONFLICT", id: "a", journalDate: "2026-10-24" }))).toEqual({ id: "a", journalDate: "2026-10-24" });
    expect(entryConflictOf(new ConvexError({ code: "REVISION_CONFLICT", currentRevision: 2 }))).toBeNull();
    expect(entryConflictOf(new Error("ENTRY_CONFLICT"))).toBeNull();
  });
});

describe("journal draft autosave", () => {
  test("keeps the editor open, saves repeatedly under one identity, and finalizes the same entry", async () => {
    const create = vi.fn<CreateJournalEntry>().mockResolvedValue({ id: "current" });
    const { store, activate } = storeWith(create);
    store.change(draft => ({ ...draft, text: "My thoughts" }));
    const requestId = store.getSnapshot().draft.requestId;
    await store.autosave();
    expect(store.getSnapshot().draft.text).toBe("My thoughts");
    expect(store.getSnapshot().save.status).toBe("autosaved");
    expect(store.hasUnsaved()).toBe(false);
    expect(activate).not.toHaveBeenCalled();
    await store.autosave();
    expect(create).toHaveBeenCalledTimes(1);
    await store.appendExcerpt("> Jeremiah 36:5");
    expect(store.getSnapshot().draft.text).toBe("My thoughts\n\n> Jeremiah 36:5");
    expect(store.hasUnsaved()).toBe(true);
    await store.autosave();
    expect(create.mock.calls[1][0]).toMatchObject({ requestId, markdownBody: "My thoughts\n\n> Jeremiah 36:5", source: chapter2, logReading: true });
    await store.save();
    expect(create.mock.calls[2][0].requestId).toBe(requestId);
    expect(activate).toHaveBeenCalledWith("current", 0);
    expect(store.getSnapshot().draft.text).toBe("");
    expect(store.hasUnsaved()).toBe(false);
  });

  test("a passage added during autosave stays in the draft for the next save", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    store.change(draft => ({ ...draft, text: "My thoughts" }));
    const saving = store.autosave();
    expect(store.getSnapshot().save.status).toBe("autosaving");
    expect(await store.appendExcerpt("> Selected verse")).toBeNull();
    calls[0].resolve("current");
    await saving;
    expect(store.getSnapshot().save.status).toBe("idle");
    expect(store.hasUnsaved()).toBe(true);
    const next = store.autosave();
    expect(calls[1].input.markdownBody).toBe("My thoughts\n\n> Selected verse");
    expect(calls[1].input.requestId).toBe(calls[0].input.requestId);
    calls[1].resolve("current");
    await next;
    expect(store.hasUnsaved()).toBe(false);
  });

  test("adding during a manual save targets the newly saved entry", async () => {
    const { create, calls } = slowCreate();
    const { store } = storeWith(create);
    store.change(draft => ({ ...draft, text: "Current note" }));
    const saving = store.save();
    const target = store.appendExcerpt("> Verse");
    calls[0].resolve("current");
    await saving;
    expect(await target).toBe("current");
    expect(create).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().draft.text).toBe("");
  });

  test("reading alone never autosaves; failed autosave retains text and stops automatic retries", async () => {
    const create = vi.fn<CreateJournalEntry>().mockRejectedValue(new Error("offline"));
    const { store } = storeWith(create);
    await store.autosave();
    expect(create).not.toHaveBeenCalled();
    store.change(draft => ({ ...draft, text: "Keep me" }));
    await store.autosave();
    await store.autosave();
    expect(create).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().save.status).toBe("failed");
    expect(store.getSnapshot().draft.text).toBe("Keep me");
    expect(store.hasUnsaved()).toBe(true);
  });

  test("an account change cancels a manual save waiting on autosave", async () => {
    const { create, calls } = slowCreate();
    const { store, activate } = storeWith(create);
    store.change(draft => ({ ...draft, text: "Alice" }));
    const automatic = store.autosave();
    const manual = store.save();
    store.reset();
    store.change(draft => ({ ...draft, text: "Bob" }));
    calls[0].resolve("alice-note");
    await automatic;
    expect(await manual).toEqual({ id: null });
    expect(create).toHaveBeenCalledTimes(1);
    expect(activate).not.toHaveBeenCalled();
    expect(store.getSnapshot().draft.text).toBe("Bob");
  });
});

describe("an autosaved entry becomes a saved note", () => {
  function promotingStore(create: CreateJournalEntry) {
    const activate = vi.fn<(id: string) => void>();
    const promote = vi.fn<PromoteEntry>(() => true);
    const store = new EntryDraftStore(create, activate, promote);
    store.change((draft) => ({ ...draft, source: chapter2, logReading: true, journalDate: "2026-10-25" }));
    return { store, promote, activate };
  }

  test("the first autosave hands the entry, with anything typed meanwhile, to the note editor", async () => {
    let release!: (value: { id: string; markdownRevision: number }) => void;
    const create = vi.fn<CreateJournalEntry>(() => new Promise((resolve) => (release = resolve)));
    const { store, promote } = promotingStore(create);
    store.change((draft) => ({ ...draft, text: "First line" }));
    const requestId = store.getSnapshot().draft.requestId;
    const saving = store.autosave();
    store.change((draft) => ({ ...draft, text: "First line and more" }));
    release({ id: "entry", markdownRevision: 0 });
    expect(await saving).toEqual({ id: "entry", journalDate: "2026-10-25", promoted: true });
    expect(promote).toHaveBeenCalledWith({
      id: "entry", requestId, journalDate: "2026-10-25", source: chapter2, logReading: true,
      savedText: "First line", revision: 0, text: "First line and more", navigation: 0,
    });
    expect(store.getSnapshot().save).toEqual({ status: "promoted", id: "entry", journalDate: "2026-10-25", requestId });
    expect(store.getSnapshot().draft).toMatchObject({ text: "", source: chapter2, logReading: false });
    expect(store.getSnapshot().draft.requestId).not.toBe(requestId);
    expect(store.hasUnsaved()).toBe(false);
    await store.autosave();
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("a reading or day changed during the save waits for the next save under the same request", async () => {
    let release!: (value: { id: string; markdownRevision: number }) => void;
    const create = vi.fn<CreateJournalEntry>(() => new Promise((resolve) => (release = resolve)));
    const { store, promote } = promotingStore(create);
    store.change((draft) => ({ ...draft, text: "Thought" }));
    const saving = store.autosave();
    store.change((draft) => ({ ...draft, journalDate: "2026-10-24", edited: true }));
    release({ id: "entry", markdownRevision: 0 });
    await saving;
    expect(promote).not.toHaveBeenCalled();
    expect(store.getSnapshot().save.status).toBe("idle");
    expect(store.hasUnsaved()).toBe(true);
  });

  test("without a revision from the server the entry stays a draft", async () => {
    const create = vi.fn<CreateJournalEntry>().mockResolvedValue({ id: "entry" });
    const { store, promote } = promotingStore(create);
    store.change((draft) => ({ ...draft, text: "Thought" }));
    await store.autosave();
    expect(promote).not.toHaveBeenCalled();
    expect(store.getSnapshot().save.status).toBe("autosaved");
  });

  test("with no editor showing the entry, the save is kept as a draft and handed over later", async () => {
    let release!: (value: { id: string; markdownRevision: number }) => void;
    const create = vi.fn<CreateJournalEntry>(() => new Promise((resolve) => (release = resolve)));
    const { store, promote } = promotingStore(create);
    promote.mockReturnValueOnce(false);
    store.change((draft) => ({ ...draft, text: "Written while the panel closed" }));
    const requestId = store.getSnapshot().draft.requestId;
    const saving = store.autosave();
    release({ id: "entry", markdownRevision: 0 });
    await saving;
    expect(store.getSnapshot().save.status).toBe("autosaved");
    expect(store.getSnapshot().draft).toMatchObject({ requestId, text: "Written while the panel closed" });
    store.change((draft) => ({ ...draft, text: `${draft.text} and more` }));
    const next = store.autosave();
    release({ id: "entry", markdownRevision: 1 });
    expect(await next).toEqual({ id: "entry", journalDate: "2026-10-25", promoted: true });
    expect(create.mock.calls[1][0].requestId).toBe(requestId);
    expect(store.getSnapshot().draft.text).toBe("");
  });

  test("a passage that starts the entry links it to the page in view; one in progress keeps its own", async () => {
    const store = new EntryDraftStore(vi.fn<CreateJournalEntry>(), vi.fn());
    store.change((draft) => ({ ...draft, source: chapter2, journalDate: "2026-10-20" }));
    await store.appendExcerpt("> Verse", { source: chapter3, journalDate: "2026-10-25" });
    expect(store.getSnapshot().draft).toMatchObject({ source: chapter3, journalDate: "2026-10-25", logReading: false, text: "> Verse" });
    const requestId = store.getSnapshot().draft.requestId;
    await store.appendExcerpt("> Another", { source: chapter2, journalDate: "2026-10-26" });
    expect(store.getSnapshot().draft).toMatchObject({ source: chapter3, journalDate: "2026-10-25", requestId });
    expect(store.getSnapshot().draft.text).toBe("> Verse\n\n> Another");
  });

  test("a passage added to an open Log keeps the reading it shows", async () => {
    const store = new EntryDraftStore(vi.fn<CreateJournalEntry>(), vi.fn());
    store.change((draft) => ({ ...draft, source: chapter2, logReading: true, journalDate: "2026-10-25" }));
    await store.appendExcerpt("> Verse\n\n");
    expect(store.getSnapshot().draft).toMatchObject({ source: chapter2, logReading: true, journalDate: "2026-10-25", text: "> Verse\n\n" });
  });

  test("a save carries the navigation count from when it started", async () => {
    let navigation = 3;
    let release!: (value: { id: string; markdownRevision: number }) => void;
    const create = vi.fn<CreateJournalEntry>(() => new Promise((resolve) => (release = resolve)));
    const promote = vi.fn<PromoteEntry>(() => false);
    const store = new EntryDraftStore(create, vi.fn(), promote, () => navigation);
    store.change((draft) => ({ ...draft, text: "Thought" }));
    const saving = store.autosave();
    navigation = 4;
    release({ id: "entry", markdownRevision: 0 });
    await saving;
    expect(promote.mock.calls[0][0].navigation).toBe(3);
    expect(store.getSnapshot().draft.text).toBe("Thought");
  });

  test("a manual save queued behind an autosave keeps the navigation count from the click", async () => {
    let navigation = 1;
    const releases: ((value: { id: string; markdownRevision: number }) => void)[] = [];
    const create = vi.fn<CreateJournalEntry>(() => new Promise((resolve) => releases.push(resolve)));
    const promote = vi.fn<PromoteEntry>(() => false);
    const store = new EntryDraftStore(create, vi.fn(), promote, () => navigation);
    store.change((draft) => ({ ...draft, source: chapter2, logReading: true, text: "Thought" }));
    const automatic = store.autosave();
    store.change((draft) => ({ ...draft, text: "" }));
    const manual = store.save();
    navigation = 2;
    releases[0]({ id: "entry", markdownRevision: 0 });
    await automatic;
    await Promise.resolve();
    await Promise.resolve();
    releases[1]({ id: "entry", markdownRevision: 1 });
    await manual;
    expect(promote.mock.calls.map((call) => call[0].navigation)).toEqual([1, 1]);
  });
});
