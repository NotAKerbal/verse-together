"use client";

import type { FocusEvent, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { positionSelectionPopover } from "@/lib/selectionPopover";
import MarkSample from "@/features/annotations/MarkSample";
import MarkStylePicker, { type MarkStyle } from "@/features/annotations/MarkStylePicker";
import { customMarkColors } from "@/features/annotations/markColors";
import {
  markPresetFullLabel,
  markPresetKey,
  markPresetPhrase,
  presetState,
  type MarkPreset,
  type SelectionMarks,
} from "@/features/annotations/verseAnnotations";

export type VerseActionAnchorRect = {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export type VerseQuickMarks = {
  presets: readonly MarkPreset[];
  marks: SelectionMarks;
  status: "signedOut" | "loading" | "ready";
  pending?: boolean;
  error?: string | null;
  onMark: (preset: MarkPreset) => void;
  onSignIn: () => void;
  scope?: "verses" | "text";
};

type Props = {
  visible: boolean;
  anchorRect: VerseActionAnchorRect | null;
  hasSelection: boolean;
  selectionReference: string;
  selectionKey?: string;
  selectedText: string;
  selectedWord?: string;
  quickMarks?: VerseQuickMarks;
  marksBlocked?: string | null;
  markExtra?: ReactNode;
  onNote?: () => void;
  notePending?: boolean;
  noteWaiting?: boolean;
  noteError?: string | null;
  noteSignIn?: { message: string; href: string; label: string } | null;
  hint?: string | null;
  showExplore?: boolean;
  onExplore?: () => void;
  onResources?: () => void;
  showTranslations?: boolean;
  onTranslations?: () => void;
  shareHref?: string | null;
  onClear: () => void;
};

const ICON_PATHS = {
  note: ["M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8", "m16 3 5 5-9 9-5 1 1-5Z"],
  book: ["M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Z", "M12 6v14"],
  spark: ["m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z"],
  translate: ["M3 5h12", "M9 3v2c0 6-3 9-6 11", "M5 9c1 3 4 6 7 7", "m13 17 4-10 4 10", "M15 13h4"],
  focus: ["M8 3H5a2 2 0 0 0-2 2v3", "M16 3h3a2 2 0 0 1 2 2v3", "M21 16v3a2 2 0 0 1-2 2h-3", "M8 21H5a2 2 0 0 1-2-2v-3"],
  copy: ["M9 9h11v12H9Z", "M5 16H3V3h12v2"],
  check: ["m5 12 4 4L19 6"],
  close: ["m6 6 12 12", "M18 6 6 18"],
  plus: ["M12 5v14", "M5 12h14"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
} as const;

type IconKind = keyof typeof ICON_PATHS;

function ActionIcon({ kind }: { kind: IconKind }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={kind === "more" ? 2.6 : 1.65} strokeLinecap="round" strokeLinejoin="round">
      {ICON_PATHS[kind].map((path) => <path key={path} d={path} />)}
    </svg>
  );
}

function preserveSelection(event: MouseEvent<HTMLElement>) {
  if (event.button === 0) event.preventDefault();
}

function toolbarItems(toolbar: HTMLElement) {
  return Array.from(toolbar.querySelectorAll<HTMLElement>(":scope > button:not(:disabled), :scope > a"));
}

function setRovingStop(toolbar: HTMLElement, current: HTMLElement | undefined) {
  const items = toolbarItems(toolbar);
  const stop = current && items.includes(current) ? current : items.find((item) => item.getAttribute("tabindex") === "0") ?? items[0];
  for (const item of toolbar.querySelectorAll<HTMLElement>(":scope > button, :scope > a")) {
    item.setAttribute("tabindex", item === stop ? "0" : "-1");
  }
}

function useRovingToolbar() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) setRovingStop(ref.current, undefined);
  });
  return {
    ref,
    onFocus: (event: FocusEvent<HTMLElement>) => setRovingStop(event.currentTarget, event.target as HTMLElement),
    onKeyDown: onToolbarKeyDown,
  };
}

function onToolbarKeyDown(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step && event.key !== "Home" && event.key !== "End") return;
  const buttons = toolbarItems(event.currentTarget);
  const index = buttons.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === "Home" ? buttons[0]
    : event.key === "End" ? buttons[buttons.length - 1]
    : buttons[(index + step + buttons.length) % buttons.length];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

export function markAction(quickMarks: VerseQuickMarks | undefined) {
  const loading = quickMarks?.status === "loading";
  return (preset: MarkPreset) => {
    if (!quickMarks || loading) return;
    if (quickMarks.status === "signedOut") quickMarks.onSignIn();
    else quickMarks.onMark(preset);
  };
}

function markHint(quickMarks: VerseQuickMarks | undefined) {
  if (quickMarks?.status === "signedOut") return quickMarks.scope === "text" ? "Sign in to mark text" : "Sign in to mark verses";
  return quickMarks?.status === "loading" ? "Loading your marks…" : null;
}

export function CustomMark({ quickMarks, extra }: { quickMarks: VerseQuickMarks; extra?: ReactNode }) {
  const [custom, setCustom] = useState<MarkStyle>(() => {
    const first = quickMarks.presets[0];
    return first ? { kind: first.kind, color: first.color } : { kind: "highlight", color: "yellow" };
  });
  const loading = quickMarks.status === "loading";
  const hint = markHint(quickMarks);
  const state = presetState(custom, quickMarks.marks);
  const phrase = markPresetPhrase(custom);
  const colors = customMarkColors([
    ...quickMarks.presets.map((preset) => preset.color),
    ...quickMarks.marks.highlights,
    ...quickMarks.marks.underlines,
  ]);
  return (
    <div className="selection-custom" aria-busy={quickMarks.pending || loading || undefined}>
      <MarkStylePicker
        value={custom}
        onChange={setCustom}
        label="Mark"
        keepSelection
        disabled={loading}
        customColors={colors}
        className="selection-custom-picker"
      />
      <button
        type="button"
        className="selection-custom-apply"
        data-state={state === true ? "on" : state === "mixed" ? "mixed" : "off"}
        aria-disabled={loading || undefined}
        title={hint ?? undefined}
        onMouseDown={preserveSelection}
        onClick={() => markAction(quickMarks)(custom)}
      >
        <MarkSample preset={custom} />
        <span>{state === true ? `Remove ${phrase}` : `Apply ${phrase}`}</span>
      </button>
      {extra}
    </div>
  );
}

function MarkBar({
  quickMarks, blocked, customOpen, customId, onToggleCustom, onClear,
}: {
  quickMarks?: VerseQuickMarks;
  blocked?: string | null;
  customOpen: boolean;
  customId: string;
  onToggleCustom: () => void;
  onClear: () => void;
}) {
  const presets = quickMarks?.presets ?? [];
  const loading = quickMarks?.status === "loading";
  const hint = markHint(quickMarks);
  const mark = markAction(quickMarks);
  const roving = useRovingToolbar();
  return (
    <div className="selection-markbar">
      {quickMarks ? (
        <div
          className="selection-quickmarks"
          role="toolbar"
          aria-label={quickMarks.scope === "text" ? "Marks for the selected text" : "Marks for the selected verses"}
          aria-busy={quickMarks.pending || loading || undefined}
          data-status={quickMarks.status}
          {...roving}
        >
          {presets.map((preset) => {
            const label = markPresetFullLabel(preset);
            const pressed = presetState(preset, quickMarks.marks);
            return (
              <button
                key={markPresetKey(preset)}
                type="button"
                className="selection-preset"
                data-kind={preset.kind}
                data-color={preset.color}
                aria-label={label}
                aria-pressed={pressed}
                aria-disabled={loading || undefined}
                title={hint ?? (pressed === true ? `Remove ${markPresetPhrase(preset)}` : label)}
                onMouseDown={preserveSelection}
                onClick={() => mark(preset)}
              >
                <MarkSample preset={preset} />
              </button>
            );
          })}
          <button
            type="button"
            className="selection-more-marks"
            aria-label="Other styles and colors"
            title="Other styles and colors"
            aria-expanded={customOpen}
            aria-controls={customOpen ? customId : undefined}
            onMouseDown={preserveSelection}
            onClick={onToggleCustom}
          >
            <ActionIcon kind="plus" />
          </button>
        </div>
      ) : blocked ? (
        <p className="selection-marks-blocked">{blocked}</p>
      ) : (
        <span />
      )}
      <button type="button" className="selection-dismiss" aria-label="Clear selection" title="Clear selection (Esc)" onMouseDown={preserveSelection} onClick={onClear}>
        <ActionIcon kind="close" />
      </button>
    </div>
  );
}

function CopyAction({ text }: { text: string }) {
  const [notice, setNotice] = useState<"idle" | "copied" | "failed">("idle");
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("copied");
    } catch {
      setNotice("failed");
    }
  }
  return (
    <button type="button" className="selection-action" onMouseDown={preserveSelection} onClick={() => void copyText()} data-notice={notice}>
      <ActionIcon kind={notice === "copied" ? "check" : "copy"} />
      <span aria-live="polite">{notice === "copied" ? "Copied" : notice === "failed" ? "Retry" : "Copy"}</span>
    </button>
  );
}

function MoreItem({ icon, label, onClick, href }: { icon: IconKind; label: string; onClick?: () => void; href?: string }) {
  const content = (
    <>
      <ActionIcon kind={icon} />
      <span>{label}</span>
    </>
  );
  return href ? (
    <a href={href} className="selection-more-item" onMouseDown={preserveSelection}>{content}</a>
  ) : (
    <button type="button" className="selection-more-item" onMouseDown={preserveSelection} onClick={onClick}>{content}</button>
  );
}

type CardBodyProps = Omit<Props, "visible" | "anchorRect" | "hasSelection" | "selectionReference" | "selectionKey">;

function SelectionCardBody({
  selectedText, selectedWord, quickMarks, marksBlocked, markExtra, onNote, notePending = false, noteWaiting = false, noteError = null, noteSignIn = null,
  hint = null, showExplore = false, onExplore, onResources, showTranslations = false, onTranslations, shareHref, onClear,
}: CardBodyProps) {
  const [customOpen, setCustomOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const customId = useId();
  const moreId = useId();
  const explore = showExplore && onExplore;
  const translations = showTranslations && onTranslations;
  const hasMore = !!onResources || !!translations || !!shareHref;
  const actionsRoving = useRovingToolbar();

  return (
    <>
      <MarkBar
        quickMarks={quickMarks}
        blocked={marksBlocked}
        customOpen={customOpen}
        customId={customId}
        onToggleCustom={() => setCustomOpen((open) => !open)}
        onClear={onClear}
      />
      {quickMarks && customOpen ? (
        <div id={customId}>
          <CustomMark quickMarks={quickMarks} extra={markExtra} />
        </div>
      ) : null}
      {quickMarks?.error ? <p className="selection-quick-error" role="alert">{quickMarks.error}</p> : null}
      {noteError ? <p className="selection-quick-error" role="alert">{noteError}</p> : null}
      {noteSignIn ? (
        <p className="selection-quick-error" role="alert">
          {noteSignIn.message} <a href={noteSignIn.href}>{noteSignIn.label}</a>
        </p>
      ) : null}

      {hint ? <p className="selection-hint">{hint}</p> : null}
      <div className="selection-actions" role="toolbar" aria-label="Selection actions" {...actionsRoving}>
        {onNote ? (
          <button
            type="button"
            className="selection-action"
            onMouseDown={preserveSelection}
            onClick={onNote}
            disabled={notePending || noteWaiting || !!noteSignIn}
            aria-busy={notePending || noteWaiting || undefined}
          >
            <ActionIcon kind="note" />
            <span>{notePending ? "Adding…" : "Note"}</span>
          </button>
        ) : null}
        {explore ? (
          <button
            type="button"
            className="selection-action"
            aria-label={selectedWord ? `Explore “${selectedWord}”` : "Explore"}
            onMouseDown={preserveSelection}
            onClick={onExplore}
          >
            <ActionIcon kind="spark" />
            <span>Explore</span>
          </button>
        ) : null}
        <CopyAction key={selectedText} text={selectedText} />
        {hasMore ? (
          <button
            type="button"
            className="selection-action"
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? moreId : undefined}
            onMouseDown={preserveSelection}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <ActionIcon kind="more" />
            <span>More</span>
          </button>
        ) : null}
      </div>

      {moreOpen && hasMore ? (
        <div id={moreId} className="selection-more">
          {onResources ? <MoreItem icon="book" label="Resources" onClick={onResources} /> : null}
          {translations ? <MoreItem icon="translate" label="Translations" onClick={onTranslations} /> : null}
          {shareHref ? <MoreItem icon="focus" label="Focus & share" href={shareHref} /> : null}
        </div>
      ) : null}
    </>
  );
}

export default function VerseActionBar({
  visible, anchorRect, hasSelection, selectionReference, selectionKey, ...cardProps
}: Props) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!visible || !hasSelection || !anchorRect || !popover) return;

    function updatePosition() {
      if (!popover || !anchorRect) return;
      const position = positionSelectionPopover(anchorRect, popover.getBoundingClientRect(), {
        width: window.innerWidth, height: window.innerHeight,
      });
      popover.style.top = `${position.top}px`;
      popover.style.left = `${position.left}px`;
      popover.style.setProperty("--selection-pointer-x", `${position.pointerLeft}px`);
      popover.dataset.placement = position.placement;
      popover.dataset.overlap = String(position.overlapsSelection);
      popover.dataset.ready = "true";
    }

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(popover);
    return () => observer.disconnect();
  }, [visible, hasSelection, anchorRect]);

  if (!visible || !hasSelection || !anchorRect) return null;

  return (
    <div
      ref={popoverRef}
      data-selection-popover="true"
      className="selection-popover"
      role="dialog"
      aria-label={selectionReference ? `Selection actions for ${selectionReference}` : "Selection actions"}
    >
      <div className="selection-card">
        <SelectionCardBody key={selectionKey ?? selectionReference} {...cardProps} />
      </div>
      <span className="selection-pointer" aria-hidden="true" />
    </div>
  );
}
