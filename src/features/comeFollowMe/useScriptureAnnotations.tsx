"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useQueries } from "convex/react";
import VerseActionBar, { type VerseActionAnchorRect } from "@/components/VerseActionBar";
import { useAuth } from "@/lib/auth";
import { getDefaultPreferences, readLocalPreferences } from "@/lib/preferences";
import { useDeviceStudy } from "../notes/useDeviceStudy";
import { deviceChapterAnnotations } from "../annotations/useChapterAnnotations";
import VerseMarkedText from "@/features/annotations/VerseMarkedText";
import { useVerseQuickMarks } from "@/features/annotations/useVerseQuickMarks";
import { scriptureExcerpt } from "@/features/notes/noteExcerpts";
import { usePassageNote } from "@/features/notes/usePassageNote";
import { useVerseNoteRefs } from "@/features/notes/useVerseNoteRefs";
import { latestDraftNote } from "@/features/notes/journal";
import { scriptureSource } from "../../../convex/noteJournal";
import {
  annotationChapter,
  highlightOf,
  selectionMarks,
  underlineColorOf,
  type VerseAnnotation,
} from "@/features/annotations/verseAnnotations";
import { selectionAnchorRect } from "@/lib/selectionPopover";
import { selectedVerseRanges, restoreVerseRange, type SelectedVerseTextRange } from "@/lib/verseSelection";
import { api } from "../../../convex/_generated/api";
import {
  collectChapterAnnotations,
  formatScriptureSelection,
  selectionMarkWrites,
  verseKey,
  type VerseKey,
} from "./scriptureAnnotations";
import styles from "./studyCompanion.module.css";
import { useHeldSelection } from "./useHeldSelection";
import { useSelectionExplore } from "./WordExplore";

type Book = { label: string; slug: string; volume: string };

/** A text selection in the scripture pane: the verses it covers (in reading order), its text, and where it is. */
type ScriptureSelection = { verses: VerseKey[]; ranges: SelectedVerseTextRange[]; text: string; anchor: VerseActionAnchorRect };

const NO_VERSES: VerseKey[] = [];

const VERSE_BUTTON = "[data-annotate-verse]";

function readSelection(root: HTMLElement, range: Range): ScriptureSelection | null {
  if (!root.contains(range.commonAncestorContainer)) return null;
  const ranges = selectedVerseRanges(range, root).filter(item => item.chapter !== undefined);
  const verses = ranges.map(item => ({ chapter: item.chapter!, verse: item.verse }));
  const text = ranges.map(item => item.text.slice(item.start, item.end)).join(" ");
  const anchor = selectionAnchorRect(range.getClientRects());
  if (!verses.length || !text || !anchor) return null;
  return { verses, ranges, text, anchor };
}

function sameSelection(a: ScriptureSelection, b: ScriptureSelection) {
  if (a === b) return true;
  if (a.text !== b.text || a.verses.length !== b.verses.length) return false;
  const anchorKeys = ["top", "left", "width", "height"] as const;
  return (
    a.verses.every((verse, index) => verse.chapter === b.verses[index].chapter && verse.verse === b.verses[index].verse &&
      a.ranges[index].start === b.ranges[index].start && a.ranges[index].end === b.ranges[index].end) &&
    anchorKeys.every((key) => a.anchor[key] === b.anchor[key])
  );
}

function ScriptureSelectionMenu({
  doc,
  book,
  rows,
  loaded,
  returnFocusRef,
}: {
  doc: RefObject<HTMLElement | null>;
  book: Book;
  rows: ReadonlyMap<string, VerseAnnotation[]>;
  loaded: ReadonlySet<number>;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  // Until the account's presets load, this device's copy of them (the menu shows only after a selection, in the browser).
  const [fallbackPresets] = useState(() => (readLocalPreferences() ?? getDefaultPreferences()).markPresets);
  const contains = useCallback((node: Node) => !!doc.current?.contains(node), [doc]);
  const read = useCallback(
    (range: Range) => (doc.current ? readSelection(doc.current, range) : null),
    [doc]
  );
  const { selection, clear, restore, heldRange } = useHeldSelection({ menuRef, contains, read, same: sameSelection }, book.slug);
  const explore = useSelectionExplore(selection?.text ?? "", clear, heldRange, { volume: book.volume, book: book.slug, chapter: selection?.verses[0]?.chapter ?? 1 });

  const restoreRef = useRef<SelectedVerseTextRange[] | null>(null);
  useLayoutEffect(() => {
    if (!restoreRef.current || !doc.current) return;
    const range = restoreVerseRange(doc.current, restoreRef.current);
    if (range) restore(range);
    restoreRef.current = null;
  }, [rows, doc, restore]);

  useEffect(() => {
    const target = returnFocusRef.current;
    if (selection || !target) return;
    returnFocusRef.current = null;
    const focused = document.activeElement;
    if (target.isConnected && (!focused || focused === document.body)) target.focus({ preventScroll: true });
  }, [selection, returnFocusRef]);

  const verses = selection?.verses ?? NO_VERSES;
  const mine = (verse: VerseKey) => rows.get(verseKey(verse.chapter, verse.verse))?.find((row) => row.is_mine);
  const marks = selectionMarks(verses.map(mine), selection?.ranges);
  const writes = selectionMarkWrites(book, verses).map(write => ({
    ...write,
    ranges: selection?.ranges.filter(range => range.chapter === write.target.chapter)
      .map(range => ({ verse: range.verse, start: range.start, end: range.end, text: range.text })),
  }));
  const selectionKey = selection?.ranges.map(range => `${range.chapter}:${range.verse}:${range.start}:${range.end}`).join(",") ?? "";
  const { quickMarks } = useVerseQuickMarks({
    selectionKey,
    marks,
    writes,
    loaded: verses.length > 0 && verses.every((verse) => loaded.has(verse.chapter)),
    fallbackPresets,
    beforeSave: () => { restoreRef.current = selection?.ranges ?? null; },
    onSaveError: () => { restoreRef.current = null; },
  });
  const firstVerse = verses[0] ?? null;
  const noteRefs = useVerseNoteRefs(book.volume, book.slug, selection ? firstVerse?.chapter ?? null : null);
  const passageNote = usePassageNote(
    selectionKey,
    {
      excerpt: () => selection
        ? scriptureExcerpt(book, selection.ranges.map(range => ({ chapter: range.chapter!, verse: range.verse, text: range.text.slice(range.start, range.end) })))
        : "",
      source: () => {
        if (!firstVerse) return null;
        const inChapter = verses.filter(verse => verse.chapter === firstVerse.chapter).map(verse => verse.verse);
        return scriptureSource({
          volume: book.volume,
          book: book.slug,
          chapter: firstVerse.chapter,
          verseStart: Math.min(...inChapter),
          verseEnd: Math.max(...inChapter),
          reference: formatScriptureSelection(book.label, verses.filter(verse => verse.chapter === firstVerse.chapter)),
        });
      },
      existingNoteId: latestDraftNote(noteRefs.refs, firstVerse?.verse),
      resolveExisting: firstVerse ? () => noteRefs.resolveNote(firstVerse.verse) : undefined,
      ready: noteRefs.ready,
    },
    clear
  );

  return (
    <div ref={menuRef} className={styles.selectionMenu}>
      <VerseActionBar
        visible={!!selection}
        anchorRect={selection?.anchor ?? null}
        hasSelection={!!selection}
        selectionReference={formatScriptureSelection(book.label, verses)}
        selectedText={selection?.text ?? ""}
        {...explore}
        quickMarks={quickMarks}
        {...passageNote}
        onClear={clear}
      />
    </div>
  );
}

export function useScriptureAnnotations(book: Book, chapters: readonly number[], doc: RefObject<HTMLElement | null>) {
  const { user } = useAuth();
  const device = useDeviceStudy();
  const queries = useMemo(
    () =>
      Object.fromEntries(
        (user ? chapters : []).map((chapter) => [
          String(chapter),
          { query: api.annotations.getChapterAnnotations, args: annotationChapter(book.volume, book.slug, chapter) },
        ])
      ),
    [user, book.volume, book.slug, chapters]
  );
  const remote = useQueries(queries);
  const results = useMemo(() => user ? remote : Object.fromEntries(chapters.map(chapter => [String(chapter), device.loaded ? deviceChapterAnnotations(device.data.annotations, annotationChapter(book.volume, book.slug, chapter)) : undefined])), [user, remote, chapters, device.loaded, device.data, book.volume, book.slug]);
  const { rows, loaded } = useMemo(() => collectChapterAnnotations(chapters, results), [chapters, results]);

  const annotationFor = (chapter: number, verse: number) => rows.get(verseKey(chapter, verse))?.find((row) => row.is_mine);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const verseAttributes = (chapter: number, verse: number) => {
    const mine = annotationFor(chapter, verse);
    return {
      "data-verse": verse,
      "data-chapter": chapter,
      "data-annotated": mine ? "true" : undefined,
      "data-highlight": mine?.highlight_color ?? undefined,
    };
  };

  const verseText = (chapter: number, verse: number, children: ReactNode, formatText?: (text: string) => string) => (
    <span data-verse-text="">
      <VerseMarkedText annotation={annotationFor(chapter, verse)} formatText={formatText}>{children}</VerseMarkedText>
    </span>
  );

  const selectVerse = (button: HTMLElement, focusMenu: boolean) => {
    const text = button.closest("li")?.querySelector("[data-verse-text]");
    const native = document.getSelection();
    if (!text || !native) return;
    const range = document.createRange();
    range.selectNodeContents(text);
    native.removeAllRanges();
    native.addRange(range);
    if (!focusMenu) return;
    returnFocusRef.current = button;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-selection-popover] .selection-actions [tabindex='0']")?.focus())
    );
  };

  const onVerseKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectVerse(event.currentTarget, true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = Array.from(doc.current?.querySelectorAll<HTMLElement>(VERSE_BUTTON) ?? []);
    const next = buttons[buttons.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  const verseNumberProps = (chapter: number, verse: number, tabStop: boolean) => {
    const mine = annotationFor(chapter, verse);
    const color = highlightOf(mine);
    const underline = underlineColorOf(mine);
    const state = mine
      ? (color !== "none" ? `, highlighted ${color}` : "") + (underline !== "none" ? `, underlined ${underline}` : "")
      : "";
    return {
      role: "button",
      tabIndex: tabStop ? 0 : -1,
      "aria-label": `Select ${book.label} ${chapter}:${verse}${state}`,
      "data-annotate-verse": "",
      onClick: (event: MouseEvent<HTMLElement>) => selectVerse(event.currentTarget, false),
      onKeyDown: onVerseKeyDown,
    };
  };

  const layer: ReactNode = <ScriptureSelectionMenu doc={doc} book={book} rows={rows} loaded={loaded} returnFocusRef={returnFocusRef} />;

  return { verseAttributes, verseNumberProps, verseText, layer };
}
