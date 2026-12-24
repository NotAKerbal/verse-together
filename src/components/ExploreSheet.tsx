"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type SyntheticEvent } from "react";
import type { VerseActionAnchorRect } from "@/components/VerseActionBar";
import { scrollToReveal, settleSheet, type SheetSize } from "@/lib/exploreSheet";
import styles from "./ExploreSheet.module.css";

const DRAG_START_DISTANCE = 4;
const HIGHLIGHT_NAME = "explore-word";
const HIGHLIGHT_CSS = `::highlight(${HIGHLIGHT_NAME}) { background-color: var(--footnote-highlight); }`;

type Drag = { pointerId: number; startY: number; startHeight: number; moved: boolean };

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

function headerBottom() {
  const headers = Array.from(document.querySelectorAll(".app-header, .reader-header-inline"));
  return Math.max(0, ...headers.map((header) => header.getBoundingClientRect().bottom));
}

function revealAnchor(anchor: VerseActionAnchorRect, sheetTop: number) {
  const top = scrollToReveal(anchor, { top: headerBottom(), bottom: sheetTop });
  if (top !== 0) window.scrollBy({ top, behavior: "instant" });
}

export default function ExploreSheet({ word, anchor, highlight = null, onClose, children }: {
  word: string;
  anchor: VerseActionAnchorRect | null;
  highlight?: Range | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const openedWith = useRef({ anchor, highlight });
  const [size, setSize] = useState<SheetSize>("half");
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const { anchor } = openedWith.current;
    const { overflow, paddingBottom } = document.body.style;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    document.body.style.paddingBottom = `${dialog.offsetHeight}px`;
    document.body.style.overflow = "hidden";
    const reveal = window.requestAnimationFrame(() => {
      if (anchor) revealAnchor(anchor, window.innerHeight - dialog.offsetHeight);
    });
    return () => {
      window.cancelAnimationFrame(reveal);
      document.body.style.overflow = overflow;
      document.body.style.paddingBottom = paddingBottom;
      dialog.close();
    };
  }, []);

  useEffect(() => {
    const { highlight } = openedWith.current;
    if (!highlight || typeof Highlight === "undefined" || !CSS.highlights) return;
    CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(highlight));
    return () => {
      CSS.highlights.delete(HIGHLIGHT_NAME);
    };
  }, []);

  function onPointerDown(event: PointerEvent<HTMLDialogElement>) {
    if (dragRef.current?.moved && dragRef.current.pointerId !== -1) return;
    dragRef.current = null;
    const target = event.target as Element;
    if (event.button !== 0 || !target.closest("[data-sheet-drag]") || target.closest("[data-sheet-close]")) return;
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: event.currentTarget.offsetHeight, moved: false };
  }

  function onPointerMove(event: PointerEvent<HTMLDialogElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(distance) < DRAG_START_DISTANCE) return;
      drag.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    event.currentTarget.style.height = `${Math.max(0, drag.startHeight - distance)}px`;
  }

  function endDrag(event: PointerEvent<HTMLDialogElement>, cancelled: boolean) {
    const drag = dragRef.current;
    if (!drag?.moved || drag.pointerId !== event.pointerId) return;
    drag.pointerId = -1;
    window.setTimeout(() => {
      if (dragRef.current === drag) dragRef.current = null;
    });
    event.currentTarget.style.removeProperty("height");
    setDragging(false);
    if (cancelled) return;
    const next = settleSheet(size, event.clientY - drag.startY, window.innerHeight);
    if (next === "closed") onClose();
    else setSize(next);
  }

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-label={`Explore ${word}`}
      data-size={size}
      data-dragging={dragging || undefined}
      className={styles.sheet}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        const target = event.target as Element;
        if (dragRef.current?.moved) return;
        if (target === event.currentTarget) {
          const { top, right, bottom, left } = event.currentTarget.getBoundingClientRect();
          const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
          if (!inside) onClose();
          return;
        }
        const opensHere = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
        if (opensHere && target.closest('a[href^="/"]:not([target])')) onClose();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
      onTouchStart={stopPropagation}
      onTouchMove={stopPropagation}
      onTouchEnd={stopPropagation}
      onTouchCancel={stopPropagation}
    >
      <button
        type="button"
        data-sheet-drag=""
        aria-label="Full height"
        aria-pressed={size === "full"}
        className={styles.handle}
        onClick={() => {
          if (!dragRef.current?.moved) setSize(size === "full" ? "half" : "full");
        }}
      />
      {highlight ? <style>{HIGHLIGHT_CSS}</style> : null}
      {children}
    </dialog>
  );
}
