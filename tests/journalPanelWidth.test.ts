import { describe, expect, test } from "vitest";
import { panelWidthBounds, parseStoredPanelWidth } from "../src/features/notes/journalPanelWidth";

describe("the Journal panel's width", () => {
  test("takes its limits from the panel's computed min and max width", () => {
    expect(panelWidthBounds("320px", "960px")).toEqual({ min: 320, max: 960 });
    expect(panelWidthBounds("400px", "799.6px")).toEqual({ min: 400, max: 800 });
  });

  test("never offers a maximum below the minimum", () => {
    expect(panelWidthBounds("320px", "200px")).toEqual({ min: 320, max: 320 });
  });

  test("offers no limits it can't read", () => {
    expect(panelWidthBounds("none", "960px")).toBeNull();
    expect(panelWidthBounds("320px", "none")).toBeNull();
  });

  test("restores only a sensible saved width, leaving the CSS to keep it in range", () => {
    expect(parseStoredPanelWidth("612")).toBe(612);
    expect(parseStoredPanelWidth("612.6")).toBe(613);
    expect(parseStoredPanelWidth("1100")).toBe(1100);
    expect(parseStoredPanelWidth(null)).toBeNull();
    expect(parseStoredPanelWidth("")).toBeNull();
    expect(parseStoredPanelWidth("wide")).toBeNull();
    expect(parseStoredPanelWidth("0")).toBeNull();
    expect(parseStoredPanelWidth("-40")).toBeNull();
    expect(parseStoredPanelWidth("50000")).toBeNull();
  });
});
