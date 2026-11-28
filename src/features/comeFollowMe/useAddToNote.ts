"use client";

import { useEffect, useRef, useState } from "react";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";

export function useAddToNote(selectionKey: string, excerpt: () => string, onAdded: () => void) {
  const { activeDraftId, addExcerptToNote, panelView, entryDraft, drafts } = useInsightBuilder();
  const draftInView = panelView === "log" || activeDraftId === null;
  const appendsToEntry = draftInView ? entryDraft.text.trim() !== "" : true;
  const target =
    draftInView
      ? appendsToEntry
        ? "Your new entry"
        : null
      : drafts.find((draft) => draft.id === activeDraftId)?.title.trim() || (appendsToEntry ? "Your open note" : null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const busyRef = useRef(false);
  const keyRef = useRef(selectionKey);
  useEffect(() => {
    keyRef.current = selectionKey;
  }, [selectionKey]);

  async function add() {
    if (busyRef.current) return;
    const key = selectionKey;
    const markdown = excerpt();
    if (!markdown) return;
    busyRef.current = true;
    setPending(true);
    setError(null);
    try {
      await addExcerptToNote(markdown);
      if (keyRef.current === key) onAdded();
    } catch (failure) {
      setError({ key, message: failure instanceof Error && failure.message ? failure.message : "Couldn't add that to your note. Try again." });
    } finally {
      busyRef.current = false;
      setPending(false);
    }
  }

  return {
    showInsightAction: true,
    hasActiveInsight: appendsToEntry,
    insightTarget: target,
    insightPending: pending,
    insightError: error?.key === selectionKey ? error.message : null,
    onInsight: () => void add(),
    onNewInsight: () => void add(),
  };
}
