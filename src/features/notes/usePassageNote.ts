"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { useAuth } from "@/lib/auth";
import { reauthenticationHref } from "@/lib/signInFlow";
import type { NoteSource } from "./journal";
import { noteSignInPrompt, PendingNoteSync } from "./noteSignIn";
import { useConvexSignedIn } from "./useConvexSignedIn";

export type PassageNote = {
  excerpt: () => string;
  source: () => NoteSource | null;
  existingNoteId?: string | null;
  resolveExisting?: () => Promise<string | null>;
  ready?: boolean;
};

const RESOLVE_TIMEOUT_MS = 10_000;
const STALE = new Error("stale");

function withinDeadline<T>(work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Couldn't check for a note on this verse. Try again.")), RESOLVE_TIMEOUT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export function usePassageNote(selectionKey: string, passage: PassageNote, onDone: () => void) {
  const { noteOnPassage, navigationEpoch } = useInsightBuilder();
  const { user, ready: accountReady, loading } = useConvexSignedIn();
  const { error: authError, pendingDeletion, authUser } = useAuth();
  const signIn = noteSignInPrompt({
    user: !!user,
    ready: accountReady,
    loading,
    authError,
    pendingDeletion: !!pendingDeletion,
    unverifiedSession: !!authUser,
  });
  const sessionRejected = signIn !== null;
  const account = user?.id ?? null;
  const [tracked, setTracked] = useState({ key: selectionKey, account, generation: 0 });
  if (tracked.key !== selectionKey || tracked.account !== account) {
    setTracked({ key: selectionKey, account, generation: tracked.generation + 1 });
  }
  const generation = tracked.generation;
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<{ generation: number; message: string } | null>(null);
  const busyRef = useRef<number | null>(null);
  const generationRef = useRef(generation);
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    generationRef.current = generation;
  }, [generation]);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function note() {
    if (busyRef.current === generation || sessionRejected || passage.ready === false) return;
    const request = generation;
    const epoch = navigationEpoch();
    const markdown = passage.excerpt();
    if (!markdown) return;
    const current = () => mountedRef.current && generationRef.current === request && navigationEpoch() === epoch;
    busyRef.current = request;
    setPending(request);
    setError(null);
    const resolve = passage.resolveExisting;
    const cited = passage.existingNoteId ?? null;
    const lookup = resolve
      ? async () => {
          try {
            const found = await withinDeadline(resolve());
            if (!current()) throw STALE;
            return found ?? cited;
          } catch (failure) {
            if (!current()) throw STALE;
            if (cited && !(failure instanceof PendingNoteSync)) return cited;
            throw failure;
          }
        }
      : null;
    try {
      const applied = await noteOnPassage(markdown, passage.source(), lookup ?? cited);
      if (applied && mountedRef.current && generationRef.current === request) onDone();
    } catch (failure) {
      if (failure === STALE || !mountedRef.current || generationRef.current !== request) return;
      setError({ generation: request, message: failure instanceof Error && failure.message ? failure.message : "Couldn't add that to your note. Try again." });
    } finally {
      if (busyRef.current === request) busyRef.current = null;
      if (mountedRef.current) setPending((value) => (value === request ? null : value));
    }
  }

  return {
    onNote: () => void note(),
    notePending: pending === generation,
    noteWaiting: !sessionRejected && passage.ready === false,
    noteError: error?.generation === generation ? error.message : null,
    noteSignIn: signIn
      ? signIn.action === "finish-deletion"
        ? { message: signIn.message, href: "/delete-account", label: "Finish deleting your account" }
        : { message: signIn.message, href: reauthenticationHref(currentPath()), label: "Sign in again to add notes" }
      : null,
  };
}

function currentPath(): string {
  return typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}${window.location.hash}`;
}
