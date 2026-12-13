import { render, screen } from "@testing-library/react-native";
import { View } from "react-native";
import ChapterSwipe from "../src/features/reader/ChapterSwipe";
import { ThemeProvider } from "../src/theme/theme";
import { darkColors, lightColors } from "../src/theme/tokens";
import { chapterNeighbours, chapterSwipeDirection } from "../src/features/reader/chapterNavigation";

describe("chapter swipe", () => {
  it("accepts a deliberate drag or a short fling in the same direction", () => {
    expect(chapterSwipeDirection(-72, 32, 0, true, true)).toBe("next");
    expect(chapterSwipeDirection(72, -10, 0, true, true)).toBe("previous");
    expect(chapterSwipeDirection(-28, 5, -700, true, true)).toBe("next");
    expect(chapterSwipeDirection(32, 0, 780, true, true)).toBe("previous");
  });

  it("rejects small movements, reversals, and predominantly vertical gestures", () => {
    expect(chapterSwipeDirection(27, 0, 1500, true, true)).toBeNull();
    expect(chapterSwipeDirection(71, 0, 699, true, true)).toBeNull();
    expect(chapterSwipeDirection(96, 0, -900, true, true)).toBeNull();
    expect(chapterSwipeDirection(-80, 150, -1200, true, true)).toBeNull();
    expect(chapterSwipeDirection(85, -70, 800, true, true)).toBeNull();
  });

  it("cannot swipe past either end", () => {
    expect(chapterSwipeDirection(180, 0, 800, false, true)).toBeNull();
    expect(chapterSwipeDirection(-180, 0, -800, true, false)).toBeNull();
  });
});

describe("chapter destinations", () => {
  it("uses the destination book at boundaries, including single-chapter books", () => {
    expect(chapterNeighbours("oldtestament", "genesis", 1, true).previous).toBeNull();
    expect(chapterNeighbours("oldtestament", "genesis", 50, true).next).toMatchObject({ book: "exodus", chapter: "1", label: "Exodus 1" });
    expect(chapterNeighbours("bookofmormon", "enos", 1, true)).toMatchObject({
      previous: { book: "jacob", chapter: "7", label: "Jacob 7" },
      next: { book: "jarom", chapter: "1", label: "Jarom 1" },
    });
  });

  it("follows scripture order across volumes and respects the visible library", () => {
    expect(chapterNeighbours("oldtestament", "malachi", 4, false).next).toMatchObject({ volume: "newtestament", label: "Matthew 1" });
    expect(chapterNeighbours("newtestament", "revelation", 22, false).next).toBeNull();
    expect(chapterNeighbours("newtestament", "revelation", 22, true).next).toMatchObject({ volume: "bookofmormon", label: "1 Nephi 1" });
    expect(chapterNeighbours("pearl", "moses", 1, true).previous).toMatchObject({ volume: "dnc", chapter: "138", label: "D&C 138" });
    expect(chapterNeighbours("pearl", "articlesoffaith", 1, true).next).toBeNull();
  });
});

it.each(["light", "dark"] as const)("uses the %s theme for destinations and boundaries without announcing hidden cues", async (scheme) => {
  const colors = scheme === "dark" ? darkColors : lightColors;
  await render(
    <ThemeProvider scheme={scheme}>
      <ChapterSwipe enabled neighbours={chapterNeighbours("oldtestament", "genesis", 1, true)} onNavigate={jest.fn()}>
        <View />
      </ChapterSwipe>
    </ThemeProvider>
  );
  expect(screen.queryByText("Genesis 2 →")).toBeNull();
  expect(screen.getByText("Genesis 2 →", { includeHiddenElements: true })).toHaveStyle({ color: colors.surfaceButtonActiveText });
  expect(screen.getByText("No previous chapter", { includeHiddenElements: true })).toHaveStyle({ color: colors.foregroundMuted });
});
