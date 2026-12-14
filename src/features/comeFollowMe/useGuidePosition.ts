"use client";

import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";
import { useAuth } from "@/lib/auth";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import type { ChapterRange } from "@/lib/comeFollowMe";
import { guidePosition } from "./dailyStudy";

function usePositionKey(week: string) {
  const { user, loading, authUser, error, pendingDeletion } = useAuth();
  if (loading || error || pendingDeletion || (!user && authUser) || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
  return `vt:cfm:verse:${user?.id ?? "device"}:${week}`;
}

function read(key: string | null) {
  try {
    return key ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("pageshow", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("pageshow", update);
  };
}

export function useGuidePosition(week: string, readings: ChapterRange[]) {
  const key = usePositionKey(week);
  const anchor = useSyncExternalStore(subscribe, () => read(key), () => null);
  return guidePosition(anchor, readings, scriptureCatalog);
}

export function useRememberGuideVerse(week: string, root: RefObject<HTMLElement | null>, chapter: number | null) {
  const key = usePositionKey(week);
  useLayoutEffect(() => {
    if (!key || chapter == null) return;
    const container = root.current?.querySelector(`section[data-chapter="${chapter}"]`);
    if (!container) return;
    const verses = container.querySelectorAll('li[data-cfm-selection="scripture"][id]');
    let last: string | undefined;
    let timer: number | undefined;
    const remember = () => {
      if (!container.getClientRects().length) return;
      const line = Math.max(0, document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0) + 36;
      let low = 0;
      let high = verses.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (verses[middle].getBoundingClientRect().top <= line) low = middle + 1;
        else high = middle;
      }
      const anchor = verses[low - 1]?.id;
      if (!anchor || last === anchor) return;
      try {
        window.localStorage.setItem(key, anchor);
        last = anchor;
      } catch {
        return;
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(remember, 180);
    };
    const flush = () => {
      window.clearTimeout(timer);
      remember();
    };
    const beforeLink = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) flush();
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("pagehide", flush);
    document.addEventListener("click", beforeLink, true);
    return () => {
      flush();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("click", beforeLink, true);
    };
  }, [key, root, chapter]);
}
