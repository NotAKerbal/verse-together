"use client";

import { useContext, type ReactNode } from "react";
import { ExploreLayoutContext } from "@/components/ExploreSection";
import { exploreAction, explorePlainAction } from "@/components/WordStudyLinks";
import { useInsightBuilder, type DictionaryPayload } from "@/features/insights/InsightBuilderProvider";

/** Entry content inside an Explore result row, which supplies the word and source heading. */
export default function WordStudyEntry({ entry, title, children }: {
  entry: DictionaryPayload;
  title: string;
  children: ReactNode;
}) {
  const { addDictionaryBlock, openBuilder } = useInsightBuilder();
  const { plain, onAdded } = useContext(ExploreLayoutContext);

  async function addToNote() {
    await addDictionaryBlock(entry);
    openBuilder();
    onAdded?.();
  }

  return (
    <article className="space-y-2">
      {children}
      <button type="button" onClick={() => void addToNote()} className={plain ? explorePlainAction : exploreAction} title={title}>
        Add to note
      </button>
    </article>
  );
}
