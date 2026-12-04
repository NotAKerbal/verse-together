"use client";

import { useEffect } from "react";
import { usePageSource, type RegisteredNoteSource } from "@/features/insights/PageSourceContext";

export default function NoteSourceRegistrar({ kind, label, href, volume, book, chapter }: RegisteredNoteSource) {
  const { registerNoteSource } = usePageSource();
  useEffect(() => {
    const source: RegisteredNoteSource = { kind, label };
    if (href) source.href = href;
    if (volume) source.volume = volume;
    if (book) source.book = book;
    if (chapter !== undefined) source.chapter = chapter;
    return registerNoteSource(source);
  }, [registerNoteSource, kind, label, href, volume, book, chapter]);
  return null;
}
