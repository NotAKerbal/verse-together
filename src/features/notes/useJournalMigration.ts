"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { deviceStudy } from "./deviceStudy";
import { useConvexSignedIn } from "./useConvexSignedIn";
import { useDeviceStudy } from "./useDeviceStudy";

type MigrationState = "running" | "done" | "failed";
type MigrationPage = (args: { cursor: string | null; timeZone?: string }) => Promise<{ remaining: boolean; cursor: string | null }>;

const DEVICE = "device";
const RETRY_LIMIT = 5;
const RETRY_DELAY_MS = 30_000;
const RESCAN_AFTER_MS = 60_000;
const states = new Map<string, MigrationState>();
const scannedAt = new Map<string, number>();
const rescanRequested = new Set<string>();
const rescanListeners = new Set<(key: string) => void>();

export function requestJournalRescan(account: string, kind: "verse" | "guide") {
  const key = kind === "verse" ? account : `guide:${account}`;
  if (states.get(key) === "running") {
    rescanRequested.add(key);
    return;
  }
  setState(key, null);
  rescanListeners.forEach((listener) => listener(key));
}
const listeners = new Set<() => void>();

export function readerTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

function setState(key: string, state: MigrationState | null) {
  if (state === null) states.delete(key);
  else states.set(key, state);
  if (state === "done" || state === "failed") scannedAt.set(key, Date.now());
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useVerseNotesMigrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => states.get(DEVICE) === "done" || states.get(DEVICE) === "failed",
    () => false
  );
}

function drainPages(key: string, migratePage: MigrationPage) {
  const current = states.get(key);
  if (current === "running" || current === "done") return () => {};
  setState(key, "running");
  let cancelled = false;
  let retry = 0;
  void (async () => {
    let cursor: string | null = null;
    let failures = 0;
    while (!cancelled) {
      const result: Awaited<ReturnType<MigrationPage>> | null = await migratePage({ cursor, timeZone: readerTimeZone() }).catch(() => null);
      if (cancelled) return;
      if (!result) {
        failures += 1;
        if (failures >= RETRY_LIMIT) {
          setState(key, "failed");
          return;
        }
        await new Promise<void>((resolve) => {
          retry = window.setTimeout(resolve, RETRY_DELAY_MS);
        });
        continue;
      }
      if (!result.remaining) {
        if (rescanRequested.delete(key)) {
          cursor = null;
          continue;
        }
        setState(key, "done");
        return;
      }
      cursor = result.cursor ?? null;
    }
  })();
  return () => {
    cancelled = true;
    window.clearTimeout(retry);
    if (states.get(key) === "running") setState(key, null);
  };
}

export function useJournalMigration() {
  const { user, ready } = useConvexSignedIn();
  const device = useDeviceStudy();
  const migrateVerseNotes = useMutation(api.journalMigration.migrateMyVerseNotes);
  const migrateGuideNotes = useMutation(api.journalMigration.migrateMyGuideNotesPage);
  const account = ready && user ? user.id : null;
  const [verseScan, setVerseScan] = useState(0);
  const [guideScan, setGuideScan] = useState(0);

  useEffect(() => {
    if (!account) return;
    const listener = (key: string) => {
      if (key === account) setVerseScan((count) => count + 1);
      if (key === `guide:${account}`) setGuideScan((count) => count + 1);
    };
    rescanListeners.add(listener);
    return () => {
      rescanListeners.delete(listener);
    };
  }, [account]);

  useEffect(() => {
    if (!account) return;
    return drainPages(account, migrateVerseNotes);
  }, [account, migrateVerseNotes, verseScan]);

  useEffect(() => {
    if (!account) return;
    return drainPages(`guide:${account}`, migrateGuideNotes);
  }, [account, migrateGuideNotes, guideScan]);

  useEffect(() => {
    if (!account) return;
    const kinds = [
      { kind: "verse" as const, key: account },
      { kind: "guide" as const, key: `guide:${account}` },
    ];
    const later = new Map<string, number>();
    const rescanKind = (kind: "verse" | "guide", key: string) => {
      if (document.visibilityState !== "visible") return;
      if (states.get(key) === "running") {
        requestJournalRescan(account, kind);
        return;
      }
      const wait = RESCAN_AFTER_MS - (Date.now() - (scannedAt.get(key) ?? 0));
      if (wait > 0) {
        if (!later.has(key)) {
          later.set(
            key,
            window.setTimeout(() => {
              later.delete(key);
              rescanKind(kind, key);
            }, wait)
          );
        }
        return;
      }
      window.clearTimeout(later.get(key));
      later.delete(key);
      requestJournalRescan(account, kind);
    };
    const rescan = () => kinds.forEach(({ kind, key }) => rescanKind(kind, key));
    window.addEventListener("focus", rescan);
    document.addEventListener("visibilitychange", rescan);
    return () => {
      later.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("focus", rescan);
      document.removeEventListener("visibilitychange", rescan);
    };
  }, [account]);

  useEffect(() => {
    if (user || !device.loaded) return;
    try {
      deviceStudy.migrateVerseNotes();
      setState(DEVICE, "done");
    } catch {
      setState(DEVICE, "failed");
    }
  }, [user, device.loaded, device.data.annotations, device.data.notes]);

  useEffect(() => {
    if (user || !device.loaded) return;
    try {
      deviceStudy.migrateGuideNotes(null, null);
    } catch {
      return;
    }
  }, [user, device.loaded, device.data.highlights, device.data.notes]);
}
