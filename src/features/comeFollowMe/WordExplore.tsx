"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { VerseActionAnchorRect } from "@/components/VerseActionBar";
import { BELOW_LG_QUERY } from "@/features/notes/useBelowLg";
import { extractSingleSelectedWord } from "@/lib/selectedWord";
import { positionSelectionPopover } from "@/lib/selectionPopover";
import { useMediaQuery } from "@/lib/useMediaQuery";
import type { WordStudyContext } from "@/lib/wordStudySources";
import { useHeldSelection } from "./useHeldSelection";
import styles from "./wordExplore.module.css";

const ExploreSheet = dynamic(() => import("@/components/ExploreSheet"));
const WordStudyPanel = dynamic(() => import("@/components/WordStudyPanel"));
type ActiveWord = { word: string; range: Range | null; context?: WordStudyContext | null };
type OpenExplore = (active: ActiveWord) => void;
const ExploreContext = createContext<OpenExplore | null>(null);

/** Adds Explore to an existing selection menu without changing its annotation behavior. */
export function useSelectionExplore(text: string, clear: () => void, heldRange: () => Range | null, context?: WordStudyContext | null) {
  const open = useContext(ExploreContext);
  const word = extractSingleSelectedWord(text);
  return {
    selectedWord: word,
    showExplore: !!word && !!open,
    onExplore: () => {
      if (!word || !open) return;
      const range = heldRange();
      clear();
      open({ word, range, context });
    },
  };
}

type Selection = { word: string; text: string; anchor: VerseActionAnchorRect };
function sameSelection(a: Selection, b: Selection) {
  return a.word === b.word && a.text === b.text && a.anchor.top === b.anchor.top && a.anchor.left === b.anchor.left &&
    a.anchor.width === b.anchor.width && a.anchor.height === b.anchor.height;
}

/** Text outside the scripture and guide annotation roots still gets an Explore action. */
function PageSelection({ root, open }: { root: RefObject<HTMLDivElement | null>; open: OpenExplore }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const contains = useCallback((node: Node) => !!root.current?.contains(node), [root]);
  const read = useCallback((range: Range): Selection | null => {
    const node = range.commonAncestorContainer;
    const element = node instanceof Element ? node : node.parentElement;
    // These selections already have Explore in their annotation menu. Editable fields and overlays
    // own their selections, so never put page actions over them.
    if (element?.closest('[data-cfm-selection], input, textarea, [contenteditable], dialog, [role="dialog"]')) return null;
    const text = range.toString().trim();
    const word = extractSingleSelectedWord(text);
    const rect = Array.from(range.getClientRects()).find(rect => rect.width > 0 && rect.height > 0);
    if (!word || !rect) return null;
    const { top, left, right, bottom, width, height } = rect;
    return { word, text, anchor: { top, left, right, bottom, width, height } };
  }, []);
  const { selection, clear, heldRange } = useHeldSelection({ menuRef, contains, read, same: sameSelection });
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu || !selection) return;
    const position = positionSelectionPopover(selection.anchor, menu.getBoundingClientRect(), {
      width: window.innerWidth, height: window.innerHeight,
    });
    menu.style.top = `${position.top}px`;
    menu.style.left = `${position.left}px`;
  }, [selection]);
  if (!selection) return null;
  return createPortal(
    <div ref={menuRef} data-selection-popover="true" className={styles.selection} role="group" aria-label="Selection actions">
      <button type="button" onMouseDown={event => { if (event.button === 0) event.preventDefault(); }} onClick={() => { const range = heldRange(); clear(); open({ word: selection.word, range }); }}>
        Explore “{selection.word}”
      </button>
      <CopySelection key={selection.text} text={selection.text} />
      <button type="button" aria-label="Clear selection" onClick={clear}>×</button>
    </div>, document.body,
  );
}

function CopySelection({ text }: { text: string }) {
  const [notice, setNotice] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("copied");
    } catch {
      setNotice("failed");
    }
  };
  return (
    <button type="button" onMouseDown={event => { if (event.button === 0) event.preventDefault(); }} onClick={() => void copy()}>
      <span className={styles.copyLabel}>
        <span aria-hidden="true" className={styles.copyLabelReserve}>Copied</span>
        <span aria-live="polite">{notice === "copied" ? "Copied" : notice === "failed" ? "Retry" : "Copy"}</span>
      </span>
    </button>
  );
}

function ExploreSidebar({ word, context, onClose, root }: { word: string; context?: WordStudyContext | null; onClose: () => void; root: RefObject<HTMLDivElement | null> }) {
  const sidebar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const panel = sidebar.current;
    const page = root.current;
    if (!panel || !page) return;
    const column = page.querySelector<HTMLElement>('[aria-label="Scripture with expandable context"]')
      ?? page.querySelector<HTMLElement>('[data-lesson-page] > header')
      ?? page;
    const position = () => {
      if (window.innerWidth < 1024) {
        panel.style.removeProperty("left");
        return;
      }
      // Follow the reading measure, including when Log changes the available space.
      const gap = 24;
      panel.style.left = `${Math.max(16, column.getBoundingClientRect().left - panel.getBoundingClientRect().width - gap)}px`;
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(page);
    observer.observe(column);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [root]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // An open scripture preview owns Escape; disclosures handle it before it reaches the window.
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return createPortal(
    <aside ref={sidebar} className={styles.sidebar} aria-label={`Explore ${word}`}>
      <WordStudyPanel word={word} title="Explore" context={context} onClose={onClose} />
    </aside>, document.body,
  );
}

function ExplorePage({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<ActiveWord | null>(null);
  const open = useCallback<OpenExplore>((next) => setActive(next), []);
  const phoneLayout = useMediaQuery(BELOW_LG_QUERY);
  const close = useCallback(() => setActive(null), []);
  return (
    <ExploreContext.Provider value={open}>
      <div ref={root} className={styles.root} data-exploring={active ? "true" : undefined}>{children}</div>
      {active && phoneLayout ? (
        <ExploreSheet word={active.word} anchor={active.range?.getBoundingClientRect() ?? null} highlight={active.range} onClose={close}>
          <WordStudyPanel layout="sheet" word={active.word} title="Explore" context={active.context} onClose={close} />
        </ExploreSheet>
      ) : null}
      {active && !phoneLayout ? <ExploreSidebar word={active.word} context={active.context} onClose={close} root={root} /> : null}
      <PageSelection root={root} open={open} />
    </ExploreContext.Provider>
  );
}

export default function WordExplore({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <ExplorePage key={pathname}>{children}</ExplorePage>;
}
