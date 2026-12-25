import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useChapterSelection } from "../src/features/reader/useChapterSelection";

const VERSE = { verse: 2, text: "They began to have success" };

vi.mock("@/lib/verseSelection", async (original) => ({
  ...(await original<typeof import("../src/lib/verseSelection")>()),
  selectedVerseRanges: () => [{ verse: 2, start: 0, end: 26, text: "They began to have success" }],
  restoreVerseRange: (_container: unknown, [range]: Array<{ start: number; end: number }>) => ({
    startContainer: "text", startOffset: range.start, endContainer: "text", endOffset: range.end,
  }),
  scriptureClientRects: () => [],
  scriptureTextNodes: (element: { nodes: unknown[] }) => element.nodes,
}));

type Selection = ReturnType<typeof useChapterSelection>;

type Node = { data: string; length: number };
type TextElement = { nodes: Node[]; closest: (selector: string) => unknown };
const textNode = (data: string): Node => ({ data, length: data.length });
const verseText = (...parts: string[]): TextElement => {
  const element: TextElement = {
    nodes: parts.map(textNode),
    closest: (selector) => (selector.includes("data-verse-text") ? element : selector.includes("data-verse-selectable") ? verse : null),
  };
  return element;
};
const firstCopy = verseText("They began ", "to have success");
const secondCopy = verseText(" They ", "began to have success ");
const verse = {
  closest: (selector: string) => (selector.includes("data-verse-selectable") ? verse : null),
  querySelector: () => firstCopy,
};
let points: Array<[string, unknown, number]> = [];
const list = { contains: () => true, closest: () => null };
let dialogs: Array<{ matches: () => boolean; getClientRects: () => unknown[] }> = [];
const applied: unknown[] = [];

function mount(options: { tapSelectsVerse?: boolean; overlayOpen?: boolean } = {}): Selection {
  const mounted: { current?: Selection } = {};
  function Probe() {
    const selection = useChapterSelection({
      verseListRef: { current: list as unknown as HTMLOListElement },
      verses: [VERSE],
      overlayOpen: options.overlayOpen ?? false,
      restoreKey: null,
      onLongPressStart: () => {},
      tapSelectsVerse: options.tapSelectsVerse ?? true,
    });
    Object.assign(mounted, { current: selection });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return mounted.current!;
}

function touch(type: "start" | "end", x = 100, y = 200, target: unknown = verse) {
  const point = { identifier: 1, clientX: x, clientY: y };
  return {
    target,
    changedTouches: [point],
    touches: type === "start" ? [point] : [],
    cancelable: true,
    preventDefault: vi.fn(),
  } as unknown as Parameters<Selection["touch"]["onTouchStart"]>[0];
}

vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const touchMode = [null, false, null, false, false, []];
  let call = 0;
  return {
    ...react,
    useState: (initial: unknown) => {
      const index = call++ % touchMode.length;
      return [index === 3 ? true : typeof initial === "function" ? (initial as () => unknown)() : initial, () => {}];
    },
  };
});

describe("tapping a verse on a touch screen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dialogs = [];
    applied.length = 0;
    points = [];
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("navigator", { vibrate: (pattern: unknown) => applied.push(pattern) });
    vi.stubGlobal("document", {
      querySelectorAll: () => dialogs,
      createRange: () => ({
        setStart: (node: unknown, offset: number) => points.push(["start", node, offset]),
        setEnd: (node: unknown, offset: number) => points.push(["end", node, offset]),
        getClientRects: () => [{ top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 }],
        getBoundingClientRect: () => ({ top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 }),
      }),
    });
    list.contains = () => true;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("selects the verse and keeps the browser's click from landing on the menu", () => {
    const { touch: handlers } = mount();
    handlers.onTouchStart(touch("start"), () => {});
    const end = touch("end");
    expect(handlers.onTouchEnd(end)).toBe(true);
    expect(end.preventDefault).toHaveBeenCalled();
    expect(applied).toHaveLength(1);
  });

  test("selects the copy that was touched when comparisons repeat the verse", () => {
    const { touch: handlers } = mount();
    handlers.onTouchStart(touch("start", 100, 200, secondCopy), () => {});
    expect(handlers.onTouchEnd(touch("end", 100, 200, secondCopy))).toBe(true);
    expect(points.slice(0, 2)).toEqual([
      ["start", secondCopy.nodes[0], 1],
      ["end", secondCopy.nodes[1], 21],
    ]);
  });

  test("a scroll or swipe is not a tap", () => {
    const { touch: handlers } = mount();
    handlers.onTouchStart(touch("start"), () => {});
    handlers.onTouchMove(touch("start", 100, 240));
    expect(handlers.onTouchEnd(touch("end", 100, 240))).toBe(false);
    expect(applied).toHaveLength(0);
  });

  test("a drag long enough to move the chapter is not a tap", () => {
    const { touch: handlers } = mount();
    handlers.onTouchStart(touch("start"), () => {});
    handlers.onTouchMove(touch("start", 108, 200));
    expect(handlers.onTouchEnd(touch("end", 100, 200))).toBe(false);
    expect(applied).toHaveLength(0);
  });

  test("a tap that closes an open panel does not also select", () => {
    dialogs = [{ matches: () => false, getClientRects: () => [{}] }];
    const { touch: handlers } = mount();
    handlers.onTouchStart(touch("start"), () => {});
    expect(handlers.onTouchEnd(touch("end"))).toBe(false);
  });

  test("simple mode leaves taps alone", () => {
    const { touch: handlers } = mount({ tapSelectsVerse: false });
    handlers.onTouchStart(touch("start"), () => {});
    expect(handlers.onTouchEnd(touch("end"))).toBe(false);
  });
});
