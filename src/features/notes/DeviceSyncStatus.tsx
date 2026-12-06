"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useConvexSignedIn } from "./useConvexSignedIn";
import { claimableBy, deviceNoteImport, folderWorkFor, deviceStudy, guideRowImport, untouchedAutoReading, verseCopyAnchor, verseRowImport } from "./deviceStudy";
import { useDeviceStudy } from "./useDeviceStudy";
import { endGuestReadingSession } from "@/features/reading/useAutoReadingLog";
import { useAuth } from "@/lib/auth";
import { requestJournalRescan } from "./useJournalMigration";

const SYNC_PASSES = 5;

function hasOwnedRows(data: ReturnType<typeof deviceStudy.getSnapshot>, owner: string): boolean {
  return (
    data.notes.some((row) => claimableBy(data, "notes", row, owner)) ||
    data.annotations.some((row) => claimableBy(data, "annotations", row, owner)) ||
    data.highlights.some((row) => claimableBy(data, "highlights", row, owner))
  );
}

const SyncContext = createContext<{ syncing: boolean; error: string | null; retry: () => void } | null>(null);

/** Mounted once. Claimed records remain on disk until their atomic, idempotent import is acknowledged. */
export function DeviceSyncProvider({ children }: { children: React.ReactNode }) {
  const { user, ready } = useConvexSignedIn();
  const { loaded, data: deviceData } = useDeviceStudy();
  const importNote = useMutation(api.insights.importDeviceNote);
  const importAnnotation = useMutation(api.annotations.upsertVerseAnnotation);
  const importHighlight = useMutation(api.annotations.saveGuideHighlight);
  const logReading = useMutation(api.readingProgress.logReading);
  const openReading = useMutation(api.insights.openReadingEntryUnlessDeleted);
  const importFolders = useMutation(api.noteFolders.importDeviceFolders);
  const [syncing, setSyncing] = useState(false);
  const [syncedOnce, setSyncedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ownerId = user?.id;
  const ownerRef = useRef(ownerId);
  const runningRef = useRef<Promise<void> | null>(null);
  const { authUser } = useAuth();
  const sessionUserId = authUser?.id ?? null;
  useLayoutEffect(() => {
    if (ownerId || sessionUserId) endGuestReadingSession();
  }, [ownerId, sessionUserId]);
  useEffect(() => {
    ownerRef.current = ownerId;
  }, [ownerId]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (!ready || !ownerId || !loaded) return;
    const owner = ownerId;
    let cancelled = false;
    async function sync() {
      setSyncing(true);
      setError(null);
      try {
        try {
          await deviceStudy.reserveAll(owner, () => !cancelled && ownerRef.current === owner);
        } catch {
          if (!cancelled) setError("There isn't room on this device to start syncing its study. Free some space, then try again.");
          return;
        }
        let drained = false;
        for (let pass = 0; pass < SYNC_PASSES; pass += 1) {
          deviceStudy.refresh();
          const data = deviceStudy.getSnapshot();
          if (!hasOwnedRows(data, owner)) {
            drained = true;
            break;
          }
          const tryRow = async (step: () => Promise<void>) => {
            await step().catch(() => undefined);
          };
          for (const id of data.notes.filter((row) => claimableBy(data, "notes", row, owner)).map((row) => row.id)) {
            if (cancelled || ownerRef.current !== owner) return;
            await tryRow(async () => {
              const note = await deviceStudy.claimExclusive("notes", id, owner, () => !cancelled && ownerRef.current === owner);
              if (!note || cancelled || ownerRef.current !== owner) return;
              const automatic = note.id.replace(/^device-/, "");
              if (untouchedAutoReading(note, automatic)) {
                const logged = await logReading({
                  source: note.source!,
                  journalDate: note.journal_date!,
                  requestId: automatic,
                  expectedOwner: owner,
                  readAt: note.reading_at ? Date.parse(note.reading_at) : undefined,
                });
                const entry = note.folder_id ? await openReading({ readingId: logged.id }) : null;
                if (cancelled || ownerRef.current !== owner) return;
                deviceStudy.markUploaded("notes", note);
                if (entry?.id) deviceStudy.acknowledgeNote(note.id, owner, String(entry.id));
                else deviceStudy.acknowledge("notes", note.id, owner);
                return;
              }
              const verseAnchor = verseCopyAnchor(deviceStudy.getSnapshot(), note.id);
              const imported = await importNote({ ...deviceNoteImport(note), ...(verseAnchor ? { verseAnchor } : {}), expectedOwner: owner });
              deviceStudy.markUploaded("notes", note);
              deviceStudy.acknowledgeNote(note.id, owner, String(imported.id));
            });
          }
          for (const id of data.annotations.filter((row) => claimableBy(data, "annotations", row, owner)).map((row) => row.id)) {
            if (cancelled || ownerRef.current !== owner) return;
            await tryRow(async () => {
              const row = await deviceStudy.claimExclusive("annotations", id, owner, () => !cancelled && ownerRef.current === owner);
              if (!row || cancelled || ownerRef.current !== owner) return;
              const { legacy, note, annotation } = verseRowImport(row, owner, deviceStudy.getSnapshot().noteCopies);
              if (note) {
                await importNote({ ...note, expectedOwner: owner });
                deviceStudy.recordNoteImport(row.id, owner, row.body.trim());
              }
              if (annotation.body || annotation.highlightColor || annotation.underlineColor || annotation.textMarks?.length) {
                await importAnnotation(annotation);
              }
              if (legacy) requestJournalRescan(owner, "verse");
              deviceStudy.markUploaded("annotations", row);
              deviceStudy.acknowledge("annotations", row.id, owner);
            });
          }
          for (const id of data.highlights.filter((row) => claimableBy(data, "highlights", row, owner)).map((row) => row.id)) {
            if (cancelled || ownerRef.current !== owner) return;
            await tryRow(async () => {
              const row = await deviceStudy.claimExclusive("highlights", id, owner, () => !cancelled && ownerRef.current === owner);
              if (!row || cancelled || ownerRef.current !== owner) return;
              const { legacy, note, highlight } = guideRowImport(row, owner, deviceStudy.getSnapshot().noteCopies);
              if (note) await importNote({ ...note, expectedOwner: owner });
              if (highlight && (highlight.body || highlight.highlightColor || highlight.underlineColor)) {
                await importHighlight(highlight);
              }
              if (legacy) requestJournalRescan(owner, "guide");
              deviceStudy.acknowledge("highlights", row.id, owner);
            });
          }
        }
        if (!drained) deviceStudy.refresh();
        if (!drained && !cancelled && hasOwnedRows(deviceStudy.getSnapshot(), owner)) {
          setError("Some study is still saved on this device and hasn't synced yet.");
        }
        await deviceStudy.importFolders(
          owner,
          (batch) => importFolders({ expectedOwner: owner, ...batch }),
          () => !cancelled && ownerRef.current === owner
        );
      } catch {
        if (!cancelled) setError("Some study is still saved on this device and hasn't synced yet.");
      } finally {
        if (!cancelled) {
          setSyncing(false);
          setSyncedOnce(true);
        }
      }
    }
    const previous = runningRef.current;
    const run = (async () => {
      await previous;
      if (!cancelled) await sync();
    })();
    runningRef.current = run;
    return () => {
      cancelled = true;
    };
  }, [ready, ownerId, loaded, attempt, importNote, importAnnotation, importHighlight, logReading, openReading, importFolders]);
  const waiting = !!ownerId && (hasOwnedRows(deviceData, ownerId) || folderWorkFor(deviceData, ownerId));
  useEffect(() => {
    if (waiting && syncedOnce && ready && loaded && !syncing && !error) retry();
  }, [waiting, syncedOnce, ready, loaded, syncing, error, retry]);
  useEffect(() => {
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);
  return <SyncContext.Provider value={{ syncing, error, retry }}>{children}</SyncContext.Provider>;
}

export default function DeviceSyncStatus() {
  const { user } = useConvexSignedIn();
  const device = useDeviceStudy();
  const sync = useContext(SyncContext);
  const message = device.error ?? (user ? sync?.error ?? (sync?.syncing ? "Syncing device study…" : null) : null);
  if (!message) return null;
  return (
    <div
      className="text-xs text-[color:var(--foreground-muted)]"
      role={device.error || sync?.error ? "alert" : "status"}
    >
      {message}
      {user && sync?.error ? (
        <button type="button" onClick={sync.retry} className="ml-2 underline">
          Try sync again
        </button>
      ) : null}
    </div>
  );
}
