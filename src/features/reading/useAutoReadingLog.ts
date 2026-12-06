"use client";

import { useEffect } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { scriptureSource } from "../../../convex/noteJournal";
import { normalizeScriptureVolume } from "@/lib/scriptureVolumes";
import { deviceStudy } from "@/features/notes/deviceStudy";
import { autoReadKey } from "@/features/notes/journal";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import { useAuth } from "@/lib/auth";
import { createReadingTimerStore, forgetReadingTimes, startReadingTimer, systemClock } from "./readingTimer";

const store = createReadingTimerStore();
const GUEST = "device";

export function endGuestReadingSession() {
  forgetReadingTimes(store, `${GUEST}|`);
}

export function useAutoReadingLog(chapter: { volume: string; book: string; chapter: number; reference: string }, active: boolean) {
  const { user, ready, loading } = useConvexSignedIn();
  const { error: authError, pendingDeletion, authUser } = useAuth();
  const unsettledSession = !user && (!!authError || !!pendingDeletion || !!authUser);
  const logReading = useMutation(api.readingProgress.logReading);
  const { volume, book, reference } = chapter;
  const number = chapter.chapter;

  useEffect(() => {
    if (!active || loading || unsettledSession || (user && !ready)) return;
    const owner = user ? user.id : GUEST;
    const canonicalVolume = normalizeScriptureVolume(volume);
    const source = scriptureSource({ volume, book, chapter: number, reference });
    const timer = startReadingTimer({
      key: (day) => `${owner}|${autoReadKey(day, canonicalVolume, book, number)}`,
      clock: systemClock(() => document.visibilityState === "visible"),
      store,
      record: async (day, at) => {
        const requestId = autoReadKey(day, canonicalVolume, book, number);
        if (user) await logReading({ source, journalDate: day, requestId, expectedOwner: owner, readAt: at });
        else deviceStudy.createNote({ requestId, journalDate: day, source, logReading: true, readAt: new Date(at).toISOString() });
      },
    });
    const onVisibility = () => timer.visibilityChanged();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      timer.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, loading, unsettledSession, user, ready, volume, book, number, reference, logReading]);
}
