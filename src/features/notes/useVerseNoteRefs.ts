"use client";

import { useCallback, useMemo } from "react";
import { useMutation, useQuery } from "convex/react";
import { useAuth } from "@/lib/auth";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { groupVerseInsightRefsByVerse, type VerseInsightRef } from "@/features/insights/VerseInsightMarker";
import { scriptureLinksForChapter, sourceVersesInChapter } from "../../../convex/noteScriptureLinks";
import { api } from "../../../convex/_generated/api";
import { hasReaderNote } from "./chapterReadStatus";
import { useConvexSignedIn } from "./useConvexSignedIn";
import { readerTimeZone, useVerseNotesMigrated } from "./useJournalMigration";
import { annotationChapter } from "@/features/annotations/verseAnnotations";
import { sourceVerseAnchor } from "../../../convex/noteJournal";
import { claimableBy, deviceStudy, verseCopyAnchor, verseNotePending } from "./deviceStudy";
import { PendingNoteSync } from "./noteSignIn";
import { normalizeScriptureVolume } from "@/lib/scriptureVolumes";
import { useDeviceStudy } from "./useDeviceStudy";

export function useVerseNoteRefs(volume: string, book: string, chapter: number | null) {
  const { user } = useAuth();
  const { ready: convexReady, loading: authLoading } = useConvexSignedIn();
  const { drafts, draftsLoaded } = useInsightBuilder();
  const migrated = useVerseNotesMigrated();
  const device = useDeviceStudy();
  const myInsightRefs = useQuery(
    api.insights.listMyScriptureRefsForChapter,
    convexReady && chapter !== null ? { volume, book, chapter } : "skip"
  ) as VerseInsightRef[] | undefined;
  const resolveMyVerseNote = useMutation(api.journalMigration.resolveMyVerseNote);
  const deviceData = device.data;
  const resolveNote = useCallback(
    async (verse: number): Promise<string | null> => {
      if (!user || !convexReady || chapter === null) return null;
      const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
      const pendingVerseNote = deviceData.annotations.some(
        (row) =>
          claimableBy(deviceData, "annotations", row, user.id) &&
          verseNotePending(row, deviceData.noteCopies) &&
          !deviceStudy.noteImported(row) &&
          !deviceStudy.wasUploaded("annotations", row) &&
          normalizeScriptureVolume(row.volume) === normalizeScriptureVolume(volume) &&
          compact(row.book) === compact(book) &&
          row.chapter === chapter &&
          row.verse === verse
      );
      const anchoredHere = (row: (typeof deviceData.notes)[number]) => {
        if (!row.id.startsWith("device-verse-note-")) return false;
        const anchor = verseCopyAnchor(deviceData, row.id) ?? sourceVerseAnchor(row.source);
        return (
          !!anchor &&
          anchor.verse === verse &&
          anchor.chapter === chapter &&
          normalizeScriptureVolume(anchor.volume) === normalizeScriptureVolume(volume) &&
          compact(anchor.book) === compact(book)
        );
      };
      const pendingNote = deviceData.notes.some(
        (row) =>
          claimableBy(deviceData, "notes", row, user.id) &&
          !deviceStudy.wasUploaded("notes", row) &&
          !!row.markdown_body?.trim() &&
          (anchoredHere(row) ||
            scriptureLinksForChapter(row.markdown_body ?? "", { volume, book, chapter }).some(
              (ref) => Math.min(ref.verseStart, ref.verseEnd) <= verse && verse <= Math.max(ref.verseStart, ref.verseEnd)
            ))
      );
      if (pendingVerseNote || pendingNote) throw new PendingNoteSync("A note on this verse is still syncing from this device. Try again in a moment.");
      return await resolveMyVerseNote({ ...annotationChapter(volume, book, chapter), verse, timeZone: readerTimeZone() });
    },
    [user, convexReady, chapter, volume, book, resolveMyVerseNote, deviceData]
  );
  return useMemo(() => {
    const ready =
      !authLoading && draftsLoaded && (user ? convexReady && myInsightRefs !== undefined : migrated);
    const reflections = new Map(
      (myInsightRefs ?? []).flatMap((ref) => (ref.hasReflection === undefined ? [] : [[ref.draftId, ref.hasReflection] as const]))
    );
    const notes = new Map(
      drafts.filter((draft) => hasReaderNote({ ...draft, has_reflection: reflections.get(draft.id) })).map((draft) => [draft.id, draft])
    );
    const refs = (myInsightRefs ?? []).filter((ref) => notes.has(ref.draftId));
    if (!user && chapter !== null) {
      for (const draft of notes.values()) {
        if (draft.status === "archived") continue;
        const cited = scriptureLinksForChapter(draft.markdown_body ?? "", { volume, book, chapter });
        for (const ref of cited) {
          refs.push({ draftId: draft.id, draftTitle: draft.title, ...ref, status: draft.status });
        }
        const copied = draft.id.startsWith("device-verse-note-") ? verseCopyAnchor(deviceData, draft.id) : undefined;
        const anchor = draft.id.startsWith("device-verse-note-")
          ? sourceVersesInChapter(copied ? { kind: "scripture", ...copied, verseStart: copied.verse } : draft.source, { volume, book, chapter })
          : null;
        if (anchor) refs.push({ draftId: draft.id, draftTitle: draft.title, ...anchor, status: draft.status });
      }
      const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
      for (const row of deviceData.annotations) {
        if (row.owner !== null || row.chapter !== chapter) continue;
        if (normalizeScriptureVolume(row.volume) !== normalizeScriptureVolume(volume) || compact(row.book) !== compact(book)) continue;
        const draft = notes.get(deviceData.noteCopies?.[`verse:${row.id}`]?.id ?? "");
        if (!draft || draft.status === "archived") continue;
        if (refs.some((ref) => ref.draftId === draft.id && ref.verseStart <= row.verse && row.verse <= ref.verseEnd)) continue;
        refs.push({ draftId: draft.id, draftTitle: draft.title, verseStart: row.verse, verseEnd: row.verse, status: draft.status });
      }
    }
    return { byVerse: groupVerseInsightRefsByVerse(refs), refs, ready, resolveNote };
  }, [myInsightRefs, deviceData, drafts, draftsLoaded, migrated, authLoading, user, convexReady, volume, book, chapter, resolveNote]);
}
