"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowUpRightFromSquare, faCheck, faPenNib } from "@fortawesome/free-solid-svg-icons";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import { useAuth } from "@/lib/auth";
import { markdownExcerpt, NOTE_MARKDOWN_MAX } from "../../../convex/noteJournal";
import type { InsightDraftSummary } from "@/lib/appData";
import { studyNoteSource, type StudyDay } from "./dailyStudy";
import { isDailyReflection } from "./studyLinks";
import styles from "./weeklyStudy.module.css";

export function StudyNote({ note }: { note: InsightDraftSummary }) {
  const { switchDraft, openBuilder } = useInsightBuilder();
  const [failed, setFailed] = useState(false);
  const excerpt = note.excerpt || (note.markdown_body && markdownExcerpt(note.markdown_body)) || note.title;
  return (
    <>
      <button type="button" className={styles.note} onClick={() => {
        setFailed(false);
        void switchDraft(note.id).catch(() => setFailed(true));
        openBuilder();
      }}>
        <span className={styles.noteLabel}>
          {note.source?.label}
          <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
        </span>
        <span>{excerpt}</span>
      </button>
      {failed ? <p role="alert">Couldn’t open this note. Try the Journal.</p> : null}
    </>
  );
}

type Props = { day: StudyDay; notes: InsightDraftSummary[] };

export default function StudyReflection({ day, notes }: Props) {
  const { user, ready, loading } = useConvexSignedIn();
  const { error, pendingDeletion, authUser } = useAuth();
  const { createJournalEntry, draftsLoaded, reflectionDrafts } = useInsightBuilder();
  const source = studyNoteSource(day);
  const { date } = day;
  const draft = useSyncExternalStore(reflectionDrafts.subscribe, () => reflectionDrafts.get(date), () => undefined);
  const saved = draft?.status === "saved" && notes.some((note) => note.id === draft.id);
  const busy = draft?.status === "saving";
  const blocked = !!error || !!pendingDeletion || (user ? !ready : !!authUser);
  const disabled = loading || blocked || !draftsLoaded || reflectionDrafts.owner !== (user?.id ?? null);

  function save(event: FormEvent) {
    event.preventDefault();
    if (!disabled) void reflectionDrafts.save(date, source, createJournalEntry);
  }

  return (
    <aside className={`${styles.reflection} simple-hide`} aria-label="Reflection">
      <h3 className={styles.kicker}><FontAwesomeIcon icon={faPenNib} aria-hidden="true" /> Reflect</h3>
      <p className={styles.question}>{day.question}</p>
      <form onSubmit={save} className={styles.form}>
        <textarea
          aria-label={`Reflection on ${day.read.label}`}
          placeholder="What stands out to you?"
          value={draft?.text ?? ""}
          onChange={(event) => reflectionDrafts.edit(date, event.target.value)}
          maxLength={NOTE_MARKDOWN_MAX}
          disabled={disabled || busy}
          rows={3}
        />
        <div className={styles.formActions}>
          <button type="submit" disabled={disabled || busy || !draft?.text.trim()} className={styles.save}>
            {busy ? "Saving…" : draft?.status === "failed" ? "Try again" : "Save to Journal"}
          </button>
          <span className={styles.status} role="status">
            {saved ? <><FontAwesomeIcon icon={faCheck} aria-hidden="true" /> Saved</> : !user && !loading && !blocked ? "On this device" : null}
          </span>
        </div>
        {draft?.status === "failed" ? <p role="alert">Your reflection couldn’t be saved. Copy your text or try again.</p> : null}
        {!loading && blocked ? <p role="alert">Check your account to resume writing.</p> : null}
      </form>
      {notes.filter((note) => isDailyReflection(note.source, date)).map((note) => <StudyNote key={note.id} note={note} />)}
    </aside>
  );
}
