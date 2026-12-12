import { describe, expect, test, vi } from "vitest";
import studies from "../content/cfm/daily-study.json";
import { namedVersePassages } from "../shared/cfmScriptures.mjs";
import { getComeFollowMeWeekByStart } from "../src/lib/comeFollowMe";
import { scriptureCatalog } from "../src/lib/scriptureCatalog";
import type { InsightDraftSummary, NoteSource } from "../src/lib/appData";
import {
  dayKey, guidePosition, notesForStudy, studyNoteSource,
  studyLocation, studyReference, type DailyStudyPlan,
} from "../src/features/comeFollowMe/dailyStudy";
import { isDailyReflection, journalSourceLink, studyHash, studyHref } from "../src/features/comeFollowMe/studyLinks";
import { followEntrySource, freshEntryDraft, latestEntryForPage } from "../src/features/notes/entryDraft";
import { readingSource } from "../src/features/notes/readingSource";
import { noteSourceProblem } from "../convex/noteJournal";
import { lessonNoteSource, weekReading } from "../src/features/comeFollowMe/lessons";
import { ReflectionDrafts } from "../src/features/comeFollowMe/reflectionDrafts";

function passage(ref: string) {
  return { ...studyReference(ref, scriptureCatalog), verses: [] };
}

function weekPlan(start: keyof typeof studies): DailyStudyPlan {
  const data = studies[start];
  return {
    ...data, start,
    days: data.days.map((day, index) => ({
      ...day, date: dayKey(start, index), read: passage(day.read), compare: passage(day.compare),
    })),
  };
}

const plan = weekPlan("2026-12-07");
const readings = weekReading(getComeFollowMeWeekByStart(plan.start)!);
const saturday = plan.days[5];

describe("daily study content", () => {
  test("every weekly plan covers its assigned week with seven short paired selections", () => {
    const used = new Set<string>();
    for (const [start, data] of Object.entries(studies)) {
      const week = getComeFollowMeWeekByStart(start);
      expect(week?.end).toBe(dayKey(start, 6));
      expect(data.days).toHaveLength(7);
      for (const [index, day] of data.days.entries()) {
        const read = passage(day.read);
        const compare = passage(day.compare);
        const date = dayKey(start, index);
        const source = studyNoteSource({ ...day, read, compare, date });
        expect(journalSourceLink(source).href).toBe(studyHref(start, date));
        expect(source.href).toMatch(/^\/browse\//);
        expect(source.verseStart).toBe(read.first);
        expect(source.verseEnd).toBe(read.last);
        expect(read.last - read.first).toBeLessThan(5);
        expect(compare.last - compare.first).toBeLessThan(5);
        if (week!.refs.length) {
          expect(week!.refs.some((ref) => ref.book === read.book && read.chapter >= ref.from && read.chapter <= ref.to), day.read).toBe(true);
        }
        expect(day.title.trim()).not.toBe("");
        expect(day.question.endsWith("?"), day.question).toBe(true);
        expect(used.has(day.read), day.read).toBe(false);
        used.add(day.read);
      }
      for (const activity of [data.family, data.discussion]) {
        const passages = namedVersePassages(activity);
        expect(passages.length).toBeGreaterThan(0);
        expect(passages).toHaveLength(activity.match(/\d+:\d+/g)?.length ?? 0);
        for (const ref of passages) {
          const full = passage(`${ref.book} ${ref.chapter}:${ref.first}-${ref.last}`);
          expect(full.volume).toBe(ref.volume);
        }
      }
    }
  });

  test("verse parsing checks the bundled canon and real chapter lengths", () => {
    expect(passage("doctrineandcovenants 110:13-15").label).toBe("D&C 110:13–15");
    expect(passage("1nephi 11:20").label).toBe("1 Nephi 11:20");
    for (const ref of ["unknown 1:2", "malachi 5:1", "luke 0:1", "zechariah 9:0", "isaiah 1:5-2", "john 3:36-37", "luke 2:1xyz"]) {
      expect(() => passage(ref)).toThrow("Invalid daily study reference");
    }
  });
});

describe("daily study navigation", () => {
  test("today, a saved reflection and a different week resolve to the intended day", () => {
    expect(studyLocation(plan, saturday.date, "").day).toBe(saturday);
    expect(studyLocation(plan, null, "").day).toBe(plan.days[0]);
    expect(studyLocation(plan, "2027-01-10", "#day-2027-01-10-notebook")).toEqual({ day: plan.days[0], section: "daily" });
    const source = studyNoteSource(saturday);
    expect(source).toEqual({
      kind: "scripture", label: "Zechariah 9:9–10 · Thy King cometh lowly",
      href: "/browse/oldtestament/zechariah/9?cfmDay=2026-12-12#v-9",
      volume: "oldtestament", book: "zechariah", chapter: 9, verseStart: 9, verseEnd: 10,
    });
    expect(saturday.compare.label).toBe("Matthew 21:5–9");
    const web = journalSourceLink(source);
    expect(web.href).toBe("/come-follow-me/2026-12-07/study#day-2026-12-12");
    expect(studyLocation(plan, "2026-12-13", new URL(web.href, "https://example.org").hash).day).toBe(saturday);
    const regular = { ...source, href: "/browse/oldtestament/zechariah/9#v-9" };
    expect(journalSourceLink(regular)).toEqual({ href: regular.href });
    for (const section of ["daily", "notebook", "together"] as const) {
      expect(studyLocation(plan, null, studyHash(saturday.date, section))).toEqual({ day: saturday, section });
    }
  });

  test("a study link dismisses the Journal sheet on same-week and cross-week navigation", () => {
    const location = { pathname: studyHref(plan.start), hash: "" };
    const close = vi.fn();
    const preventDefault = vi.fn();
    vi.stubGlobal("window", { location });
    try {
      const link = journalSourceLink(studyNoteSource(saturday, "together"), close);
      link.onNavigate?.({ preventDefault });
      expect(location.hash).toBe("day-2026-12-12-together");
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
      location.pathname = "/come-follow-me";
      link.onNavigate?.({ preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("one week can cross into a new year without shifting a day", () => {
    const next = weekPlan("2026-12-28");
    expect(studyLocation(next, "2027-01-01", "").day.read.label).toBe("Luke 1:41–45");
    expect(next.days[6].date).toBe("2027-01-03");
    expect(journalSourceLink(studyNoteSource(next.days[6])).href).toBe("/come-follow-me/2026-12-28/study#day-2027-01-03");
  });

  test("every tab has a native verse and returns to its own web day without mixing Journal entries", () => {
    for (const start of Object.keys(studies) as (keyof typeof studies)[]) {
      const week = weekPlan(start);
      for (const day of week.days) {
        const daily = studyNoteSource(day);
        const untouched = freshEntryDraft({ source: daily });
        const saved = { ...note("daily", daily), journal_date: day.date };
        for (const section of ["notebook", "together"] as const) {
          const source = studyNoteSource(day, section);
          expect(noteSourceProblem(source)).toBeNull();
          expect(source.href).toBe(daily.href.replace("#v-", `&cfmSection=${section}#v-`));
          expect(source).toMatchObject({
            kind: "scripture", volume: day.read.volume, book: day.read.book,
            chapter: day.read.chapter, verseStart: day.read.first, verseEnd: day.read.last,
          });
          const href = journalSourceLink(source).href;
          expect(href).toBe(studyHref(start) + studyHash(day.date, section));
          expect(studyLocation(week, null, new URL(href, "https://example.org").hash)).toEqual({ day, section });
          expect(followEntrySource(untouched, source, studyHref(start)).source).toBe(source);
          expect(latestEntryForPage([saved], source, day.date)).toBeNull();
          expect(latestEntryForPage([saved], daily, day.date)).toBe(saved);
        }
      }
    }
  });

  test("editing the logged verses or chapter retains the web day and tab and updates the native verse", () => {
    const next = weekPlan("2026-12-28");
    const day = next.days[6];
    for (const section of ["daily", "notebook", "together"] as const) {
      const original = studyNoteSource(day, section);
      const changed = readingSource(original, 21, 22);
      const whole = readingSource(changed);
      const single = readingSource(whole, 24);
      const href = original.href.split("#")[0];
      expect(readingSource(original, 20, 23)).toBe(original);
      expect(changed).toMatchObject({ href: href + "#v-21", verseStart: 21, verseEnd: 22 });
      expect(changed.label).toBe(original.label.replace("20–23", "21-22"));
      expect(whole.href).toBe(href);
      expect(whole.verseStart).toBeUndefined();
      expect(whole.verseEnd).toBeUndefined();
      expect(single).toMatchObject({ href: href + "#v-24", verseStart: 24, verseEnd: 24 });
      expect(single.label).toBe(original.label.replace("20–23", "24"));
      for (const source of [original, changed, whole, single]) {
        expect(noteSourceProblem(source)).toBeNull();
        expect(isDailyReflection(source, day.date)).toBe(section === "daily");
        expect(journalSourceLink(source).href).toBe(studyHref(next.start) + studyHash(day.date, section));
      }
    }
    const holiday = weekPlan("2026-12-21");
    const later = readingSource(studyNoteSource(holiday.days[6]), 45, 46);
    expect(notesForStudy([note("late", later)], holiday, [])).toHaveLength(1);
    const scheduled = readingSource(lessonNoteSource("2027-01-04", "Matthew 2; Luke 2"), 2, 4);
    expect(scheduled.href).toBe("/browse/newtestament/matthew/2?cfmWeek=2027-01-04#v-2");
    expect(journalSourceLink(scheduled).href).toBe("/come-follow-me/2027-01-04");
  });

  test("ordinary scripture links still retain reader options when adjusting a reading", () => {
    const regular: NoteSource = {
      kind: "scripture", label: "John 1:5–8", volume: "newtestament", book: "john", chapter: 1,
      href: "/browse/newtestament/john/1?compare=kjv#v-5", verseStart: 5, verseEnd: 8,
    };
    const adjusted = readingSource(regular, 9, 10);
    expect(adjusted).toMatchObject({ label: "John 1:9-10", href: "/browse/newtestament/john/1?compare=kjv#v-9" });
    expect(journalSourceLink(adjusted)).toEqual({ href: adjusted.href });
    expect(readingSource(adjusted)).toMatchObject({ label: "John 1", href: "/browse/newtestament/john/1?compare=kjv" });
  });

  test("continue links accept only an assigned verse in an actual chapter", () => {
    const position = (anchor: string | null) => guidePosition(anchor, readings, scriptureCatalog);
    expect(position("scripture-zechariah-9-v9")?.label).toBe("Zechariah 9:9");
    expect(position("scripture-haggai-1-v6")?.label).toBe("Haggai 1:6");
    for (const anchor of [null, "scripture-zechariah-6-v1", "scripture-matthew-21-v5", "scripture-zechariah-9-v99", "scripture-haggai-1", "/browse"]) {
      expect(position(anchor)).toBeNull();
    }
  });
});

function note(id: string, source: NoteSource): InsightDraftSummary {
  return {
    id, title: id, source, status: "draft", visibility: "private", tags: [], created_at: id, updated_at: id,
    last_active_at: id, markdown_body: "A thought",
  };
}

test("My week brings together lesson notes and scripture notes without unrelated or reading-only entries", () => {
  const day = studyNoteSource(saturday);
  const lesson: NoteSource = { kind: "guide", label: "Haggai", href: "/come-follow-me/2026-12-07#haggai" };
  const scripture: NoteSource = {
    kind: "scripture", href: "/browse/newtestament/matthew/21", label: "Matthew 21",
    volume: "newtestament", book: "matthew", chapter: 21,
  };
  const items: InsightDraftSummary[] = [
    note("a", lesson), note("b", day), note("c", { ...scripture, verseStart: 3, verseEnd: 5 }),
    note("d", { ...scripture, volume: "oldtestament", book: "haggai", chapter: 2, verseStart: 20 }),
    note("e", { ...scripture, verseStart: 10 }), note("f", { ...lesson, href: studyHref("2026-12-14") }),
    { ...note("g", day), markdown_body: "" }, { ...note("h", lesson), status: "archived" },
    { ...note("i", lesson), has_reflection: false }, note("j", { ...lesson, href: lesson.href.replace("07#", "070#") }),
  ];
  expect(notesForStudy(items, plan, readings).map((item) => item.id)).toEqual(["d", "c", "b", "a"]);
});

describe("reflection drafts", () => {
  const { date } = saturday;
  const source = studyNoteSource(saturday);

  test("drafts stay with one day and one account, and a double submit creates only one entry", async () => {
    const drafts = new ReflectionDrafts(null);
    drafts.edit(date, "  A quiet arrival. ");
    expect(new ReflectionDrafts("reader").get(date)).toBeUndefined();
    expect(drafts.get(plan.days[0].date)).toBeUndefined();
    expect(drafts.hasUnsaved()).toBe(true);
    let saves = 0;
    const save = () => drafts.save(date, source, async (input) => {
      saves++;
      expect(input).toMatchObject({ markdownBody: "A quiet arrival.", source, logReading: false });
      return { id: "entry" };
    });
    await Promise.all([save(), save()]);
    expect(saves).toBe(1);
    expect(drafts.get(date)).toMatchObject({ status: "saved", id: "entry" });
    expect(drafts.hasUnsaved()).toBe(false);
  });

  test("failed saves keep the text, reuse the original request on retry, and change it after editing", async () => {
    const drafts = new ReflectionDrafts("reader");
    drafts.edit(date, "first");
    const requests: string[] = [];
    const fail = () => drafts.save(date, source, async (input) => {
      requests.push(input.requestId);
      throw new Error("Disconnected");
    });
    await fail();
    expect(drafts.get(date)).toMatchObject({ text: "first", status: "failed" });
    await fail();
    expect(requests[1]).toBe(requests[0]);
    drafts.edit(date, "revised");
    await fail();
    expect(requests[2]).not.toBe(requests[1]);
    expect(drafts.hasUnsaved()).toBe(true);
  });
});
