"use client";

import { useSyncExternalStore } from "react";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { appendMarkdownChunk } from "../../../convex/noteJournal";

const BUTTON_CLASS =
  "surface-button inline-flex h-11 items-center rounded-full border-2 px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-secondary)] lg:h-8 lg:px-3 lg:text-xs";

export default function UnsavedNoteRecovery({ onRecovered }: { onRecovered: () => void }) {
  const { journalOutbox, drafts, draftsLoaded, activeDraftId, updateEntryDraft } = useInsightBuilder();
  const pending = useSyncExternalStore(journalOutbox.subscribe, journalOutbox.getSnapshot, journalOutbox.getSnapshot);
  if (!draftsLoaded) return null;
  const known = new Set(drafts.map((draft) => draft.id));
  const orphans = [...pending.values()].filter(
    (entry) =>
      entry.status !== "saved" &&
      entry.status !== "saving" &&
      entry.noteId !== activeDraftId &&
      !known.has(entry.noteId) &&
      entry.text.trim() !== ""
  );
  if (orphans.length === 0) return null;

  function keep() {
    const text = orphans.reduce((joined, entry) => appendMarkdownChunk(joined, entry.text), "");
    for (const entry of orphans) journalOutbox.discard(entry.noteId);
    updateEntryDraft((draft) => ({ ...draft, text: appendMarkdownChunk(draft.text, text), edited: true }));
    onRecovered();
  }

  function discard() {
    for (const entry of orphans) journalOutbox.discard(entry.noteId);
  }

  return (
    <div
      role="alert"
      className="space-y-2 rounded-[1rem] border-2 border-[color:var(--surface-border)] bg-[color:var(--accent-note)] p-3 text-sm"
    >
      <p className="font-semibold">A note was deleted before your latest changes to it were saved.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={keep} className={BUTTON_CLASS}>
          Keep as a new entry
        </button>
        <button type="button" onClick={discard} className={BUTTON_CLASS}>
          Discard
        </button>
      </div>
    </div>
  );
}
