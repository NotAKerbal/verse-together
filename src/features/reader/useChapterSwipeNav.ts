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
  const touchIdRef = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchStartTime = useRef<number | null>(null);
  const dragDxRef = useRef(0);
  const navHrefRef = useRef<string | null>(null);
  const leavingRef = useRef(false);

  const [dragDx, setDragDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [animTargetX, setAnimTargetX] = useState<number | null>(null);

  const prevPreview = useMemo(() => describeBrowseHref(prevHref), [prevHref]);
  const nextPreview = useMemo(() => describeBrowseHref(nextHref), [nextHref]);

  const cancelTouch = useCallback(() => {
    touchIdRef.current = null;
    touchStartX.current = null;
    touchStartY.current = null;
    touchStartTime.current = null;
  }, []);

  const resetSwipeMotion = useCallback(() => {
    if (!leavingRef.current) {
      dragDxRef.current = 0;
      setAnimTargetX(null);
      setIsDragging(false);
      setDragDx(0);
    }
  }, []);

  const onTouchCancel = useCallback(
    (e?: ReactTouchEvent) => {
      if (
        e &&
        touchIdRef.current !== null &&
        !Array.from(e.changedTouches).some((touch) => touch.identifier === touchIdRef.current)
      ) {
        return;
      }
      cancelTouch();
      resetSwipeMotion();
    },
    [cancelTouch, resetSwipeMotion]
  );

  const onTouchStart = useCallback(
    (e: ReactTouchEvent) => {
      if (e.touches.length !== 1 || touchIdRef.current !== null) {
        cancelTouch();
        resetSwipeMotion();
        return;
      }
      const t = e.changedTouches[0];
      if (!t) return;
      touchIdRef.current = t.identifier;
      touchStartX.current = t.clientX;
      touchStartY.current = t.clientY;
      touchStartTime.current = Date.now();
    },
    [cancelTouch, resetSwipeMotion]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent) => {
      if (touchIdRef.current === null || touchStartX.current == null || touchStartY.current == null) return;
      if (e.touches.length > 1) {
        cancelTouch();
        resetSwipeMotion();
        return;
      }
      const t = Array.from(e.changedTouches).find((touch) => touch.identifier === touchIdRef.current);
      if (!t) return;
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      const horizontalEnough = Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2;
      if (!horizontalEnough) return;
      const direction = dx < 0 ? -1 : 1;
      const allowed = (direction < 0 && !!nextHref) || (direction > 0 && !!prevHref);
      const maxDrag = typeof window !== "undefined" ? Math.max(120, Math.floor(window.innerWidth * 0.92)) : 120;
      const clamp = allowed ? maxDrag : 24;
      const clamped = Math.max(-clamp, Math.min(clamp, dx));
      dragDxRef.current = clamped;
      setIsDragging(true);
      setDragDx(clamped);
    },
    [cancelTouch, nextHref, prevHref, resetSwipeMotion]
  );

  const onTouchEnd = useCallback(
    (e: ReactTouchEvent) => {
      if (
        touchIdRef.current === null ||
        touchStartX.current == null ||
        touchStartY.current == null ||
        touchStartTime.current == null
      ) {
        return;
      }
      const t = Array.from(e.changedTouches).find((touch) => touch.identifier === touchIdRef.current);
      if (!t) return;
      if (e.touches.length > 0) {
        if (dragDxRef.current !== 0) {
          setAnimTargetX(0);
        } else {
          resetSwipeMotion();
        }
        cancelTouch();
        return;
      }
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
      } else if (dragDxRef.current !== 0) {
        setAnimTargetX(0);
      } else {
        resetSwipeMotion();
      }
      cancelTouch();
    },
    [cancelTouch, nextHref, prevHref, resetSwipeMotion]
  );

  const onTransitionEnd = useCallback(() => {
    if (leavingRef.current && navHrefRef.current) {
      const href = navHrefRef.current;
      navHrefRef.current = null;
      leavingRef.current = false;
      onNavigate(href);
      return;
    }
    dragDxRef.current = 0;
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
