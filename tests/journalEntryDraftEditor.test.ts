import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { freshEntryDraft, type EntryDraft, type EntrySaveState } from "../src/features/notes/entryDraft";
import type { NoteSource } from "../src/features/notes/journal";

const chapter: NoteSource = { kind: "scripture", label: "1 Nephi 3", href: "/browse/bookofmormon/1nephi/3" };
const provider = {
  entrySave: { status: "idle" } as EntrySaveState,
  entryDraft: { ...freshEntryDraft({ journalDate: "2026-10-25" }), text: "Kept text" } as EntryDraft,
};
vi.mock("@/features/insights/InsightBuilderProvider", () => ({
  useInsightBuilder: () => ({
    journalOutbox: { flush: () => {}, discard: () => {}, edit: () => {}, get: () => undefined },
    deleteDraft: async () => {},
    entryDraft: provider.entryDraft,
    updateEntryDraft: () => {},
    saveEntryDraft: async () => ({ id: null }),
    openSavedEntry: () => null,
    entrySave: provider.entrySave,
    editorFocus: { token: 0, at: 0 },
  }),
  useNoteOutboxEntry: () => undefined,
}));
vi.mock("../src/features/notes/useConvexSignedIn", () => ({ useConvexSignedIn: () => ({ user: null, ready: true, loading: false }) }));
vi.mock("../src/features/notes/useJournalEntryActions", () => ({
  useJournalEntryActions: () => ({ setEntryReading: () => Promise.resolve(), openReadingEntry: () => Promise.resolve() }),
}));
vi.mock("../src/features/notes/LazyMarkdownEditor", () => ({
  default: ({ value, readOnly }: { value: string; readOnly?: boolean }) =>
    createElement("div", { "data-markdown-editor": true, "data-readonly": readOnly ? "true" : undefined }, value),
}));

const { default: JournalNoteEditor } = await import("../src/features/notes/JournalNoteEditor");

function render(entrySave: EntrySaveState, draft?: Partial<EntryDraft>) {
  provider.entrySave = entrySave;
  provider.entryDraft = { ...freshEntryDraft({ journalDate: "2026-10-25" }), text: "Kept text", ...draft };
  return renderToStaticMarkup(createElement(JournalNoteEditor, { note: null }));
}

describe("the unsaved entry", () => {
  test("writing needs no save button: the editor is open and saving is automatic", () => {
    const html = render({ status: "idle" });
    expect(html).toContain("data-markdown-editor");
    expect(html).not.toContain("Save note");
    expect(html).not.toContain("Save entry");
    expect(html).not.toContain('type="date"');
    expect(html).not.toContain('role="alert"');
    expect(render({ status: "autosaving" })).toContain("Saving…");
    expect(render({ status: "autosaved", id: "a", journalDate: "2026-10-25" })).toContain(">Saved<");
  });

  test("a reading without a note offers Log reading, with the editor already open", () => {
    const html = render({ status: "idle" }, { text: "", source: chapter, logReading: true });
    expect(html).toContain(">Log reading</button>");
    expect(html).toContain("data-markdown-editor");
    expect(html).not.toContain('aria-label="Add a note"');
    expect(render({ status: "idle" }, { source: chapter, logReading: true })).not.toContain(">Log reading</button>");
  });

  test("a save in flight keeps the entry read-only", () => {
    const html = render({ status: "saving" });
    expect(html).toContain('data-readonly="true"');
    expect(html).toContain("Saving…");
  });

  test("a failed save offers Try again; a conflict explains itself and offers both ways forward", () => {
    expect(render({ status: "failed" })).toContain("Try again");
    const conflict = render({ status: "conflict", id: "entry-1", journalDate: "2026-10-24" });
    expect(conflict).toContain("changed in another window");
    expect(conflict).toContain("Open saved entry");
    expect(conflict).toContain("Save as new entry");
    expect(conflict).not.toContain("ENTRY_CONFLICT");
    const kept = render({ status: "kept", id: "entry-1", journalDate: "2026-10-25" });
    expect(kept).toContain("Your entry was saved.");
    expect(kept).toContain("Open saved entry");
  });
});
