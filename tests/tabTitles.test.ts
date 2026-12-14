import { describe, expect, test, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AppProviders from "@/components/AppProviders";
import AppMain from "@/components/AppMain";
import BrowseSelector from "@/components/BrowseSelector";
import LessonOverview from "@/features/comeFollowMe/LessonOverview";
import { generateMetadata as chapter } from "@/app/browse/[volume]/[book]/[chapter]/page";
import { generateMetadata as guide } from "@/app/come-follow-me/[weekStart]/page";
import DailyStudyPage, { metadata as daily } from "@/app/come-follow-me/[weekStart]/study/page";
import { metadata as journal } from "@/app/notes/page";
import { metadata as library } from "@/app/notes/library/page";
import { metadata as search } from "@/app/search/page";

vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({ default: () => null }));
const route = vi.hoisted(() => ({ pathname: "/browse" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

function renderedTitle(page: ReactNode) {
  const html = renderToStaticMarkup(createElement(AppProviders, null, page));
  return html.match(/<title>(.*?)<\/title>/)?.[1];
}

describe("browser tab titles", () => {
  test.each([
    ["/browse/bookofmormon/alma", "Browse"],
    ["/come-follow-me", "Come, Follow Me"],
    ["/come-follow-me/2026-12-07/study", "Daily study"],
  ])("the initial page has a title while preferences load on %s", (pathname, label) => {
    route.pathname = pathname;
    expect(renderedTitle(createElement(AppMain))).toBe(`${label} · Verse Together`);
  });

  test.each([
    ["/browse", "Browse"],
    ["/browse/new-testament", "New Testament"],
    ["/browse/newtestament/1corinthians", "1 Corinthians"],
  ])("the selector follows %s", (pathname, label) => {
    route.pathname = pathname;
    expect(renderedTitle(createElement(BrowseSelector))).toBe(`${label} · Verse Together`);
  });

  test.each([
    ["bookofmormon", "1nephi", "3", "1 Nephi 3"],
    ["dnc", "doctrineandcovenants", "76", "D&C 76"],
    ["newtestament", "john", "3", "John 3"],
    ["newtestament", "john", "invalid", "Browse"],
  ])("the reader leads with %s/%s/%s", async (volume, book, number, expected) => {
    const params = Promise.resolve({ volume, book, chapter: number });
    expect((await chapter({ params, searchParams: Promise.resolve({}) })).title).toBe(`${expected} · Verse Together`);
  });

  test("a guide and its daily study are distinct even when the tab is narrow", async () => {
    const params = Promise.resolve({ weekStart: "2026-12-07" });
    const lesson = await guide({ params });
    const study = await DailyStudyPage({ params });
    expect(lesson.title).toMatch(/^Come, Follow Me · Haggai/);
    expect(renderedTitle(study)).toBe("Daily study · Haggai 1:5–7 · Verse Together");
    expect(lesson.robots).toEqual({ index: false, follow: false });
    expect(daily.robots).toEqual({ index: false });
  });

  test("the overview supplies its own title when there is no daily plan", () => {
    const overview = createElement(LessonOverview, { serverToday: "2027-01-04", plans: [], studyWeeks: [] });
    expect(renderedTitle(overview)).toBe("Come, Follow Me · Verse Together");
  });

  test("the journal, library and search have distinct, content-free labels", () => {
    expect([journal.title, library.title, search.title]).toEqual([
      "Journal · Verse Together", "Library · Journal · Verse Together", "Search · Verse Together",
    ]);
  });
});
