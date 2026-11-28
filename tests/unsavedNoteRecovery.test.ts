import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { JournalOutbox } from "../src/features/notes/journalOutbox";

const provider = {
  journalOutbox: new JournalOutbox(async () => ({ markdownRevision: 1 })),
  drafts: [] as { id: string }[],
  draftsLoaded: true,
  activeDraftId: null as string | null,
  updateEntryDraft: () => {},
};
vi.mock("@/features/insights/InsightBuilderProvider", () => ({ useInsightBuilder: () => provider }));

const { default: UnsavedNoteRecovery } = await import("../src/features/notes/UnsavedNoteRecovery");
const render = () => renderToStaticMarkup(createElement(UnsavedNoteRecovery, { onRecovered: () => {} }));

describe("text left behind by a deleted note", () => {
  test("is offered back only when its note is gone and the text never saved", () => {
    const outbox = new JournalOutbox(async () => {
      throw new Error("Draft not found");
    });
    provider.journalOutbox = outbox;
    outbox.edit("gone", "Unsaved words", 0);
    provider.drafts = [{ id: "kept" }];
    expect(render()).toContain("Keep as a new entry");
    provider.drafts = [{ id: "gone" }];
    expect(render()).toBe("");
    provider.drafts = [];
    provider.activeDraftId = "gone";
    expect(render()).toBe("");
    provider.activeDraftId = null;
    provider.draftsLoaded = false;
    expect(render()).toBe("");
    provider.draftsLoaded = true;
    outbox.adopt("saved", "Saved words", 1, "Saved words");
    outbox.discard("gone");
    expect(render()).toBe("");
    outbox.dispose();
  });
});
