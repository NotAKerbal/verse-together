import { describe, expect, test } from "vitest";
import { FIRST_LESSON_WEEK, LAST_LESSON_WEEK, guideNoteLink } from "../shared/guideNoteLink";
import { passageTarget } from "../shared/passagePreview";
import { COME_FOLLOW_ME_WEEKS } from "../src/lib/comeFollowMe";

describe("guide note links", () => {
  test("a scheduled lesson week or an existing chapter guide links its page", () => {
    expect(guideNoteLink("2026-10-19")).toEqual({ kind: "guide", href: "/come-follow-me/2026-10-19", label: "Come, Follow Me" });
    expect(guideNoteLink("ai-guide-bookofmormon-alma-32")).toMatchObject({ kind: "page", href: "/chapter-guides/bookofmormon/alma/32" });
    expect(guideNoteLink("ai-guide-doctrineandcovenants-sections-76")).toMatchObject({ href: "/chapter-guides/dnc/doctrineandcovenants/76" });
  });

  test("every lesson week, and only those, gets a lesson link", () => {
    const weeks = COME_FOLLOW_ME_WEEKS.map((week) => week.start);
    expect(weeks[0]).toBe(FIRST_LESSON_WEEK);
    expect(weeks.at(-1)).toBe(LAST_LESSON_WEEK);
    for (const week of weeks) expect(guideNoteLink(week)?.href).toBe(`/come-follow-me/${week}`);
    expect(guideNoteLink("2026-10-20")).toBeNull();
    expect(guideNoteLink("2027-01-04")).toBeNull();
  });

  test("chapter guide links use the same rule as the chapter guide page", () => {
    const link = guideNoteLink("ai-guide-doctrineandcovenants-sections-76")!;
    const [, , volume, book, chapter] = link.href.split("/");
    expect(passageTarget(volume, book, Number(chapter))).not.toBeNull();
  });

  test("keys that would lead to a missing page get no link", () => {
    for (const key of ["lesson", "2026-02-30", "2026-01-12-old", "ai-guide-newtestament-john-0", "ai-guide-newtestament-john-22", "ai-guide-oldtestament-john-3", "ai-guide-newtestament-nosuchbook-1"]) {
      expect(guideNoteLink(key)).toBeNull();
    }
  });
});
