"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  PANEL_WIDTH_PROPERTY,
  PANEL_WIDTH_STEP,
  PANEL_WIDTH_STORAGE_KEY,
  panelWidthBounds,
  parseStoredPanelWidth,
  type PanelWidthBounds,
} from "./journalPanelWidth";

type PanelSize = { width: number; bounds: PanelWidthBounds | null };

function readStoredWidth(): number | null {
  try {
    return parseStoredPanelWidth(window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
  } catch {
    return null;
  }
}

function storeWidth(width: number | null) {
  try {
    if (width === null) window.localStorage.removeItem(PANEL_WIDTH_STORAGE_KEY);
    else window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(width));
  } catch {}
}

function applyWidth(width: number | null) {
  const style = document.documentElement.style;
  if (width === null) style.removeProperty(PANEL_WIDTH_PROPERTY);
  else style.setProperty(PANEL_WIDTH_PROPERTY, `${Math.round(width)}px`);
}

function readChoice(): string {
  return document.documentElement.style.getPropertyValue(PANEL_WIDTH_PROPERTY);
}

function restoreChoice(choice: string) {
  const style = document.documentElement.style;
  if (choice) style.setProperty(PANEL_WIDTH_PROPERTY, choice);
  else style.removeProperty(PANEL_WIDTH_PROPERTY);
}

function holdsReaderLayout(node: Node): boolean {
  return node instanceof Element && (node.matches(".reader-layout") || node.querySelector(".reader-layout") !== null);
}

function changesReaderLayout(record: MutationRecord): boolean {
  if (record.type === "attributes") return true;
  return [...record.addedNodes, ...record.removedNodes].some(holdsReaderLayout);
}

function panelSize(handle: HTMLElement | null): PanelSize | null {
  const panel = handle?.parentElement;
  if (!panel) return null;
  const style = getComputedStyle(panel);
  return { width: Math.round(panel.getBoundingClientRect().width), bounds: panelWidthBounds(style.minWidth, style.maxWidth) };
}

export default function JournalPanelResizer() {
  const handleRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<PanelSize | null>(null);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef(0);
  const pendingRef = useRef<number | null>(null);
  const startWidthRef = useRef<number | null>(null);
  const startChoiceRef = useRef("");
  const startXRef = useRef(0);
  const activeDragRef = useRef(false);
  const pointerRef = useRef<number | null>(null);

  const refresh = () => {
    const next = panelSize(handleRef.current);
    setSize(next);
    return next;
  };

  const commit = () => {
    const next = refresh();
    if (!next) return;
    applyWidth(next.width);
    storeWidth(next.width);
  };

  useLayoutEffect(() => {
    const stored = readStoredWidth();
    if (stored !== null) applyWidth(stored);
    const handle = handleRef.current;
    const update = () => setSize(panelSize(handle));
    update();
    const panel = handle?.parentElement;
    const observer = panel ? new ResizeObserver(update) : null;
    if (panel) observer?.observe(panel);
    const layout = new MutationObserver((records) => {
      if (records.some(changesReaderLayout)) update();
    });
    layout.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-sidebar-open"] });
    window.addEventListener("resize", update);
    const frames = frameRef;
    const activeDrag = activeDragRef;
    const startChoice = startChoiceRef;
    return () => {
      if (activeDrag.current) {
        activeDrag.current = false;
        restoreChoice(startChoice.current);
      }
      observer?.disconnect();
      layout.disconnect();
      window.removeEventListener("resize", update);
      if (frames.current) window.cancelAnimationFrame(frames.current);
      frames.current = 0;
    };
  }, []);

  const follow = (clientX: number) => {
    if (startWidthRef.current === null) return;
    const shift = startXRef.current - clientX;
    pendingRef.current = shift === 0 ? null : startWidthRef.current + shift;
    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      if (pendingRef.current !== null) applyWidth(pendingRef.current);
      else restoreChoice(startChoiceRef.current);
    });
  };

  const isActivePointer = (event: PointerEvent<HTMLDivElement>) =>
    activeDragRef.current && pointerRef.current === event.pointerId;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || activeDragRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pendingRef.current = null;
    startWidthRef.current = panelSize(event.currentTarget)?.width ?? null;
    startChoiceRef.current = readChoice();
    startXRef.current = event.clientX;
    pointerRef.current = event.pointerId;
    activeDragRef.current = true;
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!isActivePointer(event) || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    follow(event.clientX);
  };

  const cancelFrame = () => {
    if (frameRef.current) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
  };

  const abandon = (event: PointerEvent<HTMLDivElement>) => {
    if (!isActivePointer(event)) return;
    setDragging(false);
    activeDragRef.current = false;
    pointerRef.current = null;
    cancelFrame();
    pendingRef.current = null;
    restoreChoice(startChoiceRef.current);
    refresh();
  };

  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (!isActivePointer(event)) return;
    activeDragRef.current = false;
    pointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    cancelFrame();
    const moved = pendingRef.current;
    pendingRef.current = null;
    setDragging(false);
    restoreChoice(startChoiceRef.current);
    if (moved === null) {
      refresh();
      return;
    }
    const original = panelSize(event.currentTarget)?.width ?? null;
    applyWidth(moved);
    const after = panelSize(event.currentTarget)?.width ?? null;
    if (after !== null && after !== original) {
      commit();
      return;
    }
    restoreChoice(startChoiceRef.current);
    refresh();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (activeDragRef.current) return;
    if (event.key === "Enter") {
      event.preventDefault();
      reset();
      return;
    }
    const current = panelSize(event.currentTarget);
    if (!current) return;
    const next =
      event.key === "ArrowLeft" ? current.width + PANEL_WIDTH_STEP
      : event.key === "ArrowRight" ? current.width - PANEL_WIDTH_STEP
      : event.key === "Home" ? current.bounds?.min ?? null
      : event.key === "End" ? current.bounds?.max ?? null
      : null;
    if (next === null) return;
    event.preventDefault();
    const choice = readChoice();
    applyWidth(next);
    if (panelSize(event.currentTarget)?.width === current.width) {
      restoreChoice(choice);
      refresh();
      return;
    }
    commit();
  };

  const reset = () => {
    applyWidth(null);
    storeWidth(null);
    refresh();
  };

  return (
    <div
      ref={handleRef}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Resize Journal"
      aria-valuemin={size?.bounds?.min}
      aria-valuemax={size?.bounds?.max}
      aria-valuenow={size?.width}
      title="Drag to resize. Double-click or press Enter to reset."
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={abandon}
      onLostPointerCapture={abandon}
      onDoubleClick={reset}
      onFocus={refresh}
      onKeyDown={onKeyDown}
      className="journal-panel-resizer group absolute inset-y-0 left-0 z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none outline-none"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[color:var(--rule-strong)] group-focus-visible:bg-[color:var(--accent-secondary)] group-data-[dragging=true]:bg-[color:var(--accent-secondary)]"
      />
    </div>
  );
}
