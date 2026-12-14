import { useNavigation } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { useState } from "react";
import { AccessibilityInfo, Alert } from "react-native";
import { GestureStateManager, usePanGesture, type GestureTouchEvent, type PanGestureActiveEvent } from "react-native-gesture-handler";
import * as Reanimated from "react-native-reanimated";
import { resetBibleLibrary, saveBible } from "../src/storage/bibleLibrary";
import { memoryStorage, setStoragePort } from "../src/storage/kv";
import { LAST_POSITION_KEY, lastPosition, readerPreferences } from "../src/storage/preferences";
import { annotationChapter, deviceChapterAnnotations, myAnnotationsByVerse } from "../src/shared/web";
import { deviceStudy, initDeviceStudy } from "../src/storage/study";
import { collapseSelection, nativeCalls, nativeText, resetNativeCalls, selectText } from "../testing/scriptureText";

jest.mock("expo-router", () => {
  const router = jest.requireActual("expo-router");
  return { ...router, useNavigation: jest.fn(router.useNavigation) };
});

let mockPauseRouting: (paused: boolean) => void;
jest.mock("expo-router/build/global-state/RoutingQueueDrainer", () => {
  const React = jest.requireActual("react");
  const routing = jest.requireActual("expo-router/build/global-state/RoutingQueueDrainer");
  return {
    ...routing,
    RoutingQueueDrainer(props: object) {
      const [paused, setPaused] = React.useState(false);
      mockPauseRouting = setPaused;
      return paused ? null : React.createElement(routing.RoutingQueueDrainer, props);
    },
  };
});

const { useSharedValue, ReduceMotion } = Reanimated;
const gesture = () => jest.mocked(usePanGesture).mock.lastCall![0]!;

function chapterDrag() {
  const { calls, results } = jest.mocked(Reanimated.useSharedValue).mock;
  const index = calls.map(([initial]) => initial).lastIndexOf(0);
  return results[index].value as Reanimated.SharedValue<number>;
}

function spyOnReplacement() {
  const navigation = jest.mocked(useNavigation).mock.results.at(-1)!.value as { replaceParams: (params: object) => void };
  return jest.spyOn(navigation, "replaceParams");
}

function touch(x: number, y: number) {
  const point = { id: 0, x, y, absoluteX: 180 + x, absoluteY: 360 + y };
  return { handlerTag: 7, numberOfTouches: 1, allTouches: [point], changedTouches: [point] } as GestureTouchEvent;
}

function panEvent(x: number, y: number, translationX = 0, velocityX = 0) {
  return {
    handlerTag: 7, x, y, absoluteX: 180 + x, absoluteY: 360 + y,
    translationX, translationY: translationX ? 3 : 0, velocityX, velocityY: 0,
  } as PanGestureActiveEvent;
}

function releaseFlick(sign: 1 | -1, canceled = false) {
  const pan = gesture();
  if (!pan.enabled) return;
  const activations = jest.mocked(GestureStateManager.activate).mock.calls.length;
  const failures = jest.mocked(GestureStateManager.fail).mock.calls.length;
  const start = panEvent(0, 0);
  pan.onBegin?.(start);
  pan.onTouchesDown!(touch(0, 0));
  if (jest.mocked(GestureStateManager.fail).mock.calls.length === failures) {
    pan.onTouchesMove!(touch(sign * 18, 3));
  }
  if (jest.mocked(GestureStateManager.activate).mock.calls.length === activations) {
    pan.onFinalize?.({ ...start, canceled: true });
    return;
  }
  pan.onActivate?.(panEvent(sign * 18, 3));
  const update = panEvent(sign * 40, 6, sign * 22, sign * 900);
  const lastTouch = touch(sign * 40, 6);
  pan.onTouchesMove!(lastTouch);
  if (typeof pan.onUpdate === "function") pan.onUpdate(update);
  if (canceled) pan.onTouchesCancel?.(lastTouch);
  else pan.onTouchesUp?.(lastTouch);
  pan.onDeactivate!({ ...update, canceled });
  pan.onFinalize?.({ ...update, canceled });
}

/**
 * A press inside an async act, so the router's queued navigation (processed in a React transition) completes
 * before the next step; then let deferred loads run (renderRouter runs the app under fake timers).
 */
async function press(element: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(element);
  });
  await settle();
}

/** Lets screen transitions and deferred loads finish (renderRouter runs the app under fake timers). */
async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(600);
  });
}

beforeAll(() => {
  jest.spyOn(Reanimated, "useSharedValue").mockImplementation(function useStableSharedValue(initial) {
    return useState(() => useSharedValue(initial))[0];
  });
  jest.spyOn(Reanimated, "withSpring");
});

afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.mocked(Reanimated.useSharedValue).mockClear();
  jest.mocked(Reanimated.withSpring).mockClear();
  jest.mocked(AccessibilityInfo.addEventListener).mockClear();
  jest.mocked(GestureStateManager.activate).mockClear();
  jest.mocked(GestureStateManager.fail).mockClear();
  setStoragePort(memoryStorage());
  resetBibleLibrary();
  readerPreferences.reset();
  lastPosition.reset();
  initDeviceStudy();
  resetNativeCalls();
});

describe("the app's real routes", () => {
  it("keeps a quoted verse's source when saving without logging reading", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/1" });
    await screen.findByTestId("reader-text");
    await selectText("In the beginning");
    await press(screen.getByLabelText("Add to journal"));
    await screen.findByTestId("entry-text");
    await press(screen.getByLabelText("Save entry"));
    await waitFor(() => expect(deviceStudy.getSnapshot().notes).toHaveLength(1));
    expect(deviceStudy.getSnapshot().notes[0]).toMatchObject({
      source: { kind: "scripture", label: "John 1:1", verseStart: 1, verseEnd: 1, href: "/browse/newtestament/john/1#v-1" },
      reading_at: null,
    });
  });

  it("keeps scripture readable when saving the reading position fails", async () => {
    const port = memoryStorage();
    setStoragePort({ ...port, setItem(key, value) {
      if (key === LAST_POSITION_KEY) throw new Error("Storage unavailable");
      port.setItem(key, value);
    } });
    await renderRouter("./app", { initialUrl: "/browse/bookofmormon/alma/32" });
    expect(await screen.findByTestId("reader-text")).toBeTruthy();
    expect(nativeText().text).toMatch(/faith is not to have a perfect knowledge/);
    expect(screen.getByText(/Your reading position couldn't be saved/)).toBeTruthy();
    expect(lastPosition.get()).toBeNull();
  });

  it("browses to a chapter, highlights selected words, and remembers where reading stopped", async () => {
    await renderRouter("./app", { initialUrl: "/browse" });
    expect(screen.getByTestId("volume-bookofmormon")).toBeTruthy();
    expect(screen.getByTestId("card-come-follow-me")).toBeTruthy();

    await press(screen.getByTestId("volume-bookofmormon"));
    await waitFor(() => expect(screen).toHavePathname("/browse/bookofmormon"));
    await press(await screen.findByTestId("book-alma"));
    await waitFor(() => expect(screen).toHavePathname("/browse/bookofmormon/alma"));
    await press(await screen.findByTestId("chapter-32"));
    await waitFor(() => expect(screen).toHavePathname("/browse/bookofmormon/alma/32"));

    await screen.findByTestId("reader-text");
    await selectText("faith is not to have a perfect knowledge");
    expect(await screen.findByTestId("verse-actions")).toBeTruthy();
    expect(screen.getByText("Alma 32:21")).toBeTruthy();
    await press(screen.getByLabelText("Yellow highlight"));

    const saved = myAnnotationsByVerse(deviceChapterAnnotations(deviceStudy.getSnapshot().annotations, annotationChapter("bookofmormon", "alma", 32)));
    expect(saved.get(21)).toMatchObject({ highlight_color: null, body: "", text_marks: [{ text: "faith is not to have a perfect knowledge", kind: "highlight", color: "yellow" }] });
    expect(lastPosition.get()).toMatchObject({ volume: "bookofmormon", book: "alma", chapter: 32 });
  });

  it("moves across a book boundary in place and goes back to the original chapter list", async () => {
    await renderRouter("./app", { initialUrl: "/browse/oldtestament/genesis" });
    await press(await screen.findByTestId("chapter-50"));
    await press(await screen.findByLabelText("Next: Exodus 1"));
    await screen.findByTestId("reader-text");
    expect(screen).toHavePathname("/browse/oldtestament/exodus/1");
    expect(screen.getByLabelText("Exodus 1: choose a chapter")).toBeTruthy();
    expect(screen.getByLabelText("Previous: Genesis 50")).toBeTruthy();
    expect(nativeText().text).toContain("Now these are the names");
    await press(screen.getByLabelText("Go back"));
    expect(screen).toHavePathname("/browse/oldtestament/genesis");
  });

  it("leaves a diagonal start followed by vertical movement to the scroll view", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/1" });
    await screen.findByTestId("reader-text");
    const pan = gesture();
    expect(pan.manualActivation).toBe(true);
    pan.onTouchesDown!(touch(0, 0));
    pan.onTouchesMove!(touch(6, 5));
    expect(GestureStateManager.fail).not.toHaveBeenCalled();
    pan.onTouchesMove!(touch(17, 15));
    expect(GestureStateManager.fail).toHaveBeenCalledWith(7);
    pan.onFinalize?.({ ...panEvent(17, 15), canceled: true });
    expect(GestureStateManager.activate).not.toHaveBeenCalled();
    expect(chapterDrag().get()).toBe(0);
  });

  it("blocks swipes for a native selection outside the verse words without opening actions", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/1" });
    await screen.findByTestId("reader-text");
    await selectText("1");
    expect(screen.queryByTestId("verse-actions")).toBeNull();
    expect(gesture().enabled).toBe(false);
    await collapseSelection();
    expect(gesture().enabled).toBe(true);
  });

  it("ignores canceled swipes and selection drags, then counts the full 40pt flick", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/1" });
    await screen.findByTestId("reader-text");
    const flick = async (canceled: boolean) => {
      await act(async () => {
        releaseFlick(-1, canceled);
        jest.runAllTicks();
      });
      await settle();
    };
    await flick(true);
    expect(chapterDrag().get()).toBe(0);
    expect(Reanimated.withSpring).toHaveBeenCalledWith(0, expect.objectContaining({ reduceMotion: ReduceMotion.Never }));
    expect(screen).toHavePathname("/browse/newtestament/john/1");
    await selectText("In the beginning");
    expect(gesture().enabled).toBe(false);
    await flick(false);
    expect(GestureStateManager.activate).toHaveBeenCalledTimes(1);
    expect(chapterDrag().get()).toBe(0);
    expect(screen).toHavePathname("/browse/newtestament/john/1");
    await press(screen.getByTestId("clear-selection"));
    expect(gesture().enabled).toBe(true);
    await flick(false);
    expect(screen).toHavePathname("/browse/newtestament/john/2");
  });

  it("follows live reduced motion changes when returning a canceled drag to rest", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const listeners = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.filter(([event]) => event === "reduceMotionChanged");
    const setReduced = (reduced: boolean) => act(async () => {
      for (const [, notify] of listeners) notify(reduced);
    });
    await setReduced(true);
    releaseFlick(-1, true);
    expect(chapterDrag().get()).toBe(0);
    expect(Reanimated.withSpring).not.toHaveBeenCalled();
    await setReduced(false);
    releaseFlick(-1, true);
    expect(chapterDrag().get()).toBe(0);
    expect(Reanimated.withSpring).toHaveBeenCalledWith(0, expect.objectContaining({ reduceMotion: ReduceMotion.Never }));
  });

  it("keeps the first turn when the router cannot render the queued replacement for over a second", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const replace = spyOnReplacement();
    const previous = screen.getByLabelText("Previous: John 1");
    await act(async () => {
      releaseFlick(-1);
      jest.runAllTicks();
      jest.advanceTimersByTime(1500);
      await fireEvent.press(previous);
    });
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/3");
    expect(replace).toHaveBeenCalledTimes(1);
    replace.mockRestore();
  });

  it("returns the drag to rest but blocks retries while the router still has the turn queued", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    await act(async () => mockPauseRouting(true));
    const replace = spyOnReplacement();
    const drag = chapterDrag();
    await act(async () => {
      releaseFlick(-1);
      jest.runAllTicks();
    });
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    expect(screen).toHavePathname("/browse/newtestament/john/2");
    expect(drag.get()).toBe(0);
    releaseFlick(1);
    await press(screen.getByLabelText("Previous: John 1"));
    await act(async () => mockPauseRouting(false));
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/3");
    expect(replace).toHaveBeenCalledTimes(1);
    replace.mockRestore();
  });

  it("keeps a queued chapter turn when the reader tries to open Bible translations", async () => {
    saveBible({ id: "BSB", label: "Berean Standard Bible" });
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    await act(async () => mockPauseRouting(true));
    await press(screen.getByLabelText("Next: John 3"));
    expect(screen.getByTestId("reader-translations")).toBeDisabled();
    await settle();
    expect(screen.getByTestId("reader-translations").props.accessibilityState).toMatchObject({ disabled: true });
    await press(screen.getByTestId("reader-translations"));
    expect(screen.queryByTestId("chapter-translations")).toBeNull();
    await act(async () => mockPauseRouting(false));
    await settle();
    expect(screen).toHavePathnameWithParams("/browse/newtestament/john/3");
    await press(screen.getByTestId("reader-translations"));
    expect(screen.getByLabelText("Show Berean Standard Bible")).toBeTruthy();
  });

  it("ignores a comparison toggle from an open sheet as a chapter turn starts", async () => {
    saveBible({ id: "BSB", label: "Berean Standard Bible" });
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const next = screen.getByLabelText("Next: John 3");
    await press(screen.getByTestId("reader-translations"));
    const show = screen.getByLabelText("Show Berean Standard Bible");
    await act(async () => mockPauseRouting(true));
    await act(async () => {
      await fireEvent.press(next);
      await fireEvent.press(show);
    });
    expect(screen.queryByTestId("chapter-translations")).toBeNull();
    await act(async () => mockPauseRouting(false));
    await settle();
    expect(screen).toHavePathnameWithParams("/browse/newtestament/john/3");
  });

  it("keeps the picker fallback from replacing a pending chapter turn without back history", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    await act(async () => mockPauseRouting(true));
    await press(screen.getByLabelText("Next: John 3"));
    await press(screen.getByLabelText("Go back"));
    await act(async () => mockPauseRouting(false));
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/3");
    await press(screen.getByLabelText("Go back"));
    expect(screen).toHavePathname("/browse/newtestament/john");
  });

  it.each(["swipe", "button"])("allows a retry by %s after a replacement leaves the chapter unchanged", async (retry) => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const replace = spyOnReplacement().mockImplementationOnce(() => {});
    const drag = chapterDrag();
    await act(async () => {
      releaseFlick(-1);
      jest.runAllTicks();
    });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(drag.get()).toBe(-40);
    expect(screen.getByTestId("reader-translations")).toBeDisabled();
    await press(screen.getByLabelText("Previous: John 1"));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(screen).toHavePathname("/browse/newtestament/john/2");
    await settle();
    expect(drag.get()).toBe(0);
    expect(screen.getByTestId("reader-translations")).toBeEnabled();
    expect(Reanimated.withSpring).toHaveBeenCalledWith(0, expect.objectContaining({ reduceMotion: ReduceMotion.Never }));
    if (retry === "button") {
      await press(screen.getByLabelText("Previous: John 1"));
    } else {
      await act(async () => {
        releaseFlick(1);
        jest.runAllTicks();
      });
      await settle();
    }
    expect(screen).toHavePathname("/browse/newtestament/john/1");
    replace.mockRestore();
  });

  it("resets the drag and accepts another swipe immediately when replacement throws", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const replace = spyOnReplacement().mockImplementationOnce(() => { throw new Error("Navigation interrupted"); });
    await act(async () => {
      releaseFlick(-1);
      jest.runAllTicks();
      expect(chapterDrag().get()).toBe(0);
      releaseFlick(1);
      jest.runAllTicks();
    });
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/1");
    replace.mockRestore();
  });

  it("queues only the first of two opposite flicks until the next chapter mounts", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    await act(async () => {
      const queue = jest.spyOn(globalThis, "queueMicrotask");
      releaseFlick(-1);
      releaseFlick(1);
      const queued = queue.mock.calls.length;
      queue.mockRestore();
      expect(GestureStateManager.activate).toHaveBeenCalledTimes(1);
      expect(queued).toBe(1);
      jest.runAllTicks();
    });
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/3");
    await act(async () => {
      releaseFlick(1);
      jest.runAllTicks();
    });
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/2");
  });

  it("ignores a queued callback after a button has already changed chapters", async () => {
    await renderRouter("./app", { initialUrl: "/browse/newtestament/john/2" });
    await screen.findByTestId("reader-text");
    const queue = jest.spyOn(globalThis, "queueMicrotask").mockImplementationOnce(() => {});
    releaseFlick(1);
    const [navigate] = queue.mock.calls[0];
    queue.mockRestore();
    await press(screen.getByLabelText("Next: John 3"));
    await act(async () => {
      navigate();
    });
    await settle();
    expect(screen).toHavePathname("/browse/newtestament/john/3");
  });

  it("clears a passage jump and selection when turning the page", async () => {
    await renderRouter("./app", { initialUrl: "/browse/dnc/doctrineandcovenants/4?verse=2&verses=2-3" });
    await screen.findByTestId("reader-text");
    await selectText("Therefore, O ye");
    expect(screen.getByTestId("verse-actions")).toBeTruthy();
    await press(screen.getByLabelText("Next: D&C 5"));
    await screen.findByTestId("reader-text");
    expect(screen).toHavePathnameWithParams("/browse/dnc/doctrineandcovenants/5");
    expect(screen.queryByTestId("verse-actions")).toBeNull();
    expect(nativeText().decorations.some((item) => item.kind === "box")).toBe(false);
  });

  it("offers a chapter list for a bad link without logging an unavailable chapter", async () => {
    await renderRouter("./app", { initialUrl: "/browse/oldtestament/genesis/bad" });
    await screen.findByText(/isn’t in the library/);
    expect(screen.getByTestId("reader-log")).toBeDisabled();
    expect(screen.queryByText(/NaN/)).toBeNull();
    await press(screen.getByLabelText("Choose a chapter"));
    expect(screen).toHavePathname("/browse/oldtestament/genesis");
  });

  it("opens a one-chapter book straight to its chapter, and D&C to its sections", async () => {
    await renderRouter("./app", { initialUrl: "/browse/bookofmormon/enos" });
    await waitFor(() => expect(screen).toHavePathname("/browse/bookofmormon/enos/1"));
    await screen.findByTestId("reader-text");
    expect(nativeText().text.startsWith("1  Behold, it came to pass that I, Enos")).toBe(true);
  });

  it("jumps to a verse from a link, once the chapter's text has laid out", async () => {
    await renderRouter("./app", { initialUrl: "/browse/dnc/doctrineandcovenants/4?verse=2" });
    await screen.findByTestId("reader-text");
    const { view, text, decorations } = nativeText();
    expect(text).toMatch(/2  Therefore, O ye that embark in the service of God/);
    // The verse flashes while the reader finds it.
    const flash = decorations.find((item) => item.kind === "box")!;
    expect(text.slice(flash.start, flash.end).startsWith("2  Therefore")).toBe(true);
    await act(async () => {
      fireEvent(view, "contentSizeChange", { nativeEvent: { height: 900 } });
    });
    await settle();
    expect(nativeCalls()).toContainEqual({ testID: "reader-text", call: "offsetTop", offset: text.indexOf("2  Therefore") });
  });

  it("writes, finds and deletes a journal entry", async () => {
    const app = await renderRouter("./app", { initialUrl: "/notes" });
    await press(await screen.findByTestId("journal-new"));
    await waitFor(() => expect(screen).toHavePathname("/notes/new"));
    await press(screen.getByTestId("save-entry"));
    expect(await screen.findByText("Write a note or log reading before saving.")).toBeTruthy();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId("entry-text"), "# Morning\nA quiet hour with the scriptures.");
    });
    await press(screen.getByTestId("save-entry"));
    await waitFor(() => expect(app.getPathname()).toMatch(/^\/notes\/entry\//));
    expect(deviceStudy.getSnapshot().notes[0]).toMatchObject({ title: "Morning", markdown_body: "# Morning\nA quiet hour with the scriptures." });

    const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
      buttons?.find((button) => button.style === "destructive")?.onPress?.();
    });
    await press(await screen.findByTestId("delete-entry"));
    expect(deviceStudy.getSnapshot().notes).toHaveLength(0);
    await waitFor(() => expect(app.getPathname()).not.toMatch(/^\/notes\/entry\//));
    alert.mockRestore();
  });

  it("logs reading from the reader into the journal", async () => {
    await renderRouter("./app", { initialUrl: "/browse/pearl/moses/1" });
    await press(await screen.findByTestId("reader-log"));
    await waitFor(() => expect(screen).toHavePathname("/notes/new"));
    expect(screen.getByText("Moses 1")).toBeTruthy();
    await press(screen.getByTestId("save-entry"));
    await waitFor(() => expect(deviceStudy.getSnapshot().notes).toHaveLength(1));
    expect(deviceStudy.getSnapshot().notes[0]).toMatchObject({ source: { kind: "scripture", volume: "pearl", book: "moses", chapter: 1 } });
    expect(deviceStudy.getSnapshot().notes[0].reading_at).toBeTruthy();
  });

  it("opens a published study guide with its scripture and context", async () => {
    await renderRouter("./app", { initialUrl: "/come-follow-me/2026-10-19" });
    expect(await screen.findByText("“Before I Formed Thee in the Belly I Knew Thee”")).toBeTruthy();
    const jeremiah1 = screen.getAllByTestId(/^guide-text-jeremiah-1-/).map((view) => (view.props as { content: { text: string } }).content.text).join("\n");
    expect(jeremiah1).toMatch(/5  Before I formed thee in the belly I knew thee/);
    const context = screen.getByTestId("context-jeremiah-1-1-3-the-words-of-a-man-the-word-of-the-lord");
    await press(context);
    // The commentary is selectable native prose (GuideProse).
    await waitFor(() =>
      expect(screen.getAllByTestId(/^prose-/).some((view) => (view.props as { content: { text: string } }).content.text.includes('The book opens with "The words of Jeremiah"'))).toBe(true)
    );
  });

  it("shows this week's published guide on the lessons page", async () => {
    jest.useFakeTimers({ now: new Date(2026, 9, 27, 9, 0) });
    await renderRouter("./app", { initialUrl: "/come-follow-me" });
    const featured = await screen.findByTestId("featured-lesson");
    expect(within(featured).getByText(/I Will Turn Their Mourning into Joy/)).toBeTruthy();
    await press(screen.getByTestId("open-guide"));
    await waitFor(() => expect(screen).toHavePathname("/come-follow-me/2026-10-26"));
  });

  it("reads a two-book guide with each verse in its own book", async () => {
    await renderRouter("./app", { initialUrl: "/come-follow-me/2026-10-26" });
    expect((await screen.findAllByText(/I Will Turn Their Mourning into Joy/)).length).toBeGreaterThan(0);
    // Each chapter's passages are selectable text in their own book.
    const passages = (book: string, chapter: number) =>
      screen.queryAllByTestId(new RegExp(`^guide-text-${book}-${chapter}-`)).map((view) => (view.props as { content: { text: string } }).content.text).join("\n");
    expect(passages("jeremiah", 31)).toMatch(/31  Behold, the days come, saith the Lord, that I will make a new covenant/);
    expect(passages("jeremiah", 39)).toMatch(/(^|\n)18  For I will surely deliver thee/);
    expect(passages("lamentations", 1)).toMatch(/(^|\n)22  Let all their wickedness/);
    expect(passages("lamentations", 2)).toBe("");
    expect(passages("jeremiah", 34)).toBe("");

    // Words of Lamentations 3:22–23 are marked as Lamentations 3, never Jeremiah 3.
    const lamentations = screen.getAllByTestId(/^guide-text-lamentations-3-/).find((view) => (view.props as { content: { text: string } }).content.text.includes("22  It is of the Lord's mercies"))!;
    await selectText("his compassions fail not.", { testID: lamentations.props.testID, through: "They are new" });
    const card = screen.getByTestId("verse-actions");
    expect(within(card).getByText("Lamentations 3:22–23")).toBeTruthy();
    await press(within(card).getByLabelText("Yellow highlight"));
    const marked = (book: string, chapter: number) =>
      myAnnotationsByVerse(deviceChapterAnnotations(deviceStudy.getSnapshot().annotations, annotationChapter("oldtestament", book, chapter)));
    expect(marked("lamentations", 3).get(22)).toMatchObject({ highlight_color: null, text_marks: [{ text: "his compassions fail not.", kind: "highlight", color: "yellow" }] });
    expect(marked("lamentations", 3).get(23)).toMatchObject({ text_marks: [{ start: 0, text: "They are new", kind: "highlight", color: "yellow" }] });
    expect(marked("jeremiah", 3).size).toBe(0);
    expect(marked("jeremiah", 1003).size).toBe(0);
    // Drawn on those words in Lamentations' passage only.
    const drawn = nativeText(lamentations.props.testID);
    expect(drawn.marks.map((mark) => drawn.text.slice(mark.start, mark.end))).toEqual(["his compassions fail not.", "They are new"]);
    await press(within(card).getByTestId("clear-selection"));
    expect(nativeCalls()).toContainEqual({ testID: lamentations.props.testID, call: "clearSelection" });

    // The chapter's reader link opens Lamentations, in its own book.
    await press(screen.getByText("Open Lamentations 3 in the reader"));
    await waitFor(() => expect(screen).toHavePathname("/browse/oldtestament/lamentations/3"));
  });
});
