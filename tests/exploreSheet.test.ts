import { describe, expect, test } from "vitest";
import { scrollToReveal, settleSheet } from "../src/lib/exploreSheet";
import { firstExploreOpen } from "../src/lib/exploreSources";

describe("Explore sheet dragging", () => {
  test("a short drag returns the sheet to its size", () => {
    expect(settleSheet("half", 30, 800)).toBe("half");
    expect(settleSheet("half", -30, 800)).toBe("half");
    expect(settleSheet("full", 30, 800)).toBe("full");
  });

  test("dragging up expands it, and dragging down shrinks then closes it", () => {
    expect(settleSheet("half", -80, 800)).toBe("full");
    expect(settleSheet("full", 120, 800)).toBe("half");
    expect(settleSheet("half", 80, 800)).toBe("closed");
    expect(settleSheet("full", 500, 800)).toBe("closed");
  });
});

describe("keeping the explored word above the sheet", () => {
  const visible = { top: 80, bottom: 340 };

  test("leaves a visible word where it is", () => {
    expect(scrollToReveal({ top: 150, bottom: 180 }, visible)).toBe(0);
  });

  test("centers a word covered by the sheet or the header", () => {
    expect(scrollToReveal({ top: 600, bottom: 620 }, visible)).toBe(400);
    expect(scrollToReveal({ top: 40, bottom: 60 }, visible)).toBe(-160);
  });

  test("fits a word into a gap too short for the usual margin", () => {
    expect(scrollToReveal({ top: 100, bottom: 116 }, { top: 124, bottom: 152 })).toBe(-30);
  });

  test("does not scroll when no room is left above the sheet", () => {
    expect(scrollToReveal({ top: 200, bottom: 230 }, { top: 80, bottom: 100 })).toBe(0);
  });
});

describe("what the sheet opens when there is no English meaning", () => {
  const base = { english: "empty", helps: "found", languages: "found", firstHelp: "bd" } as const;

  test("opens the first source with something to show", () => {
    expect(firstExploreOpen(base)).toEqual({ section: "helps", row: "bd" });
    expect(firstExploreOpen({ ...base, helps: "empty", firstHelp: null })).toEqual({ section: "languages", row: null });
    expect(firstExploreOpen({ ...base, helps: "error", firstHelp: null })).toEqual({ section: "languages", row: null });
  });

  test("opens nothing while a meaning is shown or a better source may still load", () => {
    const collapsed = { section: null, row: null };
    for (const english of ["loading", "found", "error"] as const) expect(firstExploreOpen({ ...base, english })).toEqual(collapsed);
    expect(firstExploreOpen({ ...base, helps: "loading", firstHelp: null })).toEqual(collapsed);
  });
});
