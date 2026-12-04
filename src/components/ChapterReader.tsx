"use client";

import { blockToMarkdown } from "../../convex/noteJournal";
import { useAddToNote } from "@/features/comeFollowMe/useAddToNote";
import { useFaithTradition } from "@/lib/useFaithTradition";

import { faGear } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Suspense, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, TouchEvent as ReactTouchEvent } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import VerseResourcesPanel, { DESKTOP_QUERY as RESOURCES_SIDEBAR_QUERY } from "./VerseResourcesPanel";
import VerseActionBar from "./VerseActionBar";
import { useChapterNavigation, usePageCoveredByChapterNavigation } from "./ChapterNavigation";
import {
  ChapterHeader,
  ChapterSimpleNav,
  ChapterTitle,
  ChapterTextBoundary,
  ChapterTextPending,
  READER_HEADER_BUTTON_CLASS,
  chapterLogOptions,
} from "./ChapterReaderChrome";
import WordStudyPanel from "./WordStudyPanel";
import ChapterDesktopNav from "./ChapterDesktopNav";
import { useAuth } from "@/lib/auth";
import type { Footnote } from "@/lib/openscripture";
import { loadChapter } from "@/lib/chapterClient";
import { runIdleQueue } from "@/lib/chapterRequestCache";
import { scheduleIdleTask } from "@/lib/idle";
import { alignInlineDiffSlices } from "@/lib/verseInlineDiff";
import { normalizeScriptureVolume } from "@/lib/scriptureVolumes";
import { useComparisonChapters } from "./useComparisonChapters";
import { useJstExcerpts } from "./useJstExcerpts";
import JstExcerptCard from "./JstExcerptCard";
import JstVerseText, { JstPassageStatus } from "./JstVerseText";
import { VerseColumnsHeader, VerseColumnsRow, verseColumnsScopeStyle, type VerseColumn, type VerseComparisonCell } from "./VerseColumns";
import { normalizeCompareText, readTranslationVerse } from "@/lib/verseComparison";
import { readJstChapter } from "@/lib/jst";
import { useJstPreference } from "@/lib/jstPreference";
import ReaderSettings from "./ReaderSettings";
import { useReaderPreferences } from "@/lib/useReaderPreferences";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { useMyReadingLog, useTrackLastPosition } from "@/features/reading/useReadingProgress";
import { scriptureLinksForChapter } from "../../convex/noteScriptureLinks";
import { chapterReadPassages, hasReaderNote } from "@/features/notes/chapterReadStatus";
import { useJournalEntryActions } from "@/features/notes/useJournalEntryActions";
import type { JournalEntry, ReadingLogRow } from "@/features/notes/journal";
import NoteSourceRegistrar from "@/features/notes/NoteSourceRegistrar";
import type { ReadingLogOption } from "@/features/notes/ReadingChip";
import { useConvexSignedIn } from "@/features/notes/useConvexSignedIn";
import { usePassagePreview } from "@/features/comeFollowMe/PassagePreview.tsx";
import type { PassageTarget } from "@/features/comeFollowMe/passagePreview";
import VerseInsightMarker, { groupVerseInsightRefsByVerse, type VerseInsightRef } from "@/features/insights/VerseInsightMarker";
import { BIBLE_TRANSLATION_OPTIONS } from "@/lib/bibleCanon";
import { FEATURED_BIBLES } from "@/lib/translationCatalog";
import type { ChapterChrome } from "@/lib/browseRoutes";
import { ensureBrowserScriptureStorage } from "@/lib/browserScriptureStorage";
import { buildShareUrl, formatPassageReference } from "@/lib/passageShare";
import { getBookLabel } from "@/features/reading/scriptureCatalog";
import { useChapterAnnotations } from "@/features/annotations/useChapterAnnotations";
import { useVerseQuickMarks } from "@/features/annotations/useVerseQuickMarks";
import VerseAnnotationEditor from "@/features/annotations/VerseAnnotationEditor";
import VerseMarkedText from "@/features/annotations/VerseMarkedText";
import {
  annotationChapter,
  annotationHighlightClass,
  highlightOf,
  selectionMarks,
  verseMarkAttributes,
  type VerseAnnotation,
} from "@/features/annotations/verseAnnotations";
import { selectedVersePassages } from "@/lib/verseSelection";
import { useChapterSelection } from "@/features/reader/useChapterSelection";
import { parseBrowseHref, useChapterSwipeNav } from "@/features/reader/useChapterSwipeNav";
import { api } from "../../convex/_generated/api";

type Verse = { verse: number; text: string; footnotes?: Footnote[] };
export type ChapterContent = { reference: string; translation?: string; translationNotice?: string; verses: Verse[] };
const NO_OVERLAYS: string[] = [];
const NO_VERSES: Verse[] = [];
const COMPARE_COLOR_CLASSES = [
  "text-sky-700 dark:text-sky-300",
  "text-emerald-700 dark:text-emerald-300",
  "text-lime-700 dark:text-lime-300",
  "text-rose-700 dark:text-rose-300",
  "text-cyan-700 dark:text-cyan-300",
  "text-fuchsia-700 dark:text-fuchsia-300",
];

function formatTranslationShortLabel(translationId: string | undefined): string {
  if (!translationId) return "UNKNOWN";
  if (translationId.toLowerCase() === "lds") return "LDS";
  return FEATURED_BIBLES.find((item) => item.id.toLowerCase() === translationId.toLowerCase())?.shortLabel ?? translationId.toUpperCase();
}

function renderInlineDiff(
  primaryText: string,
  compareText: string,
  primaryColorClass: string,
  compareColorClass: string
): ReactNode {
  return alignInlineDiffSlices(primaryText, compareText).map((slice, index) => {
    if (slice.kind === "equal") {
      return <span key={`seg-eq-${index}`}>{slice.primary}</span>;
    }
    return (
      <span key={`seg-change-${index}`} className="inline-flex items-baseline gap-1.5 mx-0.5">
        {slice.primary ? (
          <span className={`px-0.5 ${primaryColorClass}`}>{slice.primary}</span>
        ) : (
          <span data-verse-ignore className="text-foreground/35">-</span>
        )}
        <span data-verse-ignore className="text-foreground/40">/</span>
        {slice.compare ? (
          <span data-verse-ignore className={`px-0.5 ${compareColorClass}`}>
            {slice.compare}
          </span>
        ) : (
          <span data-verse-ignore className="text-foreground/35">-</span>
        )}
      </span>
    );
  });
}

function ChapterText({
  content,
  onReady,
  children,
}: {
  content: Promise<ChapterContent>;
  onReady: (content: ChapterContent) => void;
  children: (verses: Verse[]) => ReactNode;
}) {
  const resolved = use(content);
  const [entering, setEntering] = useState(true);
  useLayoutEffect(() => {
    onReady(resolved);
  }, [resolved, onReady]);
  return (
    <div
      className={entering ? "chapter-text-enter" : undefined}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setEntering(false);
      }}
    >
      {children(resolved.verses)}
    </div>
  );
}

export default function ChapterReader({
  chrome,
  content: contentPromise,
  translationControls,
  primaryTranslation: primaryTranslationProp,
  overlayTranslations = NO_OVERLAYS,
}: {
  chrome: ChapterChrome;
  content: Promise<ChapterContent>;
  translationControls?: ReactNode;
  primaryTranslation?: string;
  overlayTranslations?: string[];
}) {
  const { volumeSlug: volume, book, chapter, breadcrumbs, prevHref, nextHref } = chrome;
  const [content, setContent] = useState<ChapterContent | null>(null);
  const textReady = content !== null;
  const verses = content?.verses ?? NO_VERSES;
  const reference = (!chrome.catalogued && content?.reference) || chrome.reference;
  const primaryTranslation = primaryTranslationProp ?? content?.translation;
  const pageCovered = usePageCoveredByChapterNavigation();
  const { compareChapters, translationNotices, pendingTranslations } = useComparisonChapters(
    volume,
    book,
    chapter,
    textReady ? overlayTranslations : NO_OVERLAYS
  );
  const overlayList = overlayTranslations.join(",");
  const { showLdsContent } = useFaithTradition();
  const [savedJstEnabled] = useJstPreference();
  const jstEnabled = savedJstEnabled && showLdsContent;
  const jst = useJstExcerpts(volume, book, chapter, jstEnabled && textReady && primaryTranslation === "lds");
  const jstReading = useMemo(() => readJstChapter(jst.status === "ready" ? jst.excerpts : [], verses), [jst, verses]);
  const jstOmitsWording = useMemo(
    () => Array.from(jstReading.rows.values()).some((row) => row.pieces.some((piece) => piece.kind === "omitted")),
    [jstReading]
  );
  const [showJstOmitted, setShowJstOmitted] = useState(false);
  const { user } = useAuth();
  const { ready: convexReady } = useConvexSignedIn();
  const { openBuilder, activeDraftId, switchDraft, drafts, setSheetOpen, markNavigation, navigationEpoch } =
    useInsightBuilder();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const readingLog = useMyReadingLog();
  const { openReadingEntry } = useJournalEntryActions();
  const [readingOpenError, setReadingOpenError] = useState<string | null>(null);
  const readPassages = useMemo(
    () => chapterReadPassages(readingLog ?? [], { volume, book, chapter }, verses.map((v) => v.verse)),
    [readingLog, volume, book, chapter, verses]
  );
  async function openReading(readingId: string) {
    const reading = readingLog?.find((row) => row.id === readingId);
    if (!reading) return;
    setReadingOpenError(null);
    markNavigation();
    const epoch = navigationEpoch();
    const failed = () => {
      if (mountedRef.current) setReadingOpenError("Couldn't open this reading log. Please try again.");
    };
    try {
      const draftId = reading.note_id ?? (await openReadingEntry(reading.id)).id;
      if (!mountedRef.current || navigationEpoch() !== epoch) return;
      if (draftId !== activeDraftId) switchDraft(draftId).catch(failed);
      openBuilder();
      if (window.matchMedia("(max-width: 1023px)").matches) setSheetOpen(true);
    } catch {
      failed();
    }
  }
  useTrackLastPosition(volume, book, chapter);
  const chapterAnnotationData = useChapterAnnotations(volume, book, chapter);
  const { prefs, update: updatePrefs } = useReaderPreferences();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const router = useRouter();
  const navigateToChapter = useChapterNavigation();
  const [openResources, setOpenResources] = useState(false);
  const [openExplorer, setOpenExplorer] = useState(false);
  const [isAtTop, setIsAtTop] = useState(true);
  const [jumpHighlightVerse, setJumpHighlightVerse] = useState<number | null>(null);
  const [annotationEditorVerse, setAnnotationEditorVerse] = useState<number | null>(null);
  const jumpHighlightTimeout = useRef<number | null>(null);
  const overlayOpen = openResources || openExplorer;
  const layoutGridRef = useRef<HTMLDivElement | null>(null);
  const scriptureColumnRef = useRef<HTMLDivElement | null>(null);
  const settingsAnchorRef = useRef<HTMLDivElement | null>(null);
  const verseListRef = useRef<HTMLOListElement | null>(null);
  const [desktopScriptureOffset, setDesktopScriptureOffset] = useState(0);

  const selection = useChapterSelection({
    verseListRef,
    verses,
    overlayOpen,
    restoreKey: chapterAnnotationData,
    onLongPressStart: () => {
      setOpenResources(false);
      setOpenExplorer(false);
    },
  });

  const swipe = useChapterSwipeNav({
    prevHref,
    nextHref,
    onNavigate: navigateToChapter,
  });

  const myInsightRefs = useQuery(
    api.insights.listMyScriptureRefsForChapter,
    convexReady ? { volume, book, chapter } : "skip"
  ) as VerseInsightRef[] | undefined;
  const journalEntries = useQuery(api.insights.listMyJournal, convexReady ? {} : "skip") as JournalEntry[] | undefined;
  const insightRefsByVerse = useMemo(() => {
    const reflections = new Map(
      journalEntries?.flatMap((entry) => (entry.kind === "note" ? [[entry.id, entry.has_reflection] as const] : [])) ?? []
    );
    const notes = new Map(
      drafts.filter((draft) => hasReaderNote({ ...draft, has_reflection: reflections.get(draft.id) })).map((draft) => [draft.id, draft])
    );
    const refs = (myInsightRefs ?? []).filter((ref) => notes.has(ref.draftId));
    if (!user) {
      for (const draft of notes.values()) {
        if (draft.status === "archived") continue;
        for (const ref of scriptureLinksForChapter(draft.markdown_body ?? "", { volume, book, chapter })) {
          refs.push({ draftId: draft.id, draftTitle: draft.title, ...ref, status: draft.status });
        }
      }
    }
    return groupVerseInsightRefsByVerse(refs);
  }, [myInsightRefs, journalEntries, drafts, user, volume, book, chapter]);

  useEffect(() => {
    if (!textReady) return;
    const nextInfo = parseBrowseHref(nextHref);
    const tasks: Array<() => unknown> = [];
    if (nextHref) tasks.push(() => router.prefetch(nextHref));
    if (nextInfo && overlayList) {
      overlayList.split(",").forEach((translation) => {
        tasks.push(() => loadChapter({ volume: nextInfo.volume, book: nextInfo.book, chapter: nextInfo.chapter, translation }));
      });
    }
    if (prevHref) tasks.push(() => router.prefetch(prevHref));
    return runIdleQueue(tasks, scheduleIdleTask);
  }, [textReady, nextHref, prevHref, overlayList, router]);

  useEffect(() => {
    if (!textReady) return;
    return scheduleIdleTask(() => {
      void ensureBrowserScriptureStorage();
    });
  }, [textReady]);

  const {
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
  } = selection;

  const wordStudyContext = useMemo(() => ({ volume, book, chapter }), [volume, book, chapter]);
  const showInsightAction = hasSelection && !canExploreWord;
  const hasSidebarPanelOpen = openResources || (openExplorer && canExploreWord);
  const pathname = usePathname();
  const readingLogOptions = useMemo<ReadingLogOption[]>(
    () => chapterLogOptions({ volumeSlug: volume, book, chapter }, reference, pathname, textReady ? verses.length : undefined),
    [reference, pathname, volume, book, chapter, textReady, verses.length]
  );
  const compareByTranslation = useMemo(() => {
    const nextMap = new Map<string, Map<number, string>>();
    compareChapters.forEach((chapterData) => {
      if (!chapterData.translation) return;
      const byVerse = new Map<number, string>();
      chapterData.verses.forEach((item) => {
        byVerse.set(item.verse, item.text);
      });
      nextMap.set(chapterData.translation, byVerse);
    });
    return nextMap;
  }, [compareChapters]);
  const primaryTranslationLabel =
    !showLdsContent && primaryTranslation?.toLowerCase() === "lds" ? "KJV" : formatTranslationShortLabel(primaryTranslation);
  const translationNameById = useMemo(() => {
    const next = new Map<string, string>();
    next.set("lds", showLdsContent ? "King James Bible (LDS edition)" : "King James Bible");
    FEATURED_BIBLES.forEach((option) => next.set(option.id, option.label));
    BIBLE_TRANSLATION_OPTIONS.forEach((option) => {
      next.set(option.id, option.label);
    });
    return next;
  }, [showLdsContent]);
  const compareLegend = useMemo(
    () =>
      Array.from(compareByTranslation.keys()).map((translationId, index) => ({
        translationId,
        label: formatTranslationShortLabel(translationId),
        title: translationNameById.get(translationId) ?? translationId.toUpperCase(),
        colorClass: COMPARE_COLOR_CLASSES[index % COMPARE_COLOR_CLASSES.length],
      })),
    [compareByTranslation, translationNameById]
  );
  const hasCompareSelections = compareByTranslation.size > 0;
  const hasJstColumn = jstReading.rows.size > 0;
  const sideBySide = prefs.comparisonView === "sideBySide" && (hasCompareSelections || hasJstColumn);
  const primaryColumn: VerseColumn = {
    key: "primary",
    label: hasJstColumn ? "KJV" : primaryTranslationLabel,
    title: translationNameById.get(primaryTranslation ?? "") ?? primaryTranslationLabel,
    colorClass: "text-amber-700 dark:text-amber-300",
  };
  const comparisonColumns: VerseColumn[] = [
    ...(hasJstColumn
      ? [{ key: "jst", label: "JST", title: "Joseph Smith Translation", colorClass: "text-[color:var(--foreground-muted)]" }]
      : []),
    ...compareLegend.map((item) => ({ key: item.translationId, label: item.label, title: item.title, colorClass: item.colorClass })),
  ];
  const shareHref =
    selectedVerses.length > 0 ? buildShareUrl({ volume, book, chapter, verses: selectedVerseNumbers }) : null;
  const annotationsByVerse = useMemo(() => chapterAnnotationData?.by_verse ?? {}, [chapterAnnotationData]);
  const myAnnotationByVerse = useMemo(() => {
    const out = new Map<number, VerseAnnotation>();
    Object.entries(annotationsByVerse).forEach(([verseKey, items]) => {
      const mine = (items ?? []).find((item) => item.is_mine);
      const verse = Number(verseKey);
      if (mine && Number.isFinite(verse)) out.set(verse, mine);
    });
    return out;
  }, [annotationsByVerse]);

  const selectedMarks = useMemo(
    () => selectionMarks(selectedVerseNumbers.map((verse) => myAnnotationByVerse.get(verse)), selectionState?.ranges),
    [selectedVerseNumbers, myAnnotationByVerse, selectionState?.ranges]
  );
  const { quickMarks, pending: quickMarkPending } = useVerseQuickMarks({
    selectionKey: selectedVerseKey,
    marks: selectedMarks,
    writes: [{ target: annotationChapter(volume, book, chapter), verses: selectedVerseNumbers, ranges: selectionState?.ranges }],
    loaded: chapterAnnotationData !== undefined,
    fallbackPresets: prefs.markPresets,
    beforeSave: queueSelectionRestore,
    onSaveError: cancelSelectionRestore,
  });
  const noteVerse = selectedBounds?.start ?? null;
  const noteVerseHasNote = noteVerse !== null && !!myAnnotationByVerse.get(noteVerse)?.body;
  const noteActionLabel = noteVerseHasNote ? "Edit your note" : "Write a note";

  const addToNote = useAddToNote(
    JSON.stringify(selectionState?.ranges ?? []),
    () =>
      selectedVersePassages(selectionState?.ranges ?? [])
        .map((passage) =>
          blockToMarkdown({
            type: "scripture",
            text: passage.text,
            scriptureRef: {
              volume,
              book,
              chapter,
              verseStart: passage.verseStart,
              verseEnd: passage.verseEnd,
              reference: formatPassageReference(
                getBookLabel(volume, book),
                chapter,
                Array.from({ length: passage.verseEnd - passage.verseStart + 1 }, (_, index) => passage.verseStart + index)
              ),
            },
          })
        )
        .join("\n\n"),
    clearSelection
  );

  function onOpenAnnotation() {
    if (!hasSelection || !selectedBounds) return;
    if (!noteVerseHasNote) {
      addToNote.onInsight();
      return;
    }
    if (quickMarkPending) return;
    setAnnotationEditorVerse(selectedBounds.start);
  }

  const [prevHasSelection, setPrevHasSelection] = useState(hasSelection);
  if (prevHasSelection !== hasSelection) {
    setPrevHasSelection(hasSelection);
    setOpenResources(false);
    setOpenExplorer(false);
  }

  useEffect(() => {
    function syncTopState() {
      setIsAtTop(window.scrollY <= 8);
    }
    syncTopState();
    window.addEventListener("scroll", syncTopState, { passive: true });
    return () => window.removeEventListener("scroll", syncTopState);
  }, []);

  useLayoutEffect(() => {
    function updateDesktopScriptureOffset() {
      if (typeof window === "undefined" || window.innerWidth < 1024 || !hasSidebarPanelOpen) {
        setDesktopScriptureOffset(0);
        return;
      }
      const layoutGridEl = layoutGridRef.current;
      const scriptureColumnEl = scriptureColumnRef.current;
      if (!layoutGridEl || !scriptureColumnEl) {
        setDesktopScriptureOffset(0);
        return;
      }

      const style = window.getComputedStyle(layoutGridEl);
      const columnMatches = Array.from(style.gridTemplateColumns.matchAll(/(-?\d*\.?\d+)px/g));
      if (columnMatches.length < 2) {
        setDesktopScriptureOffset(0);
        return;
      }

      const sidebarWidth = Number(columnMatches[0][1]);
      const scriptureTrackWidth = Number(columnMatches[1][1]);
      const columnGap = Number.parseFloat(style.columnGap || "0") || 0;
      const scriptureWidth = scriptureColumnEl.getBoundingClientRect().width;
      const maxShiftWithinTrack = Math.max(0, (scriptureTrackWidth - scriptureWidth) / 2);
      const shiftNeededToCenter = (sidebarWidth + columnGap) / 2;
      const nextOffset = Math.round(Math.max(0, Math.min(shiftNeededToCenter, maxShiftWithinTrack)));
      setDesktopScriptureOffset((prev) => (Math.abs(prev - nextOffset) < 0.5 ? prev : nextOffset));
    }

    updateDesktopScriptureOffset();
    window.addEventListener("resize", updateDesktopScriptureOffset);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        updateDesktopScriptureOffset();
      });
      if (layoutGridRef.current) resizeObserver.observe(layoutGridRef.current);
      if (scriptureColumnRef.current) resizeObserver.observe(scriptureColumnRef.current);
    }

    return () => {
      window.removeEventListener("resize", updateDesktopScriptureOffset);
      resizeObserver?.disconnect();
    };
  }, [hasSidebarPanelOpen]);

  useEffect(() => {
    function markJumpVerse(verse: number) {
      setJumpHighlightVerse(verse);
      if (jumpHighlightTimeout.current !== null) {
        window.clearTimeout(jumpHighlightTimeout.current);
      }
      jumpHighlightTimeout.current = window.setTimeout(() => {
        setJumpHighlightVerse(null);
        jumpHighlightTimeout.current = null;
      }, 1800);
    }

    function applyHashJump() {
      const hashMatch = window.location.hash.match(/^#v-(\d+)$/);
      if (!hashMatch) return;
      const verse = Number(hashMatch[1]);
      if (!Number.isFinite(verse) || verse <= 0) return;
      const target = verseListRef.current?.querySelector<HTMLElement>(`[id="v-${verse}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      markJumpVerse(verse);
    }

    function onQuickNavJump(event: Event) {
      const detail = (event as CustomEvent<{ verse?: number }>).detail;
      const verse = Number(detail?.verse);
      if (!Number.isFinite(verse) || verse <= 0) return;
      markJumpVerse(verse);
    }

    applyHashJump();
    window.addEventListener("hashchange", applyHashJump);
    window.addEventListener("quick-nav-jump", onQuickNavJump as EventListener);
    return () => {
      window.removeEventListener("hashchange", applyHashJump);
      window.removeEventListener("quick-nav-jump", onQuickNavJump as EventListener);
      if (jumpHighlightTimeout.current !== null) {
        window.clearTimeout(jumpHighlightTimeout.current);
      }
    };
  }, [textReady]);

  function onTouchStart(e: ReactTouchEvent) {
    swipe.onTouchStart(e);
    selection.touch.onTouchStart(e, swipe.cancelTouch);
  }

  function onTouchMove(e: ReactTouchEvent) {
    if (selection.touch.onTouchMove(e)) return;
    swipe.onTouchMove(e);
  }

  function onTouchEnd(e: ReactTouchEvent) {
    if (selection.touch.onTouchEnd(e)) {
      swipe.cancelTouch();
      return;
    }
    swipe.onTouchEnd(e);
  }

  function onTouchCancel(e: ReactTouchEvent) {
    selection.touch.onTouchCancel(e);
    swipe.onTouchCancel(e);
  }

  function onOpenExplore() {
    if (!canExploreWord) return;
    dismissCurrentSelection();
    setOpenResources(false);
    setOpenExplorer(true);
  }

  const canonicalVolume = normalizeScriptureVolume(volume);
  const previewLocal = useMemo(
    () => (textReady ? [{ volume: canonicalVolume, book, chapter, verses }] : []),
    [canonicalVolume, book, chapter, textReady, verses]
  );
  const inThisChapter = useCallback(
    (target: PassageTarget) => textReady && target.volume === canonicalVolume && target.book === book && target.chapter === chapter,
    [textReady, canonicalVolume, book, chapter]
  );
  const uncoverPassage = useCallback(() => {
    if (!window.matchMedia(RESOURCES_SIDEBAR_QUERY).matches) flushSync(() => setOpenResources(false));
  }, []);
  const goToVerse = useCallback(
    (target: PassageTarget) => {
      const verse = target.first ?? 1;
      uncoverPassage();
      const element = verseListRef.current?.querySelector<HTMLElement>(`[id="v-${verse}"]`);
      if (!element) return;
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#v-${verse}`);
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      window.dispatchEvent(new CustomEvent("quick-nav-jump", { detail: { verse } }));
      element.tabIndex = -1;
      element.focus({ preventScroll: true });
    },
    [uncoverPassage]
  );
  const restoreScroll = useCallback((top: number) => window.scrollTo({ top, behavior: "instant" }), []);
  const passagePreview = usePassagePreview({
    local: previewLocal,
    besideGuide: inThisChapter,
    showBesideGuide: goToVerse,
    restoreScroll,
    showBesideLabel: "Go to this passage",
    beforeChapterNavigation: uncoverPassage,
  });

  return (
    <>
      {passagePreview.layer}
      <section
        className="space-y-4 pb-20"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
        style={
          customMobileSelectionEnabled && isCustomTouchSelecting
            ? ({ touchAction: "none" } as CSSProperties)
            : undefined
        }
      >
        {swipe.isDragging || swipe.animTargetX !== null ? (
          <div className="pointer-events-none fixed inset-0 z-0">
            {swipe.translateX > 0 && swipe.prevPreview ? (
              <div className="absolute inset-0 flex items-start justify-start">
                <div
                  className="m-3 sm:m-4 rounded-md border border-[color:var(--surface-border)] bg-background/80 px-3 py-2 shadow"
                  style={{ opacity: swipe.overlayOpacity }}
                >
                  <div className="text-base sm:text-xl font-semibold">{swipe.prevPreview.reference}</div>
                </div>
              </div>
            ) : null}
            {swipe.translateX < 0 && swipe.nextPreview ? (
              <div className="absolute inset-0 flex items-start justify-end">
                <div
                  className="m-3 sm:m-4 rounded-md border border-[color:var(--surface-border)] bg-background/80 px-3 py-2 shadow text-right"
                  style={{ opacity: swipe.overlayOpacity }}
                >
                  <div className="text-base sm:text-xl font-semibold">{swipe.nextPreview.reference}</div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          ref={layoutGridRef}
          data-sidebar-open={hasSidebarPanelOpen}
          className={`reader-layout lg:grid lg:items-start ${
            hasSidebarPanelOpen
              ? "lg:grid-cols-[24rem_minmax(0,1fr)] xl:grid-cols-[26rem_minmax(0,1fr)] 2xl:grid-cols-[28rem_minmax(0,1fr)] lg:gap-6 xl:gap-8"
              : "lg:grid-cols-1"
          }`}
        >
          <aside
            className={`hidden lg:block self-start sticky top-[calc(var(--header-height)+0.5rem)] ${
              openResources
                ? "space-y-3"
                : openExplorer && canExploreWord
                  ? "h-[calc(100dvh-var(--header-height)-1rem)] overflow-hidden pr-1"
                  : "max-h-[calc(100dvh-var(--header-height)-1rem)] overflow-y-auto pr-1 space-y-3"
            }`}
          >
            {showLdsContent && openResources && hasSelection ? (
              <VerseResourcesPanel
                key={`${volume}:${book}:${chapter}:${selectedVerseNumbers.join(",")}`}
                volume={volume}
                book={book}
                chapter={chapter}
                verseSpec={selectedVerseNumbers.join(",")}
                reference={formatPassageReference(getBookLabel(volume, book), chapter, selectedVerseNumbers)}
                onPreviewPassage={passagePreview.open}
                onClose={() => setOpenResources(false)}
              />
            ) : null}
            {openExplorer && canExploreWord ? (
              <WordStudyPanel
                word={singleSelectedWord}
                panelId="word-study-panel-desktop"
                context={wordStudyContext}
                title="Explore Word"
                onClose={() => setOpenExplorer(false)}
              />
            ) : null}
          </aside>
          <div
            onTransitionEnd={swipe.onTransitionEnd}
            style={{ transform: `translateX(${swipe.translateX}px)`, transition: swipe.transition, willChange: "transform" }}
            className="relative w-full"
          >
            <div
              ref={scriptureColumnRef}
              className="reader-column relative w-full max-w-6xl mx-auto"
              data-text-width={prefs.textWidth}
              data-comparing={overlayTranslations.length > 0 || hasJstColumn ? "true" : undefined}
              style={
                hasSidebarPanelOpen && desktopScriptureOffset > 0
                  ? { left: `-${desktopScriptureOffset}px` }
                  : undefined
              }
            >
              <ChapterHeader
                volume={volume}
                book={book}
                chapter={chapter}
                reference={reference}
                breadcrumbs={breadcrumbs}
                logOptions={readingLogOptions}
                logReady={textReady}
                atTop={isAtTop}
                settings={
                  <div ref={settingsAnchorRef} className="relative shrink-0">
                    <button
                      aria-label="Reader settings"
                      title="Reader settings"
                      aria-expanded={settingsOpen}
                      aria-haspopup="dialog"
                      onClick={() => setSettingsOpen((open) => !open)}
                      className={`group ${READER_HEADER_BUTTON_CLASS}`}
                    >
                      <FontAwesomeIcon
                        icon={faGear}
                        aria-hidden="true"
                        className={`h-4 w-4 transition-[transform,color] duration-200 ease-out ${settingsOpen ? "rotate-45" : "rotate-0"}`}
                      />
                    </button>
                    <ReaderSettings
                      open={settingsOpen}
                      onClose={() => setSettingsOpen(false)}
                      prefs={prefs}
                      translationControls={translationControls}
                      showComparisonView={overlayTranslations.length > 0 || hasJstColumn}
                      anchorRef={settingsAnchorRef}
                      onChange={updatePrefs}
                    />
                  </div>
                }
              >
                {hasCompareSelections && !sideBySide ? (
                  <div className="text-[11px] sm:text-xs text-foreground/60 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-foreground/45">Key:</span>
                    <span
                      className="text-amber-700 dark:text-amber-300"
                      title={translationNameById.get(primaryTranslation ?? "") ?? primaryTranslationLabel}
                    >
                      {primaryTranslationLabel}
                    </span>
                    <span className="text-foreground/35">/</span>
                    {compareLegend.map((item, idx) => (
                      <span key={`legend-${item.translationId}`} className={item.colorClass} title={item.title}>
                        {idx > 0 ? ", " : ""}
                        {item.label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {pendingTranslations.length > 0 ? (
                  <div className="text-[11px] sm:text-xs text-foreground/55" role="status" aria-live="polite">
                    Loading {pendingTranslations.map((id) => id.toUpperCase()).join(", ")} for comparison…
                  </div>
                ) : null}
                {content?.translationNotice ? (
                  <p role="status" className="reader-header-notice text-[11px] sm:text-xs text-amber-900 dark:text-amber-200">
                    {showLdsContent
                      ? content.translationNotice
                      : content.translationNotice.replace("King James Bible (LDS edition)", "King James Bible")}
                  </p>
                ) : null}
                {translationNotices.length > 0 ? (
                  <div className="reader-header-notice text-[11px] sm:text-xs text-amber-900 dark:text-amber-200">
                    {translationNotices.map((notice) => (
                      <div key={notice}>{notice}</div>
                    ))}
                  </div>
                ) : null}
              </ChapterHeader>

              <ChapterTitle reference={reference} />
              {jst.status === "loading" ? (
                <div className="text-[11px] sm:text-xs text-foreground/55" role="status" aria-live="polite">
                  Loading Joseph Smith Translation excerpts…
                </div>
              ) : jst.status === "empty" ? (
                <div className="text-[11px] sm:text-xs text-foreground/55" role="status" aria-live="polite">
                  The JST appendix has no excerpts for this chapter.
                </div>
              ) : jst.status === "ready" ? (
                <div className="text-[11px] sm:text-xs text-foreground/55">
                  <span role="status" aria-live="polite">
                    <JstPassageStatus passages={jstReading.integrated.length} sideBySide={sideBySide} />
                  </span>
                  {jstOmitsWording ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        onClick={() => setShowJstOmitted((shown) => !shown)}
                        className="underline underline-offset-2"
                      >
                        {showJstOmitted ? "Hide omitted KJV words" : "Show omitted KJV words"}
                      </button>
                    </>
                  ) : null}
                </div>
              ) : jst.status === "failed" ? (
                <div
                  className="reader-header-notice flex flex-wrap items-center gap-x-2 text-[11px] sm:text-xs text-amber-900 dark:text-amber-200"
                  role="alert"
                >
                  <span>Couldn&apos;t load Joseph Smith Translation excerpts. {jst.message}</span>
                  <button type="button" onClick={jst.retry} className="underline underline-offset-2">
                    Retry
                  </button>
                </div>
              ) : null}
              {readingOpenError ? <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">{readingOpenError}</p> : null}

              <ChapterTextBoundary resetKey={contentPromise} reference={reference}>
                <Suspense fallback={<ChapterTextPending reference={reference} />}>
                  <ChapterText key={`${volume}/${book}/${chapter}`} content={contentPromise} onReady={setContent}>
                    {(chapterVerses) => (
                      <>
                        {jstReading.leading.map((excerpt) => (
                          <JstExcerptCard key={excerpt.id} excerpt={excerpt} />
                        ))}
                        <div
                          className={sideBySide ? "verse-columns" : undefined}
                          style={sideBySide ? verseColumnsScopeStyle(prefs.fontScale, comparisonColumns.length + 1) : undefined}
                        >
                          {sideBySide ? <VerseColumnsHeader columns={[primaryColumn, ...comparisonColumns]} /> : null}
                          <ol
                            ref={verseListRef}
                            onContextMenu={(event) => {
                              if (customMobileSelectionEnabled) {
                                event.preventDefault();
                              }
                            }}
                            onPointerDown={onVerseListPointerDown}
                            className={`reader-verses ${prefs.fontFamily === "sans" ? "font-sans" : "font-serif"}`}
                            style={{ fontSize: `${prefs.fontScale}rem` }}
                          >
                            {chapterVerses.map((v) => {
                              const isJumpHighlighted = jumpHighlightVerse === v.verse;
                              const jstRow = jstReading.rows.get(v.verse);
                              const myVerseAnnotation = myAnnotationByVerse.get(v.verse);
                              const verseInsightRefs = insightRefsByVerse.get(v.verse) ?? [];
                              const readPassage = readPassages.get(v.verse);
                              const verseComparisons = Array.from(compareByTranslation.entries())
                                .map(([translationId, byVerse]) => {
                                  const text = byVerse.get(v.verse);
                                  if (typeof text !== "string") return null;
                                  const hasDifference = normalizeCompareText(text) !== normalizeCompareText(v.text);
                                  if (!hasDifference) return null;
                                  const legend = compareLegend.find((item) => item.translationId === translationId);
                                  return {
                                    key: translationId,
                                    label: legend?.label ?? formatTranslationShortLabel(translationId),
                                    compareText: text,
                                    compareColorClass: legend?.colorClass ?? COMPARE_COLOR_CLASSES[0],
                                  };
                                })
                                .filter(
                                  (item): item is { key: string; label: string; compareText: string; compareColorClass: string } =>
                                    item !== null
                                );
                              const verseInsightAction =
                                verseInsightRefs.length > 0 ? (
                                  <VerseInsightMarker
                                    verse={v.verse}
                                    insights={verseInsightRefs}
                                    onOpen={(draftId) => {
                                      if (draftId !== activeDraftId) switchDraft(draftId).catch(() => {});
                                      openBuilder();
                                    }}
                                  />
                                ) : null;
                              const selectableVerse = (children: ReactNode) => (
                                <div
                                  className={`min-w-0 flex-1 text-left ${
                                    customMobileSelectionEnabled
                                      ? "select-none"
                                      : "select-text selection:bg-[color:var(--accent-primary)] selection:text-foreground"
                                  }`}
                                  data-verse={v.verse}
                                  data-verse-selectable="true"
                                  style={
                                    customMobileSelectionEnabled
                                      ? ({
                                          userSelect: "none",
                                          WebkitUserSelect: "none",
                                          WebkitTouchCallout: "none",
                                        } as CSSProperties)
                                      : undefined
                                  }
                                >
                                  <span className="verse-badge">{v.verse}</span>
                                  {children}
                                </div>
                              );
                              const comparisonCells: VerseComparisonCell[] = comparisonColumns.map((column) =>
                                column.key === "jst"
                                  ? { column, kind: "jst", row: jstRow, showOmitted: showJstOmitted }
                                  : {
                                      column,
                                      kind: "translation",
                                      reading: readTranslationVerse(v.text, compareByTranslation.get(column.key)?.get(v.verse)),
                                    }
                              );
                              return (
                                <li
                                  key={v.verse}
                                  id={`v-${v.verse}`}
                                  data-read={readPassage ? "true" : undefined}
                                  data-read-start={readPassage?.start === v.verse ? "true" : undefined}
                                  data-read-end={readPassage?.end === v.verse ? "true" : undefined}
                                  data-jst={jstRow ? "true" : undefined}
                                  className={`reader-verse leading-7 rounded-md px-3 py-2 -mx-2 ${
                                    isJumpHighlighted
                                      ? "bg-[color:var(--accent-sky-soft)] ring-2 ring-[color:var(--surface-border)] transition-colors duration-300"
                                      : ""
                                  }`}
                                >
                                  {readPassage?.start === v.verse ? (
                                    <VerseInsightMarker
                                      verse={v.verse}
                                      variant="reading"
                                      passageLabel={
                                        readPassage.start === readPassage.end
                                          ? `verse ${v.verse}`
                                          : `verses ${readPassage.start}–${readPassage.end}`
                                      }
                                      insights={readPassage.readings.map((reading: ReadingLogRow) => ({
                                        draftId: reading.id,
                                        draftTitle: new Date(reading.read_at).toLocaleDateString(undefined, {
                                          month: "short",
                                          day: "numeric",
                                          year: "numeric",
                                        }),
                                        verseStart: reading.source.verseStart ?? chapterVerses[0].verse,
                                        verseEnd:
                                          reading.source.verseEnd ??
                                          reading.source.verseStart ??
                                          chapterVerses[chapterVerses.length - 1].verse,
                                        status: "draft",
                                      }))}
                                      onOpen={openReading}
                                    />
                                  ) : null}
                                  {sideBySide ? (
                                    <VerseColumnsRow
                                      primary={selectableVerse(
                                        <VerseMarkedText annotation={myVerseAnnotation}>{v.text}</VerseMarkedText>
                                      )}
                                      aside={verseInsightAction}
                                      cells={comparisonCells}
                                    />
                                  ) : (
                                    <div className="flex items-start gap-2">
                                      {jstRow ? (
                                        <div className="min-w-0 flex-1 text-left" data-verse={v.verse}>
                                          <span className="verse-badge">{v.verse}</span>
                                          <JstVerseText row={jstRow} showOmitted={showJstOmitted} />
                                          {verseComparisons.map((comparison) => (
                                            <span key={`${v.verse}-${comparison.key}`} className="mt-1 block text-sm leading-6" data-verse-ignore>
                                              <span className={`mr-1.5 text-[10px] uppercase tracking-wide ${comparison.compareColorClass}`}>
                                                {comparison.label}
                                              </span>
                                              {comparison.compareText}
                                            </span>
                                          ))}
                                          {myVerseAnnotation &&
                                          (verseMarkAttributes(myVerseAnnotation) || myVerseAnnotation.text_marks?.length) ? (
                                            <span className="jst-hidden-marks" data-verse-ignore>
                                              Your marks on this verse are on its KJV wording. Turn off the JST to see them.
                                            </span>
                                          ) : null}
                                        </div>
                                      ) : (
                                        selectableVerse(
                                          <>
                                            {verseComparisons.length === 0 ? (
                                              <span>
                                                <VerseMarkedText annotation={myVerseAnnotation}>{v.text}</VerseMarkedText>
                                              </span>
                                            ) : (
                                              <span className="text-sm leading-6">
                                                {verseComparisons.map((comparison, index) => (
                                                  <span key={`${v.verse}-${comparison.key}`} className="inline">
                                                    {index > 0 ? <span className="mx-2 text-foreground/35">|</span> : null}
                                                    <VerseMarkedText annotation={myVerseAnnotation}>
                                                      {renderInlineDiff(
                                                        v.text,
                                                        comparison.compareText,
                                                        "text-amber-700 dark:text-amber-300",
                                                        comparison.compareColorClass
                                                      )}
                                                    </VerseMarkedText>
                                                  </span>
                                                ))}
                                              </span>
                                            )}
                                          </>
                                        )
                                      )}
                                      {verseInsightAction}
                                    </div>
                                  )}
                                  {myVerseAnnotation?.body ? (
                                    <div
                                      className={`mt-2 rounded-md border p-2 text-sm leading-6 ${annotationHighlightClass(
                                        highlightOf(myVerseAnnotation)
                                      )}`}
                                    >
                                      <div className="text-[11px] uppercase tracking-wide text-foreground/60">Your annotation</div>
                                      <div className="mt-1 whitespace-pre-wrap">{myVerseAnnotation.body}</div>
                                    </div>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ol>
                        </div>
                      </>
                    )}
                  </ChapterText>
                </Suspense>
              </ChapterTextBoundary>
              {textReady && !pageCovered ? (
                <NoteSourceRegistrar kind="scripture" label={reference} volume={volume} book={book} chapter={chapter} />
              ) : null}
              <ChapterDesktopNav
                prevHref={prevHref}
                nextHref={nextHref}
                shortcutsBlocked={
                  pageCovered ||
                  settingsOpen ||
                  overlayOpen ||
                  hasSelection ||
                  isSelectionGestureActive ||
                  annotationEditorVerse !== null ||
                  swipe.isDragging ||
                  swipe.animTargetX !== null
                }
              />
              <ChapterSimpleNav prevHref={prevHref} nextHref={nextHref} />
            </div>
          </div>
        </div>

        {customMobileSelectionEnabled && customSelectionRects.length > 0 && !selectionCoversWholeVerses ? (
          <div className="pointer-events-none fixed inset-0 z-30">
            {customSelectionRects.map((rect, index) => (
              <div
                key={`custom-selection-rect-${index}`}
                className="absolute rounded-sm bg-[color:var(--footnote-highlight)]"
                style={{
                  top: rect.top,
                  left: rect.left,
                  width: rect.width,
                  height: rect.height,
                }}
              />
            ))}
          </div>
        ) : null}
        {customMobileSelectionEnabled && customSelectionRects.length > 0 && !selectionCoversWholeVerses ? (
          <div className="pointer-events-none fixed inset-0 z-[41]">
            {startHandleRect ? (
              <button
                type="button"
                aria-label="Adjust selection start"
                data-selection-handle="true"
                className="pointer-events-auto absolute h-8 w-8 -translate-x-1/2 bg-transparent"
                style={{
                  left: startHandleRect.left,
                  top: startHandleRect.top + startHandleRect.height - 3,
                  touchAction: "none",
                }}
                onTouchStart={(event) => beginHandleDrag("start", event)}
              >
                <span className="pointer-events-none absolute left-1/2 top-0 h-5 w-[2px] -translate-x-1/2 rounded-full bg-[color:var(--surface-border)]" />
                <span className="pointer-events-none absolute left-1/2 top-4 h-3.5 w-3.5 -translate-x-1/2 rounded-full border border-[color:var(--surface-border)] bg-[color:var(--accent-primary)] dark:border-[color:var(--surface-border)] dark:bg-amber-300" />
              </button>
            ) : null}
            {endHandleRect ? (
              <button
                type="button"
                aria-label="Adjust selection end"
                data-selection-handle="true"
                className="pointer-events-auto absolute h-8 w-8 -translate-x-1/2 bg-transparent"
                style={{
                  left: endHandleRect.left + endHandleRect.width,
                  top: endHandleRect.top + endHandleRect.height - 3,
                  touchAction: "none",
                }}
                onTouchStart={(event) => beginHandleDrag("end", event)}
              >
                <span className="pointer-events-none absolute left-1/2 top-0 h-5 w-[2px] -translate-x-1/2 rounded-full bg-[color:var(--surface-border)]" />
                <span className="pointer-events-none absolute left-1/2 top-4 h-3.5 w-3.5 -translate-x-1/2 rounded-full border border-[color:var(--surface-border)] bg-[color:var(--accent-primary)] dark:border-[color:var(--surface-border)] dark:bg-amber-300" />
              </button>
            ) : null}
          </div>
        ) : null}

        {openExplorer && canExploreWord ? (
          <div className="lg:hidden">
            <div className="fixed inset-0 z-50">
              <button aria-label="Close" onClick={() => setOpenExplorer(false)} className="absolute inset-0 bg-black/30" />
              <div className="absolute inset-0 overflow-hidden bg-background px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
                <WordStudyPanel
                  word={singleSelectedWord}
                  panelId="word-study-panel-mobile"
                  context={wordStudyContext}
                  title="Explore Word"
                  onClose={() => setOpenExplorer(false)}
                />
              </div>
            </div>
          </div>
        ) : null}

        {annotationEditorVerse ? (
          <VerseAnnotationEditor
            key={annotationEditorVerse}
            target={{ volume, book, chapter, verse: annotationEditorVerse }}
            label={`Verse ${annotationEditorVerse}`}
            rows={annotationsByVerse[annotationEditorVerse] ?? []}
            loaded={chapterAnnotationData !== undefined}
            onClose={() => setAnnotationEditorVerse(null)}
          />
        ) : null}

        <div className={overlayOpen ? "hidden lg:contents" : "contents"}>
          <VerseActionBar
            visible={showSelectionActions}
            anchorRect={selectionPopoverAnchor}
            hasSelection={hasSelection}
            hasActiveInsight={addToNote.hasActiveInsight}
            insightTarget={addToNote.insightTarget}
            selectionReference={formatPassageReference(getBookLabel(volume, book), chapter, selectedVerseNumbers)}
            selectionKey={selectedVerseKey}
            selectedText={selectedText}
            selectedWord={singleSelectedWord}
            quickMarks={quickMarks}
            annotationTitle="Annotate"
            annotationDescription="Highlight, underline, or note"
            noteLabel={noteActionLabel}
            noteDescription={!noteVerseHasNote ? "In your journal" : quickMarkPending ? "Saving marks…" : "Note and marks together"}
            annotationDisabled={noteVerseHasNote && quickMarkPending}
            showInsightAction={showInsightAction}
            showExplore={canExploreWord}
            targetLabel="Note"
            actionsEnabled={true}
            onClear={clearSelection}
            onInsight={addToNote.onInsight}
            onNewInsight={addToNote.onNewInsight}
            insightPending={addToNote.insightPending}
            insightError={addToNote.insightError}
            onAnnotation={onOpenAnnotation}
            onResources={
              showLdsContent
                ? () => {
                    dismissCurrentSelection();
                    setOpenExplorer(false);
                    setOpenResources(true);
                  }
                : undefined
            }
            onExplore={onOpenExplore}
            shareHref={shareHref}
          />
        </div>
      </section>
    </>
  );
}
