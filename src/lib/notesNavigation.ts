"use client";

import { useSyncExternalStore } from "react";
import { readStorageValue, writeStorageValue } from "@/lib/clientStorage";

export const NOTES_VIEW_STORAGE_KEY = "vt_notes_view_v1";
export type NotesView = "journal" | "library";

const VIEW_CHANGE_EVENT = "vt-notes-view";

export function rememberNotesView(view: NotesView) {
  if (readStorageValue("local", NOTES_VIEW_STORAGE_KEY) === view) return;
  writeStorageValue("local", NOTES_VIEW_STORAGE_KEY, view);
  window.dispatchEvent(new Event(VIEW_CHANGE_EVENT));
}

function subscribeToView(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(VIEW_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(VIEW_CHANGE_EVENT, onChange);
  };
}

const notesHomeHref = () => (readStorageValue("local", NOTES_VIEW_STORAGE_KEY) === "library" ? "/notes/library" : "/notes");

export function useNotesNavHref(): string {
  return useSyncExternalStore(subscribeToView, notesHomeHref, () => "/notes");
}
