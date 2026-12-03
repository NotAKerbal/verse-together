"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import { normalizeScriptureVolume } from "@/lib/scriptureVolumes";

export function parseBrowseHref(
  href: string | undefined
): { volume: string; book: string; chapter: number; translation?: string } | null {
  if (!href) return null;
  const [pathname, query = ""] = href.split("?");
  const clean = pathname.split("#")[0];
  const parts = clean.split("/").filter(Boolean);
  const params = new URLSearchParams(query);
  const translation = params.get("translation") ?? undefined;
  if (parts.length >= 4 && parts[0] === "browse") {
    const vol = decodeURIComponent(parts[1] || "");
    const b = decodeURIComponent(parts[2] || "");
    const chStr = decodeURIComponent(parts[3] || "");
    const ch = Number(chStr);
    if (vol && b && Number.isFinite(ch)) return { volume: vol, book: b, chapter: ch, translation };
  }
  return null;
}

function describeBrowseHref(href: string | undefined): { reference: string } | null {
  const info = parseBrowseHref(href);
  if (!info) return null;
  const entry = scriptureCatalog.getBook(normalizeScriptureVolume(info.volume), info.book);
  return { reference: `${entry?.label ?? info.book} ${info.chapter}` };
}

type UseChapterSwipeNavOptions = {
  prevHref?: string;
  nextHref?: string;
  onNavigate: (href: string) => void;
};

export function useChapterSwipeNav({ prevHref, nextHref, onNavigate }: UseChapterSwipeNavOptions) {
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchStartTime = useRef<number | null>(null);
  const navHrefRef = useRef<string | null>(null);
  const leavingRef = useRef(false);

  const [dragDx, setDragDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [animTargetX, setAnimTargetX] = useState<number | null>(null);

  const prevPreview = useMemo(() => describeBrowseHref(prevHref), [prevHref]);
  const nextPreview = useMemo(() => describeBrowseHref(nextHref), [nextHref]);

  const cancelTouch = useCallback(() => {
    touchStartX.current = null;
    touchStartY.current = null;
    touchStartTime.current = null;
  }, []);

  const onTouchCancel = useCallback(() => {
    cancelTouch();
    if (!leavingRef.current) {
      setIsDragging(false);
      setDragDx(0);
    }
  }, [cancelTouch]);

  const onTouchStart = useCallback((e: ReactTouchEvent) => {
    const t = e.changedTouches[0];
    touchStartX.current = t.clientX;
    touchStartY.current = t.clientY;
    touchStartTime.current = Date.now();
  }, []);

  const onTouchMove = useCallback(
    (e: ReactTouchEvent) => {
      if (touchStartX.current == null || touchStartY.current == null) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      const horizontalEnough = Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2;
      if (!horizontalEnough) return;
      setIsDragging(true);
      const direction = dx < 0 ? -1 : 1;
      const allowed = (direction < 0 && !!nextHref) || (direction > 0 && !!prevHref);
      const maxDrag = typeof window !== "undefined" ? Math.max(120, Math.floor(window.innerWidth * 0.92)) : 120;
      const clamp = allowed ? maxDrag : 24;
      setDragDx(Math.max(-clamp, Math.min(clamp, dx)));
    },
    [nextHref, prevHref]
  );

  const onTouchEnd = useCallback(
    (e: ReactTouchEvent) => {
      if (touchStartX.current == null || touchStartY.current == null || touchStartTime.current == null) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      const dt = Date.now() - touchStartTime.current;
      const distanceThreshold = 48;
      const velocityOk = dt < 800;
      const horizontalEnough = Math.abs(dx) > distanceThreshold && Math.abs(dx) > Math.abs(dy) * 1.3;
      let targetHref: string | null = null;
      let slideX = 0;
      if (horizontalEnough && velocityOk) {
        if (dx < 0 && nextHref) {
          targetHref = nextHref;
          slideX = -window.innerWidth;
        } else if (dx > 0 && prevHref) {
          targetHref = prevHref;
          slideX = window.innerWidth;
        }
      }
      if (targetHref) {
        navHrefRef.current = targetHref;
        leavingRef.current = true;
        setAnimTargetX(slideX);
      } else {
        setAnimTargetX(0);
      }
      cancelTouch();
    },
    [cancelTouch, nextHref, prevHref]
  );

  const onTransitionEnd = useCallback(() => {
    if (leavingRef.current && navHrefRef.current) {
      const href = navHrefRef.current;
      navHrefRef.current = null;
      leavingRef.current = false;
      onNavigate(href);
      return;
    }
    setAnimTargetX(null);
    setIsDragging(false);
    setDragDx(0);
  }, [onNavigate]);

  const translateX = animTargetX !== null ? animTargetX : isDragging ? dragDx : 0;
  const maxWidth = typeof window !== "undefined" ? Math.max(120, Math.floor(window.innerWidth * 0.92)) : 120;
  const progress = Math.min(1, Math.max(0, Math.abs(translateX) / maxWidth));
  const overlayOpacity = progress * 0.9;
  const transition = animTargetX !== null ? "transform 240ms ease-out" : isDragging ? "none" : undefined;

  return {
    isDragging,
    animTargetX,
    translateX,
    overlayOpacity,
    transition,
    prevPreview,
    nextPreview,
    cancelTouch,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onTransitionEnd,
  };
}
