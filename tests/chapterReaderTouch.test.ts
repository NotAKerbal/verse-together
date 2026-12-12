import type { TouchEvent as ReactTouchEvent } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const hooks = vi.hoisted(() => {
  type EffectRecord = { deps?: readonly unknown[]; cleanup?: () => void };
  let slots: unknown[] = [];
  let cursor = 0;
  let pendingEffects: Array<{ index: number; create: () => void | (() => void); deps?: readonly unknown[] }> = [];

  function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined) {
    if (!prev || !next || prev.length !== next.length) return true;
    return prev.some((value, index) => !Object.is(value, next[index]));
  }

  return {
    reset() {
      for (const slot of slots) {
        if (slot && typeof slot === "object" && "cleanup" in slot && typeof (slot as EffectRecord).cleanup === "function") {
          (slot as EffectRecord).cleanup?.();
        }
      }
      slots = [];
      cursor = 0;
      pendingEffects = [];
    },
    render<T>(fn: () => T): T {
      cursor = 0;
      pendingEffects = [];
      const result = fn();
      for (const effect of pendingEffects) {
        const record = slots[effect.index] as EffectRecord | undefined;
        if (!record || depsChanged(record.deps, effect.deps)) {
          record?.cleanup?.();
          const cleanup = effect.create();
          slots[effect.index] = {
            deps: effect.deps,
            cleanup: typeof cleanup === "function" ? cleanup : undefined,
          } satisfies EffectRecord;
        }
      }
      return result;
    },
    useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const index = cursor++;
      if (!(index in slots)) {
        slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        slots[index] = typeof next === "function" ? (next as (prev: T) => T)(slots[index] as T) : next;
      };
      return [slots[index] as T, setState];
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index] as { current: T };
    },
    useMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
      const index = cursor++;
      const prev = slots[index] as { value: T; deps?: readonly unknown[] } | undefined;
      if (!prev || depsChanged(prev.deps, deps)) {
        const value = factory();
        slots[index] = { value, deps };
        return value;
      }
      return prev.value;
    },
    useCallback<T>(fn: T, deps?: readonly unknown[]): T {
      return this.useMemo(() => fn, deps);
    },
    useEffect(create: () => void | (() => void), deps?: readonly unknown[]) {
      const index = cursor++;
      pendingEffects.push({ index, create, deps });
    },
    useLayoutEffect(create: () => void | (() => void), deps?: readonly unknown[]) {
      const index = cursor++;
      pendingEffects.push({ index, create, deps });
    },
  };
});

vi.mock("react", () => ({
  useState: hooks.useState,
  useRef: hooks.useRef,
  useMemo: hooks.useMemo,
  useCallback: hooks.useCallback.bind(hooks),
  useEffect: hooks.useEffect,
  useLayoutEffect: hooks.useLayoutEffect,
}));

vi.mock("@/lib/scriptureCatalog", () => ({
  scriptureCatalog: {
    getBook: (_volume: string, book: string) => ({ label: book === "alma" ? "Alma" : book }),
  },
}));

vi.mock("@/lib/selectionGesture", () => ({
  watchSelectionGesture: () => () => {},
  suppressNativeSelectionMenu: () => () => {},
}));

import { useChapterSelection } from "../src/features/reader/useChapterSelection";
import { useChapterSwipeNav } from "../src/features/reader/useChapterSwipeNav";

type TouchPoint = { identifier: number; clientX: number; clientY: number };

function makeTouchEvent(changedTouches: TouchPoint[], touches: TouchPoint[] = changedTouches) {
  let prevented = false;
  let stopped = false;
  const event = {
    changedTouches,
    touches,
    target: null,
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
  } as unknown as ReactTouchEvent;
  return {
    event,
    wasPrevented: () => prevented,
    wasStopped: () => stopped,
  };
}

type Listener = (event: unknown) => void;

function createEventBus() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, listener: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
    fire(type: string, event: unknown) {
      listeners.get(type)?.forEach((listener) => listener(event));
    },
  };
}

describe("chapter reader touch navigation and selection handles", () => {
  let windowBus: ReturnType<typeof createEventBus>;
  let documentBus: ReturnType<typeof createEventBus>;

  beforeEach(() => {
    hooks.reset();
    windowBus = createEventBus();
    documentBus = createEventBus();
    vi.stubGlobal("window", {
      innerWidth: 1280,
      innerHeight: 800,
      scrollY: 0,
      matchMedia: () => ({ matches: true }),
      addEventListener: windowBus.addEventListener,
      removeEventListener: windowBus.removeEventListener,
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (id: ReturnType<typeof setTimeout> | undefined) => globalThis.clearTimeout(id),
      getSelection: () => null,
      scrollBy: () => {},
    });
    vi.stubGlobal("document", {
      addEventListener: documentBus.addEventListener,
      removeEventListener: documentBus.removeEventListener,
      documentElement: { scrollHeight: 1600 },
      elementFromPoint: () => null,
    });
    vi.stubGlobal("navigator", {
      maxTouchPoints: 5,
      vibrate: () => true,
    });
  });

  afterEach(() => {
    hooks.reset();
    vi.unstubAllGlobals();
  });

  test("an ordinary tap on a touch-capable desktop viewport clears swipe state immediately so arrow shortcuts stay active", () => {
    const onNavigate = vi.fn();
    const renderSwipe = () =>
      hooks.render(() =>
        useChapterSwipeNav({
          prevHref: "/browse/bookofmormon/alma/31",
          nextHref: "/browse/bookofmormon/alma/33",
          onNavigate,
        })
      );

    let swipe = renderSwipe();
    swipe.onTouchStart(makeTouchEvent([{ identifier: 1, clientX: 200, clientY: 300 }]).event);
    swipe = renderSwipe();
    swipe.onTouchEnd(makeTouchEvent([{ identifier: 1, clientX: 200, clientY: 300 }], []).event);
    swipe = renderSwipe();

    expect(swipe.isDragging).toBe(false);
    expect(swipe.animTargetX).toBeNull();
    expect(swipe.translateX).toBe(0);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  test("two stationary fingers lifting the first finger never triggers chapter navigation", () => {
    const onNavigate = vi.fn();
    const renderSwipe = () =>
      hooks.render(() =>
        useChapterSwipeNav({
          prevHref: "/browse/bookofmormon/alma/31",
          nextHref: "/browse/bookofmormon/alma/33",
          onNavigate,
        })
      );

    const finger1 = { identifier: 1, clientX: 100, clientY: 300 };
    const finger2 = { identifier: 2, clientX: 250, clientY: 300 };

    let swipe = renderSwipe();
    swipe.onTouchStart(makeTouchEvent([finger1], [finger1]).event);
    swipe = renderSwipe();
    swipe.onTouchStart(makeTouchEvent([finger2], [finger1, finger2]).event);
    swipe = renderSwipe();
    swipe.onTouchEnd(makeTouchEvent([finger1], [finger2]).event);
    swipe = renderSwipe();

    expect(swipe.isDragging).toBe(false);
    expect(swipe.animTargetX).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  test("a selection-handle drag ignores unrelated second touches until its initiating touch ends", () => {
    (globalThis.window as unknown as { innerWidth: number }).innerWidth = 390;
    const verseListRef = { current: null };
    const renderSelection = () =>
      hooks.render(() =>
        useChapterSelection({
          verseListRef,
          verses: [{ verse: 1, text: "In the beginning" }],
          overlayOpen: false,
          restoreKey: null,
          onLongPressStart: () => {},
        })
      );

    const finger1 = { identifier: 11, clientX: 120, clientY: 200 };
    const finger2 = { identifier: 22, clientX: 260, clientY: 220 };

    let selection = renderSelection();
    const startHandle = makeTouchEvent([finger1], [finger1]);
    selection.beginHandleDrag("end", startHandle.event);
    expect(startHandle.wasStopped()).toBe(true);
    expect(startHandle.wasPrevented()).toBe(true);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(true);

    const strayMove = makeTouchEvent([finger2], [finger1, finger2]);
    expect(selection.touch.onTouchMove(strayMove.event)).toBe(true);
    expect(strayMove.wasPrevented()).toBe(false);

    const strayEnd = makeTouchEvent([finger2], [finger1]);
    expect(selection.touch.onTouchEnd(strayEnd.event)).toBe(true);
    windowBus.fire("touchend", strayEnd.event);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(true);

    const trackedEnd = makeTouchEvent([finger1], []);
    expect(selection.touch.onTouchEnd(trackedEnd.event)).toBe(true);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(false);
  });

  test("a second finger landing on the opposite selection handle does not hijack an active handle drag", () => {
    (globalThis.window as unknown as { innerWidth: number }).innerWidth = 390;
    const verseListRef = { current: null };
    const renderSelection = () =>
      hooks.render(() =>
        useChapterSelection({
          verseListRef,
          verses: [{ verse: 1, text: "In the beginning" }],
          overlayOpen: false,
          restoreKey: null,
          onLongPressStart: () => {},
        })
      );

    const fingerA = { identifier: 31, clientX: 200, clientY: 200 };
    const fingerB = { identifier: 32, clientX: 100, clientY: 200 };

    let selection = renderSelection();
    selection.beginHandleDrag("end", makeTouchEvent([fingerA], [fingerA]).event);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(true);

    const secondHandleTouch = makeTouchEvent([fingerB], [fingerA, fingerB]);
    selection.beginHandleDrag("start", secondHandleTouch.event);
    expect(secondHandleTouch.wasStopped()).toBe(true);
    expect(secondHandleTouch.wasPrevented()).toBe(true);
    selection = renderSelection();

    selection.touch.onTouchEnd(makeTouchEvent([fingerB], [fingerA]).event);
    windowBus.fire("touchend", makeTouchEvent([fingerB], [fingerA]).event);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(true);

    selection.touch.onTouchEnd(makeTouchEvent([fingerA], []).event);
    selection = renderSelection();
    expect(selection.isCustomTouchSelecting).toBe(false);
  });

  test("a second finger landing inside the reader or on a handle cancels an armed long-press timer", () => {
    vi.useFakeTimers();
    try {
      (globalThis.window as unknown as { innerWidth: number }).innerWidth = 390;
      const verseListRef = { current: null };
      const onLongPressStart = vi.fn();
      const renderSelection = () =>
        hooks.render(() =>
          useChapterSelection({
            verseListRef,
            verses: [{ verse: 1, text: "In the beginning" }],
            overlayOpen: false,
            restoreKey: null,
            onLongPressStart,
          })
        );

      const verseTarget = {
        closest: (selector: string) => (selector === "[data-verse-selectable='true']" ? {} : null),
      };
      const fingerA = { identifier: 41, clientX: 100, clientY: 200 };
      const fingerB = { identifier: 42, clientX: 200, clientY: 200 };

      renderSelection();
      let selection = renderSelection();
      expect(selection.customMobileSelectionEnabled).toBe(true);

      const firstStart = makeTouchEvent([fingerA], [fingerA]).event;
      (firstStart as unknown as { target: unknown }).target = verseTarget;
      selection.touch.onTouchStart(firstStart, () => {});
      expect(vi.getTimerCount()).toBe(1);

      const secondStart = makeTouchEvent([fingerB], [fingerA, fingerB]).event;
      (secondStart as unknown as { target: unknown }).target = verseTarget;
      selection.touch.onTouchStart(secondStart, () => {});
      expect(vi.getTimerCount()).toBe(0);
      selection.touch.onTouchEnd(makeTouchEvent([fingerB], [fingerA]).event);

      const rearmStart = makeTouchEvent([fingerA], [fingerA]).event;
      (rearmStart as unknown as { target: unknown }).target = verseTarget;
      selection.touch.onTouchStart(rearmStart, () => {});
      expect(vi.getTimerCount()).toBe(1);

      const secondOnHandle = makeTouchEvent([fingerB], [fingerA, fingerB]);
      selection.beginHandleDrag("end", secondOnHandle.event);
      expect(secondOnHandle.wasStopped()).toBe(true);
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(400);
      selection = renderSelection();
      expect(selection.isCustomTouchSelecting).toBe(false);
      expect(onLongPressStart).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("releasing a swiped finger while another finger remains down outside the reader cancels navigation", () => {
    const onNavigate = vi.fn();
    const renderSwipe = () =>
      hooks.render(() =>
        useChapterSwipeNav({
          prevHref: "/browse/bookofmormon/alma/31",
          nextHref: "/browse/bookofmormon/alma/33",
          onNavigate,
        })
      );

    const fingerAStart = { identifier: 51, clientX: 300, clientY: 200 };
    const fingerAMove = { identifier: 51, clientX: 180, clientY: 200 };
    const fingerBOutside = { identifier: 52, clientX: 40, clientY: 40 };

    let swipe = renderSwipe();
    swipe.onTouchStart(makeTouchEvent([fingerAStart], [fingerAStart]).event);
    swipe = renderSwipe();
    swipe.onTouchMove(makeTouchEvent([fingerAMove], [fingerAMove]).event);
    swipe = renderSwipe();
    expect(swipe.isDragging).toBe(true);

    swipe.onTouchEnd(makeTouchEvent([fingerAMove], [fingerBOutside]).event);
    swipe = renderSwipe();
    expect(swipe.animTargetX).toBe(0);
    swipe.onTransitionEnd();
    swipe = renderSwipe();
    expect(swipe.isDragging).toBe(false);
    expect(swipe.animTargetX).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
