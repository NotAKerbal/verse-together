"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject, TouchEvent as ReactTouchEvent } from "react";
import type { VerseActionAnchorRect } from "@/components/VerseActionBar";
import { suppressNativeSelectionMenu, watchSelectionGesture } from "@/lib/selectionGesture";
import { selectionAnchorRect } from "@/lib/selectionPopover";
import {
  restoreVerseRange,
  scriptureClientRects,
  scriptureTextNodes,
  selectedVerseRanges,
  textPointAt,
  wordAtTextPoint,
} from "@/lib/verseSelection";
import type { VerseTextRange } from "../../../convex/annotationRules";

export type SelectedVerse = { verse: number; text: string };

export type ChapterSelectionState = {
  selectedText: string;
  ranges: VerseTextRange[];
  selectedVerses: SelectedVerse[];
  selectedBounds: { start: number; end: number } | null;
  selectedWord: string;
  anchorRect: VerseActionAnchorRect | null;
};

type RangePoint = { node: Node; offset: number };
type WordSelection = { start: RangePoint; end: RangePoint };
type WordRange = { startWord: WordSelection; endWord: WordSelection };

export type HighlightRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type HandleKind = "start" | "end";

const MOBILE_SELECTION_EDGE_SCROLL_ZONE = 56;
const MOBILE_SELECTION_EDGE_SCROLL_STEP = 18;
const TAP_AFTER_SCROLL_DELAY = 150;
const SELECTION_LINE_GAP = 8;
const TAP_MOVE_TOLERANCE = 5;

export function extractFirstWord(value: string): string {
  const match = value.match(/[A-Za-z][A-Za-z'\-]*/);
  return match?.[0]?.toLowerCase() ?? "";
}

export function extractSingleSelectedWord(value: string): string {
  const matches = value.match(/[A-Za-z][A-Za-z'\-]*/g) ?? [];
  return matches.length === 1 ? matches[0].toLowerCase() : "";
}

export function normalizeSelectionText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function containsNode(container: HTMLElement, node: Node) {
  return node === container || container.contains(node);
}

function toAnchorRect(range: Range): VerseActionAnchorRect | null {
  return selectionAnchorRect(range.getClientRects()) ?? selectionAnchorRect([range.getBoundingClientRect()]);
}

function buildSelectionStateFromRange(
  range: Range | null,
  container: HTMLOListElement | null,
  verses: readonly SelectedVerse[]
): ChapterSelectionState | null {
  if (!range || !container) return null;
  if (!containsNode(container, range.startContainer) || !containsNode(container, range.endContainer)) {
    return null;
  }

  const ranges = selectedVerseRanges(range, container);
  const selectedText = ranges.map((item) => item.text.slice(item.start, item.end)).join(" ");
  if (!selectedText) return null;
  const selectedVerseNumbers = ranges.map((item) => item.verse);

  const selectedVerseSet = new Set(selectedVerseNumbers);
  const selectedVerses = verses
    .filter((verse) => selectedVerseSet.has(verse.verse))
    .map((verse) => ({ verse: verse.verse, text: verse.text }));
  if (selectedVerses.length === 0) return null;

  return {
    selectedText,
    ranges,
    selectedVerses,
    selectedBounds: {
      start: Math.min(...selectedVerseNumbers),
      end: Math.max(...selectedVerseNumbers),
    },
    selectedWord: extractFirstWord(selectedText),
    anchorRect: toAnchorRect(range),
  };
}

function getChapterSelectionState(
  selection: Selection | null,
  container: HTMLOListElement | null,
  verses: readonly SelectedVerse[]
): ChapterSelectionState | null {
  if (!selection || !container || selection.rangeCount === 0 || selection.isCollapsed) return null;
  return buildSelectionStateFromRange(selection.getRangeAt(0), container, verses);
}

function samePoint(a: RangePoint, b: RangePoint) {
  return a.node === b.node && a.offset === b.offset;
}

function comparePoints(a: RangePoint, b: RangePoint): number {
  if (samePoint(a, b)) return 0;
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range.collapsed ? 1 : -1;
}

function getCaretPointFromViewport(x: number, y: number): RangePoint | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };

  if (typeof doc.caretPositionFromPoint === "function") {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos?.offsetNode) {
      return { node: pos.offsetNode, offset: pos.offset };
    }
  }

  if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    if (range?.startContainer) {
      return { node: range.startContainer, offset: range.startOffset };
    }
  }

  return null;
}

function normalizeTextPoint(point: RangePoint): RangePoint | null {
  if (point.node.nodeType === Node.TEXT_NODE) return point;

  const childNodes = point.node.childNodes;
  const forward = childNodes[Math.min(point.offset, childNodes.length - 1)] ?? null;
  const backward = childNodes[Math.max(0, point.offset - 1)] ?? null;
  const startNode = forward ?? backward;
  if (!startNode) return null;

  const walker = document.createTreeWalker(startNode, NodeFilter.SHOW_TEXT);
  const textNode = walker.nextNode() as Text | null;
  if (!textNode) return null;
  return { node: textNode, offset: 0 };
}

function getWordSelectionFromPoint(x: number, y: number, container: HTMLOListElement | null): WordSelection | null {
  if (!container) return null;
  const target = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!target || !target.closest("[data-verse-selectable='true']") || !container.contains(target)) {
    return null;
  }

  const rawPoint = getCaretPointFromViewport(x, y);
  const point = rawPoint ? normalizeTextPoint(rawPoint) : null;
  if (!point || point.node.nodeType !== Node.TEXT_NODE) return null;

  const textNode = point.node as Text;
  if (textNode.parentElement?.closest("[data-verse-ignore]")) return null;
  const verseText = textNode.parentElement?.closest<HTMLElement>("[data-verse-text]");
  return wordAtTextPoint(verseText ? scriptureTextNodes(verseText) : [textNode], textNode, point.offset);
}

function normalizeWordRange(anchor: WordSelection, current: WordSelection): WordRange {
  return comparePoints(anchor.start, current.start) <= 0
    ? { startWord: anchor, endWord: current }
    : { startWord: current, endWord: anchor };
}

function createRangeFromWordRange(wordRange: WordRange): Range {
  const range = document.createRange();
  range.setStart(wordRange.startWord.start.node, wordRange.startWord.start.offset);
  range.setEnd(wordRange.endWord.end.node, wordRange.endWord.end.offset);
  return range;
}

function wordRangeFromVerseRanges(container: HTMLElement, ranges: readonly VerseTextRange[]): WordRange | null {
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  if (!first || !last) return null;
  const firstText = first.text.slice(first.start, first.end);
  const lastText = last.text.slice(last.start, last.end);
  const firstEnd = first.start + (firstText.match(/^\S+/)?.[0].length ?? firstText.length);
  const lastStart = last.end - (lastText.match(/\S+$/)?.[0].length ?? lastText.length);
  const firstWord = restoreVerseRange(container, [{ ...first, end: firstEnd }]);
  const lastWord = restoreVerseRange(container, [{ ...last, start: lastStart }]);
  if (!firstWord || !lastWord) return null;
  return {
    startWord: {
      start: { node: firstWord.startContainer, offset: firstWord.startOffset },
      end: { node: firstWord.endContainer, offset: firstWord.endOffset },
    },
    endWord: {
      start: { node: lastWord.startContainer, offset: lastWord.startOffset },
      end: { node: lastWord.endContainer, offset: lastWord.endOffset },
    },
  };
}

function getVerseWordRange(verseText: HTMLElement): WordRange | null {
  const nodes = scriptureTextNodes(verseText);
  const text = nodes.map((node) => node.data).join("");
  const words = Array.from(text.matchAll(/\S+/g), (match) => ({ start: match.index, end: match.index + match[0].length }));
  const first = words[0];
  const last = words[words.length - 1];
  if (!first || !last) return null;

  const wordAt = (word: { start: number; end: number }): WordSelection => ({
    start: textPointAt(nodes, word.start, "start"),
    end: textPointAt(nodes, word.end, "end"),
  });
  return { startWord: wordAt(first), endWord: wordAt(last) };
}

function coversWholeVerses(selectedVerses: readonly SelectedVerse[], selectedText: string): boolean {
  if (!selectedVerses.length || !selectedText) return false;
  return normalizeSelectionText(selectedVerses.map((verse) => verse.text).join(" ")) === normalizeSelectionText(selectedText);
}

function dialogIsOpen() {
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')).some(
    (dialog) => !dialog.matches("[data-selection-popover='true']") && dialog.getClientRects().length > 0
  );
}

function getHighlightRectsFromRange(range: Range, container: HTMLElement | null): HighlightRect[] {
  if (!container) return [];
  return scriptureClientRects(range, container)
    .filter((rect) => rect.width > 0 || rect.height > 0)
    .map((rect) => ({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    }));
}

function triggerSelectionHaptic(pattern: number | number[] = 8) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  navigator.vibrate(pattern);
}

type UseChapterSelectionOptions = {
  verseListRef: RefObject<HTMLOListElement | null>;
  verses: readonly SelectedVerse[];
  overlayOpen: boolean;
  restoreKey: unknown;
  onLongPressStart: () => void;
  tapSelectsVerse?: boolean;
};

export function useChapterSelection({
  verseListRef,
  verses,
  overlayOpen,
  restoreKey,
  onLongPressStart,
  tapSelectsVerse = false,
}: UseChapterSelectionOptions) {
  const [selectionState, setSelectionState] = useState<ChapterSelectionState | null>(null);
  const [isSelectionGestureActive, setIsSelectionGestureActive] = useState(false);
  const [dismissedSelectionKey, setDismissedSelectionKey] = useState<string | null>(null);
  const [customMobileSelectionEnabled, setCustomMobileSelectionEnabled] = useState(false);
  const [isCustomTouchSelecting, setIsCustomTouchSelecting] = useState(false);
  const [customSelectionRects, setCustomSelectionRects] = useState<HighlightRect[]>([]);

  const pressBeganInVersesRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTouchIdRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const lastEdgeScrollAtRef = useRef(0);
  const lastScrollAtRef = useRef(0);
  const tappedVerseRef = useRef<HTMLElement | null>(null);
  const pressDismissesDialogRef = useRef(false);
  const customSelectionAnchorRef = useRef<WordSelection | null>(null);
  const customSelectionActiveRef = useRef(false);
  const customWordRangeRef = useRef<WordRange | null>(null);
  const activeHandleRef = useRef<HandleKind | null>(null);
  const selectionRestoreRef = useRef<VerseTextRange[] | null>(null);
  const onLongPressStartRef = useRef(onLongPressStart);
  useEffect(() => {
    onLongPressStartRef.current = onLongPressStart;
  }, [onLongPressStart]);

  const versesRef = useRef(verses);
  useEffect(() => {
    versesRef.current = verses;
  }, [verses]);

  const maybeAutoScrollDuringSelection = useCallback((clientY: number) => {
    if (typeof window === "undefined") return;
    const now = Date.now();
    if (now - lastEdgeScrollAtRef.current < 16) return;

    const viewportHeight = window.innerHeight;
    const maxScrollTop = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
    const currentScrollTop = window.scrollY;

    if (clientY <= MOBILE_SELECTION_EDGE_SCROLL_ZONE && currentScrollTop > 0) {
      window.scrollBy({ top: -MOBILE_SELECTION_EDGE_SCROLL_STEP, behavior: "auto" });
      lastEdgeScrollAtRef.current = now;
      return;
    }

    if (clientY >= viewportHeight - MOBILE_SELECTION_EDGE_SCROLL_ZONE && currentScrollTop < maxScrollTop) {
      window.scrollBy({ top: MOBILE_SELECTION_EDGE_SCROLL_STEP, behavior: "auto" });
      lastEdgeScrollAtRef.current = now;
    }
  }, []);

  const applyCustomWordRange = useCallback(
    (nextWordRange: WordRange, options?: { haptic?: boolean }) => {
      const range = createRangeFromWordRange(nextWordRange);
      const nextState = buildSelectionStateFromRange(range, verseListRef.current, versesRef.current);
      if (!nextState) return false;

      const prevWordRange = customWordRangeRef.current;
      customWordRangeRef.current = nextWordRange;
      setSelectionState(nextState);
      setCustomSelectionRects(getHighlightRectsFromRange(range, verseListRef.current));

      const changed =
        !prevWordRange ||
        !samePoint(prevWordRange.startWord.start, nextWordRange.startWord.start) ||
        !samePoint(prevWordRange.endWord.end, nextWordRange.endWord.end);
      if (changed && options?.haptic) {
        triggerSelectionHaptic();
      }
      return true;
    },
    [verseListRef]
  );

  const updateCustomSelectionFromTouch = useCallback(
    (activeTouch: { clientX: number; clientY: number } | null) => {
      if (!activeTouch) return;

      if (activeHandleRef.current) {
        if (!customWordRangeRef.current) return;
        maybeAutoScrollDuringSelection(activeTouch.clientY);
        const currentWord = getWordSelectionFromPoint(activeTouch.clientX, activeTouch.clientY, verseListRef.current);
        if (!currentWord) return;

        if (activeHandleRef.current === "start") {
          if (comparePoints(currentWord.start, customWordRangeRef.current.endWord.start) > 0) return;
          void applyCustomWordRange(
            { startWord: currentWord, endWord: customWordRangeRef.current.endWord },
            { haptic: true }
          );
        } else {
          if (comparePoints(currentWord.start, customWordRangeRef.current.startWord.start) < 0) return;
          void applyCustomWordRange(
            { startWord: customWordRangeRef.current.startWord, endWord: currentWord },
            { haptic: true }
          );
        }
        return;
      }

      if (customSelectionActiveRef.current) {
        const anchor = customSelectionAnchorRef.current;
        if (!anchor) return;
        maybeAutoScrollDuringSelection(activeTouch.clientY);
        const currentWord = getWordSelectionFromPoint(activeTouch.clientX, activeTouch.clientY, verseListRef.current);
        if (!currentWord) return;
        const nextWordRange = normalizeWordRange(anchor, currentWord);
        void applyCustomWordRange(nextWordRange, { haptic: true });
      }
    },
    [applyCustomWordRange, maybeAutoScrollDuringSelection, verseListRef]
  );

  const clearSelection = useCallback(() => {
    selectionRestoreRef.current = null;
    if (typeof window !== "undefined") {
      window.getSelection?.()?.removeAllRanges();
    }
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressTouchIdRef.current = null;
    longPressOriginRef.current = null;
    customSelectionAnchorRef.current = null;
    customSelectionActiveRef.current = false;
    customWordRangeRef.current = null;
    activeHandleRef.current = null;
    setIsCustomTouchSelecting(false);
    setCustomSelectionRects([]);
    setSelectionState(null);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    function syncCustomMobileSelectionMode() {
      const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
      setCustomMobileSelectionEnabled(isCoarsePointer && window.innerWidth < 1024);
    }

    syncCustomMobileSelectionMode();
    window.addEventListener("resize", syncCustomMobileSelectionMode);
    return () => {
      window.removeEventListener("resize", syncCustomMobileSelectionMode);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isCustomTouchSelecting) return;

    function findTrackedTouch(event: TouchEvent) {
      if (longPressTouchIdRef.current == null) return event.changedTouches[0] ?? null;
      return Array.from(event.changedTouches).find((touch) => touch.identifier === longPressTouchIdRef.current) ?? null;
    }

    function onWindowTouchMove(event: TouchEvent) {
      if (!activeHandleRef.current && !customSelectionActiveRef.current) return;
      const touch = findTrackedTouch(event);
      if (!touch) return;
      event.preventDefault();
      updateCustomSelectionFromTouch(touch);
    }

    function finishCustomTouchInteraction(event: TouchEvent) {
      if (longPressTouchIdRef.current != null && !findTrackedTouch(event)) return;
      if (activeHandleRef.current) activeHandleRef.current = null;
      if (customSelectionActiveRef.current) customSelectionActiveRef.current = false;
      setIsCustomTouchSelecting(false);
      longPressTouchIdRef.current = null;
    }

    window.addEventListener("touchmove", onWindowTouchMove, { passive: false });
    window.addEventListener("touchend", finishCustomTouchInteraction);
    window.addEventListener("touchcancel", finishCustomTouchInteraction);

    return () => {
      window.removeEventListener("touchmove", onWindowTouchMove);
      window.removeEventListener("touchend", finishCustomTouchInteraction);
      window.removeEventListener("touchcancel", finishCustomTouchInteraction);
    };
  }, [isCustomTouchSelecting, updateCustomSelectionFromTouch]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  useEffect(
    () =>
      suppressNativeSelectionMenu({
        contains: (node) => !!verseListRef.current && containsNode(verseListRef.current, node),
        owns: (range) => buildSelectionStateFromRange(range, verseListRef.current, versesRef.current) !== null,
      }),
    [verseListRef]
  );

  useLayoutEffect(() => {
    const ranges = selectionRestoreRef.current;
    if (!ranges || !verseListRef.current) return;
    const range = restoreVerseRange(verseListRef.current, ranges);
    if (range && customMobileSelectionEnabled && customWordRangeRef.current) {
      const wordRange = wordRangeFromVerseRanges(verseListRef.current, ranges);
      if (wordRange) {
        customWordRangeRef.current = wordRange;
        setCustomSelectionRects(getHighlightRectsFromRange(range, verseListRef.current));
      }
    } else if (range) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    selectionRestoreRef.current = null;
  }, [restoreKey, customMobileSelectionEnabled, verseListRef]);

  useEffect(() => {
    if (typeof document === "undefined") return;

    function syncSelectionState() {
      if (customMobileSelectionEnabled || customSelectionActiveRef.current || selectionRestoreRef.current) return;
      const nextSelectionState = getChapterSelectionState(window.getSelection?.() ?? null, verseListRef.current, verses);
      if (overlayOpen && !nextSelectionState) return;
      setSelectionState((prev) => {
        if (
          prev?.selectedText === nextSelectionState?.selectedText &&
          prev?.ranges.length === nextSelectionState?.ranges.length &&
          prev?.ranges.every((range, index) => {
            const next = nextSelectionState?.ranges[index];
            return next?.verse === range.verse && next.start === range.start && next.end === range.end && next.text === range.text;
          }) &&
          prev?.selectedWord === nextSelectionState?.selectedWord &&
          prev?.selectedBounds?.start === nextSelectionState?.selectedBounds?.start &&
          prev?.selectedBounds?.end === nextSelectionState?.selectedBounds?.end &&
          prev?.selectedVerses.length === nextSelectionState?.selectedVerses.length &&
          prev?.selectedVerses.every((verse, index) => verse.verse === nextSelectionState?.selectedVerses[index]?.verse) &&
          prev?.anchorRect?.top === nextSelectionState?.anchorRect?.top &&
          prev?.anchorRect?.left === nextSelectionState?.anchorRect?.left &&
          prev?.anchorRect?.width === nextSelectionState?.anchorRect?.width &&
          prev?.anchorRect?.height === nextSelectionState?.anchorRect?.height
        ) {
          return prev;
        }
        return nextSelectionState;
      });
    }

    syncSelectionState();
    document.addEventListener("selectionchange", syncSelectionState);
    window.addEventListener("resize", syncSelectionState);
    window.addEventListener("scroll", syncSelectionState, true);
    return () => {
      document.removeEventListener("selectionchange", syncSelectionState);
      window.removeEventListener("resize", syncSelectionState);
      window.removeEventListener("scroll", syncSelectionState, true);
    };
  }, [overlayOpen, customMobileSelectionEnabled, verses, verseListRef]);

  useEffect(() => watchSelectionGesture(setIsSelectionGestureActive), []);

  useEffect(() => {
    function recordScroll() {
      lastScrollAtRef.current = Date.now();
    }
    function recordOpenDialog() {
      pressDismissesDialogRef.current = dialogIsOpen();
    }
    window.addEventListener("scroll", recordScroll, { passive: true });
    window.addEventListener("pointerdown", recordOpenDialog, true);
    return () => {
      window.removeEventListener("scroll", recordScroll);
      window.removeEventListener("pointerdown", recordOpenDialog, true);
    };
  }, []);

  useEffect(() => {
    if (!overlayOpen || !customMobileSelectionEnabled) return;
    function remeasureWordRange() {
      if (customWordRangeRef.current) applyCustomWordRange(customWordRangeRef.current);
    }
    const layout = new ResizeObserver(remeasureWordRange);
    layout.observe(document.body);
    window.addEventListener("scroll", remeasureWordRange, { passive: true });
    return () => {
      layout.disconnect();
      window.removeEventListener("scroll", remeasureWordRange);
    };
  }, [overlayOpen, customMobileSelectionEnabled, applyCustomWordRange]);

  useEffect(() => {
    function finishVersePress(event: PointerEvent) {
      const pressBeganInVerses = pressBeganInVersesRef.current;
      pressBeganInVersesRef.current = false;
      if (!pressBeganInVerses && !verseListRef.current?.contains(event.target as Node | null)) return;
      if (getChapterSelectionState(window.getSelection(), verseListRef.current, verses)) setDismissedSelectionKey(null);
    }

    window.addEventListener("pointerup", finishVersePress);
    window.addEventListener("pointercancel", finishVersePress);

    return () => {
      window.removeEventListener("pointerup", finishVersePress);
      window.removeEventListener("pointercancel", finishVersePress);
    };
  }, [verses, verseListRef]);

  const selectedText = selectionState?.selectedText ?? "";
  const selectedVerses = useMemo(() => selectionState?.selectedVerses ?? [], [selectionState]);
  const hasSelection = selectedVerses.length > 0;
  const selectedVerseKey =
    selectionState?.ranges.map((range) => `${range.verse}:${range.start}:${range.end}`).join(",") ?? "";
  const showSelectionActions =
    hasSelection && !isSelectionGestureActive && !isCustomTouchSelecting && (!overlayOpen || selectedVerseKey !== dismissedSelectionKey);
  const singleSelectedWord = useMemo(() => extractSingleSelectedWord(selectedText), [selectedText]);
  const canExploreWord = hasSelection && !!singleSelectedWord;
  const selectedBounds = selectionState?.selectedBounds ?? null;
  const selectionPopoverAnchor = selectionState?.anchorRect ?? null;
  const selectionCoversWholeVerses = useMemo(
    () => coversWholeVerses(selectedVerses, selectedText),
    [selectedText, selectedVerses]
  );
  const selectedVerseNumbers = useMemo(() => selectedVerses.map((verse) => verse.verse), [selectedVerses]);

  useEffect(() => {
    if (!hasSelection) return;

    function isInsideSelection(clientX: number, clientY: number) {
      const customRange = customWordRangeRef.current;
      const nativeSelection = window.getSelection();
      const range = customRange
        ? createRangeFromWordRange(customRange)
        : nativeSelection?.rangeCount
          ? nativeSelection.getRangeAt(0)
          : null;
      if (!range) return false;
      return Array.from(range.getClientRects()).some(
        (rect) =>
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top - SELECTION_LINE_GAP &&
          clientY <= rect.bottom + SELECTION_LINE_GAP
      );
    }

    function onPointerDown(event: PointerEvent) {
      if (isCustomTouchSelecting || activeHandleRef.current || customSelectionActiveRef.current) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-selection-popover='true']")) return;
      if (target.closest("[data-selection-handle='true']")) return;
      if (customMobileSelectionEnabled || event.pointerType === "touch") {
        if (isInsideSelection(event.clientX, event.clientY)) return;
      } else if (target.closest("[data-verse-selectable='true']")) return;
      if (overlayOpen) setDismissedSelectionKey(selectedVerseKey);
      else clearSelection();
    }

    function onTouchStartOutside(event: TouchEvent) {
      if (isCustomTouchSelecting || activeHandleRef.current || customSelectionActiveRef.current) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-selection-popover='true']")) return;
      if (target.closest("[data-selection-handle='true']")) return;
      const touch = event.changedTouches[0];
      if (touch && isInsideSelection(touch.clientX, touch.clientY)) return;
      if (overlayOpen) setDismissedSelectionKey(selectedVerseKey);
      else clearSelection();
    }

    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (overlayOpen) setDismissedSelectionKey(selectedVerseKey);
      else clearSelection();
    }

    function onScrollDismiss() {
      if (isSelectionGestureActive || isCustomTouchSelecting || activeHandleRef.current || customSelectionActiveRef.current) return;
      if (overlayOpen) setDismissedSelectionKey(selectedVerseKey);
      else clearSelection();
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("touchstart", onTouchStartOutside, true);
    window.addEventListener("keydown", onEscape);
    window.addEventListener("scroll", onScrollDismiss, { passive: true });
    window.addEventListener("resize", onScrollDismiss, { passive: true });

    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("touchstart", onTouchStartOutside, true);
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("scroll", onScrollDismiss);
      window.removeEventListener("resize", onScrollDismiss);
    };
  }, [hasSelection, isCustomTouchSelecting, isSelectionGestureActive, overlayOpen, customMobileSelectionEnabled, selectedVerseKey, clearSelection]);

  const onTouchStart = useCallback(
    (e: ReactTouchEvent, onLongPressActivated: () => void) => {
      tappedVerseRef.current = null;
      if (e.touches.length !== 1) {
        if (longPressTimerRef.current !== null) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        longPressOriginRef.current = null;
        if (!activeHandleRef.current && !customSelectionActiveRef.current) {
          longPressTouchIdRef.current = null;
        }
        return;
      }
      if (!customMobileSelectionEnabled) return;
      if (activeHandleRef.current || customSelectionActiveRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-verse-selectable='true']")) return;
      if (target.closest("[data-selection-handle='true']")) return;
      if (target.closest("button, a, input, textarea, select, [role='button']")) return;

      const settled = Date.now() - lastScrollAtRef.current > TAP_AFTER_SCROLL_DELAY;
      if (tapSelectsVerse && settled && !overlayOpen && !pressDismissesDialogRef.current && !dialogIsOpen()) {
        tappedVerseRef.current =
          target.closest<HTMLElement>("[data-verse-text]") ??
          target.closest("[data-verse-selectable='true']")?.querySelector<HTMLElement>("[data-verse-text]") ??
          null;
      }

      const t = e.changedTouches[0];
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }

      longPressTouchIdRef.current = t.identifier;
      longPressOriginRef.current = { x: t.clientX, y: t.clientY };
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        tappedVerseRef.current = null;
        const wordSelection = getWordSelectionFromPoint(t.clientX, t.clientY, verseListRef.current);
        if (!wordSelection) return;
        const nextWordRange = normalizeWordRange(wordSelection, wordSelection);

        customWordRangeRef.current = null;
        if (!applyCustomWordRange(nextWordRange, { haptic: false })) return;
        customSelectionAnchorRef.current = wordSelection;
        customSelectionActiveRef.current = true;
        setIsCustomTouchSelecting(true);
        onLongPressStartRef.current();
        window.getSelection?.()?.removeAllRanges();
        triggerSelectionHaptic(10);
        onLongPressActivated();
      }, 360);
    },
    [applyCustomWordRange, customMobileSelectionEnabled, overlayOpen, tapSelectsVerse, verseListRef]
  );

  const selectTappedVerse = useCallback(
    (verseText: HTMLElement, x: number, y: number) => {
      const container = verseListRef.current;
      if (!container?.contains(verseText)) return false;
      const current = customWordRangeRef.current;
      if (!current) {
        const verseRange = getVerseWordRange(verseText);
        return !!verseRange && applyCustomWordRange(verseRange, { haptic: true });
      }
      const word = selectionCoversWholeVerses ? getWordSelectionFromPoint(x, y, container) : null;
      if (word) return applyCustomWordRange(normalizeWordRange(word, word), { haptic: true });
      clearSelection();
      return true;
    },
    [applyCustomWordRange, clearSelection, selectionCoversWholeVerses, verseListRef]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent): boolean => {
      const trackedTouch =
        longPressTouchIdRef.current == null
          ? null
          : Array.from(e.changedTouches).find((touch) => touch.identifier === longPressTouchIdRef.current) ?? null;

      if (activeHandleRef.current || customSelectionActiveRef.current) {
        if (trackedTouch) {
          e.preventDefault();
          updateCustomSelectionFromTouch(trackedTouch);
        }
        return true;
      }

      if (customMobileSelectionEnabled && longPressTimerRef.current !== null) {
        if (e.touches.length > 1) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
          longPressOriginRef.current = null;
          longPressTouchIdRef.current = null;
          return false;
        }
        if (longPressOriginRef.current && trackedTouch) {
          const dx = trackedTouch.clientX - longPressOriginRef.current.x;
          const dy = trackedTouch.clientY - longPressOriginRef.current.y;
          if (Math.hypot(dx, dy) > TAP_MOVE_TOLERANCE) tappedVerseRef.current = null;
          if (Math.hypot(dx, dy) > 10) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
            longPressOriginRef.current = null;
            longPressTouchIdRef.current = null;
          }
        }
      }
      return false;
    },
    [customMobileSelectionEnabled, updateCustomSelectionFromTouch]
  );

  const onTouchEnd = useCallback((e?: ReactTouchEvent): boolean => {
    if (
      e &&
      longPressTouchIdRef.current != null &&
      !Array.from(e.changedTouches).some((touch) => touch.identifier === longPressTouchIdRef.current)
    ) {
      return Boolean(activeHandleRef.current || customSelectionActiveRef.current);
    }

    const touch = e?.changedTouches[0];
    const origin = longPressOriginRef.current;
    const stayedPut =
      !!touch && !!origin && Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) <= TAP_MOVE_TOLERANCE;
    const tappedVerse =
      longPressTimerRef.current !== null && stayedPut && e?.touches.length === 0 ? tappedVerseRef.current : null;
    tappedVerseRef.current = null;

    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;

    if (activeHandleRef.current) {
      activeHandleRef.current = null;
      setIsCustomTouchSelecting(false);
      longPressTouchIdRef.current = null;
      return true;
    }

    if (customSelectionActiveRef.current) {
      setIsCustomTouchSelecting(false);
      customSelectionActiveRef.current = false;
      longPressTouchIdRef.current = null;
      return true;
    }

    longPressTouchIdRef.current = null;
    if (e && touch && tappedVerse && selectTappedVerse(tappedVerse, touch.clientX, touch.clientY)) {
      if (e.cancelable) e.preventDefault();
      return true;
    }
    return false;
  }, [selectTappedVerse]);

  const onTouchCancel = useCallback((e?: ReactTouchEvent) => {
    if (
      e &&
      longPressTouchIdRef.current != null &&
      !Array.from(e.changedTouches).some((touch) => touch.identifier === longPressTouchIdRef.current)
    ) {
      return;
    }
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    if (activeHandleRef.current || customSelectionActiveRef.current) {
      activeHandleRef.current = null;
      customSelectionActiveRef.current = false;
      setIsCustomTouchSelecting(false);
    }
    longPressTouchIdRef.current = null;
  }, []);

  const beginHandleDrag = useCallback((kind: HandleKind, event: ReactTouchEvent) => {
    event.stopPropagation();
    event.preventDefault();
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;
      if (!activeHandleRef.current && !customSelectionActiveRef.current) {
        longPressTouchIdRef.current = null;
      }
    }
    if (activeHandleRef.current || customSelectionActiveRef.current) return;
    if (event.touches.length > 1) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    activeHandleRef.current = kind;
    longPressTouchIdRef.current = touch.identifier;
    setIsCustomTouchSelecting(true);
    triggerSelectionHaptic(10);
    lastEdgeScrollAtRef.current = 0;
  }, []);

  const onVerseListPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLOListElement>) => {
      const target = event.target as HTMLElement | null;
      if (event.button !== 0 || !target?.closest("[data-verse-selectable='true']")) return;
      if (target.closest("button, a, input, textarea, select, [role='button']")) return;
      setDismissedSelectionKey(selectedVerseKey);
      pressBeganInVersesRef.current = true;
    },
    [selectedVerseKey]
  );

  const dismissCurrentSelection = useCallback(() => {
    setDismissedSelectionKey(selectedVerseKey);
  }, [selectedVerseKey]);

  const queueSelectionRestore = useCallback(() => {
    selectionRestoreRef.current = selectionState?.ranges ?? null;
  }, [selectionState]);

  const cancelSelectionRestore = useCallback(() => {
    selectionRestoreRef.current = null;
  }, []);

  const startHandleRect = customSelectionRects[0] ?? null;
  const endHandleRect = customSelectionRects[customSelectionRects.length - 1] ?? null;

  return {
    selectionState,
    selectedText,
    selectedVerses,
    selectedVerseNumbers,
    hasSelection,
    selectedVerseKey,
    showSelectionActions,
    singleSelectedWord,
    canExploreWord,
    selectedBounds,
    selectionPopoverAnchor,
    selectionCoversWholeVerses,
    isSelectionGestureActive,
    customMobileSelectionEnabled,
    isCustomTouchSelecting,
    customSelectionRects,
    startHandleRect,
    endHandleRect,
    clearSelection,
    dismissCurrentSelection,
    queueSelectionRestore,
    cancelSelectionRestore,
    onVerseListPointerDown,
    beginHandleDrag,
    touch: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
  };
}
