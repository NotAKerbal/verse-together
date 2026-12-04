"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReadingLogOption } from "@/features/notes/ReadingChip";
import { isSafeSourceHref, type NoteSource } from "@/features/notes/journal";

export type RegisteredNoteSource = Omit<NoteSource, "href"> & { href?: string };

export type ReaderChapter = {
  volume: string;
  book: string;
  chapter: number;
  reference: string;
  logOptions: ReadingLogOption[];
  logReady: boolean;
};

export type ReaderChapterRegistration = {
  update: (chapter: ReaderChapter) => void;
  unregister: () => void;
};

export type PageSourceContextValue = {
  readerChapter: ReaderChapter | null;
  registerReaderChapter: () => ReaderChapterRegistration;
  currentSource: RegisteredNoteSource | null;
  registerNoteSource: (source: RegisteredNoteSource) => () => void;
  captureCurrentSource: () => NoteSource | null;
};

const PageSourceContext = createContext<PageSourceContextValue | null>(null);

export function PageSourceProvider({ children }: { children: React.ReactNode }) {
  const [readerChapter, setReaderChapter] = useState<ReaderChapter | null>(null);
  const readerChaptersRef = useRef(new Map<number, ReaderChapter>());
  const readerChapterTokenRef = useRef(0);

  const [currentSource, setCurrentSource] = useState<RegisteredNoteSource | null>(null);
  const sourceTokenRef = useRef(0);
  const currentSourceRef = useRef<RegisteredNoteSource | null>(null);
  useEffect(() => {
    currentSourceRef.current = currentSource;
  }, [currentSource]);

  const registerReaderChapter = useCallback((): ReaderChapterRegistration => {
    const token = ++readerChapterTokenRef.current;
    const registered = readerChaptersRef.current;
    const showLatest = () => {
      let latest: ReaderChapter | null = null;
      let latestToken = -1;
      for (const [key, chapter] of registered) {
        if (key > latestToken) {
          latestToken = key;
          latest = chapter;
        }
      }
      setReaderChapter(latest);
    };
    return {
      update: (chapter) => {
        registered.set(token, chapter);
        showLatest();
      },
      unregister: () => {
        registered.delete(token);
        showLatest();
      },
    };
  }, []);

  const registerNoteSource = useCallback((source: RegisteredNoteSource) => {
    const token = ++sourceTokenRef.current;
    setCurrentSource(source);
    return () => {
      if (sourceTokenRef.current === token) setCurrentSource(null);
    };
  }, []);

  const captureCurrentSource = useCallback((): NoteSource | null => {
    const registered = currentSourceRef.current;
    if (!registered) return null;
    let href = registered.href;
    if (typeof window !== "undefined") {
      const { pathname, search, hash } = window.location;
      if (!href || href.split(/[?#]/)[0] === pathname) href = `${pathname}${search}${hash}`;
    }
    const label = registered.label.trim().slice(0, 200);
    if (!href || !isSafeSourceHref(href) || !label) return null;
    const source: NoteSource = { kind: registered.kind, label, href };
    if (registered.volume) source.volume = registered.volume;
    if (registered.book) source.book = registered.book;
    if (registered.chapter !== undefined) source.chapter = registered.chapter;
    if (registered.verseStart !== undefined) source.verseStart = registered.verseStart;
    if (registered.verseEnd !== undefined) source.verseEnd = registered.verseEnd;
    return source;
  }, []);

  const value = useMemo<PageSourceContextValue>(
    () => ({
      readerChapter,
      registerReaderChapter,
      currentSource,
      registerNoteSource,
      captureCurrentSource,
    }),
    [readerChapter, registerReaderChapter, currentSource, registerNoteSource, captureCurrentSource]
  );

  return <PageSourceContext.Provider value={value}>{children}</PageSourceContext.Provider>;
}

export function usePageSource() {
  const ctx = useContext(PageSourceContext);
  if (!ctx) throw new Error("usePageSource must be used within PageSourceProvider");
  return ctx;
}
