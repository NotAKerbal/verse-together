import { localDateKey, newRequestId, type NoteSource } from "../notes/journal";
import type { CreateJournalEntry } from "../notes/useEntryDraftStore";

type Attempt = { requestId: string; journalDate: string };
type Reflection = { text: string } & (
  | { status: "editing" }
  | { status: "saving" | "failed"; attempt: Attempt | null }
  | { status: "saved"; id: string }
);

export class ReflectionDrafts {
  private entries = new Map<string, Reflection>();
  private listeners = new Set<() => void>();

  constructor(readonly owner: string | null) {}

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };

  get(date: string) {
    return this.entries.get(date);
  }

  hasUnsaved() {
    return Array.from(this.entries.values()).some((entry) => !!entry.text.trim());
  }

  private update(date: string, draft: Reflection) {
    this.entries.set(date, draft);
    this.listeners.forEach((notify) => notify());
  }

  edit(date: string, text: string) {
    if (this.get(date)?.status !== "saving") this.update(date, { text, status: "editing" });
  }

  async save(date: string, source: NoteSource, create: CreateJournalEntry) {
    const draft = this.get(date);
    if (!draft?.text.trim() || draft.status === "saving") return;
    const { text } = draft;
    const attempt = draft.status === "failed" && draft.attempt
      ? draft.attempt : { requestId: newRequestId(), journalDate: localDateKey() };
    this.update(date, { status: "saving", text, attempt });
    try {
      const { id } = await create({ ...attempt, source, markdownBody: text.trim(), logReading: false });
      this.update(date, id ? { status: "saved", id, text: "" } : { status: "failed", text, attempt: null });
    } catch {
      this.update(date, { status: "failed", text, attempt });
    }
  }
}
