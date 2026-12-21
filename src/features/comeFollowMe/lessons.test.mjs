import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { FALLBACK_COVER, getLessonCover, lessonCoverWeeks, shortCoverCredit } from "./lessonCovers.ts";
import { formatLessonDates, getLessonForWeek, getLessonOverview, weekReading } from "./lessons.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const guides = JSON.parse(fs.readFileSync(path.join(root, "content/cfm/guides.json"), "utf8"));
const starts = (lessons) => lessons.map((lesson) => lesson.start);

test("this week is the guide whose own dates include today, with earlier guides newest first", () => {
  for (const today of ["2026-10-19", "2026-10-23", "2026-10-25"]) {
    const overview = getLessonOverview(today, guides);
    assert.equal(overview.schedule, "during");
    assert.equal(overview.current.start, "2026-10-19", today);
    assert.equal(overview.current.guide.slug, "2026-10-19-jeremiah-1-3-7-16-18-20");
    assert.equal(overview.current.href, "/come-follow-me/2026-10-19");
    assert.deepEqual(starts(overview.previous), ["2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
});

test("a guide published for this week is featured with its own title and painting", () => {
  for (const today of ["2026-10-26", "2026-10-28", "2026-11-01"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-10-26", today);
    assert.equal(current.guide.slug, "2026-10-26-jeremiah-31-33-36-39-lamentations-1-3");
    assert.equal(current.title, "I Will Turn Their Mourning into Joy");
    assert.equal(current.dateLabel, "October 26–November 1, 2026");
    assert.equal(current.href, "/come-follow-me/2026-10-26");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "painting");
    assert.equal(current.cover.credit.sourceUrl, "https://commons.wikimedia.org/wiki/File:Rembrandt_-_Jeremiah_lamenting.jpg");
    assert.deepEqual(starts(overview.previous), ["2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  // The guide does not change the week's mixed-book reading.
  assert.deepEqual(
    weekReading(getLessonOverview("2026-10-28", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["jeremiah 31-33", "jeremiah 36-39", "lamentations 1-1", "lamentations 3-3"]
  );
});

test("the November 2 guide is featured for its own week, with the October 26 guide before it", () => {
  for (const today of ["2026-11-02", "2026-11-05", "2026-11-08"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-11-02", today);
    assert.equal(current.guide.slug, "2026-11-02-ezekiel-1-3-33-34-36-37-47");
    assert.equal(current.title, "A New Spirit Will I Put within You");
    assert.equal(current.dateLabel, "November 2–8, 2026");
    assert.equal(current.href, "/come-follow-me/2026-11-02");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "painting");
    assert.equal(current.cover.src, "/cfm/art/tissot-good-shepherd.webp");
    assert.equal(current.cover.credit.sourceUrl, "https://commons.wikimedia.org/wiki/File:Brooklyn_Museum_-_The_Good_Shepherd_(Le_bon_pasteur)_-_James_Tissot_-_overall.jpg");
    assert.deepEqual(current.cover, getLessonCover("2026-11-02"));
    assert.deepEqual(starts(overview.previous), ["2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-11-04", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["ezekiel 1-3", "ezekiel 33-34", "ezekiel 36-37", "ezekiel 47-47"]
  );
});

test("the November 9 guide is featured for its own week, with the November 2 guide before it", () => {
  for (const today of ["2026-11-09", "2026-11-11", "2026-11-15"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-11-09", today);
    assert.equal(current.guide.slug, "2026-11-09-daniel-1-7");
    assert.equal(current.title, "There Is No Other God That Can Deliver");
    assert.equal(current.dateLabel, "November 9–15, 2026");
    assert.equal(current.href, "/come-follow-me/2026-11-09");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "painting");
    assert.equal(current.cover.src, "/cfm/covers/riviere-daniels-answer.webp");
    assert.equal(current.cover.credit.sourceUrl, "https://commons.wikimedia.org/wiki/File:Daniel%27s_Answer_to_the_King,_by_Briton_Riviere,_GMIII_MCAG_1937_123-001.jpg");
    assert.deepEqual(current.cover, getLessonCover("2026-11-09"));
    assert.deepEqual(starts(overview.previous), ["2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-11-11", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["daniel 1-7"]
  );
});

test("the November 16 guide is featured for its own week, with its olive-grove landscape cover", () => {
  for (const today of ["2026-11-16", "2026-11-18", "2026-11-22"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-11-16", today);
    assert.equal(current.guide.slug, "2026-11-16-hosea-1-6-10-14-joel");
    assert.equal(current.title, "I Will Love Them Freely");
    assert.equal(current.dateLabel, "November 16–22, 2026");
    assert.equal(current.href, "/come-follow-me/2026-11-16");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "generated");
    assert.equal(current.cover.src, FALLBACK_COVER.src);
    assert.equal(current.cover.focus, "15% 45%");
    assert.notEqual(current.cover.alt, FALLBACK_COVER.alt);
    assert.deepEqual(current.cover, getLessonCover("2026-11-16"));
    assert.deepEqual(starts(overview.previous), ["2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-11-18", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["hosea 1-6", "hosea 10-14", "joel 1-3"]
  );
});

test("the November 23 guide is featured for its own week, with Lucas Gassel's Jonah print credited in full", () => {
  for (const today of ["2026-11-23", "2026-11-26", "2026-11-29"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-11-23", today);
    assert.equal(current.guide.slug, "2026-11-23-amos-obadiah-jonah");
    assert.equal(current.title, "Seek the Lord, and Ye Shall Live");
    assert.equal(current.dateLabel, "November 23–29, 2026");
    assert.equal(current.href, "/come-follow-me/2026-11-23");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "painting");
    assert.equal(current.cover.src, "/cfm/covers/gassel-jonah-plate.webp");
    assert.equal(current.cover.credit.sourceUrl, "https://commons.wikimedia.org/wiki/File:Landscape_with_a_Ship_and_Jonah_and_the_Whale_MET_DP875195.jpg");
    assert.deepEqual(current.cover, getLessonCover("2026-11-23"));
    assert.deepEqual(starts(overview.previous), ["2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-11-25", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["amos 1-9", "obadiah 1-1", "jonah 1-4"]
  );
});

test("the November 30 guide is featured for its own week, with the Met's Assyrian siege relief credited in full", () => {
  for (const today of ["2026-11-30", "2026-12-03", "2026-12-06"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-11-30", today);
    assert.equal(current.guide.slug, "2026-11-30-micah-nahum-habakkuk-zephaniah");
    assert.equal(current.title, "He Delighteth in Mercy");
    assert.equal(current.dateLabel, "November 30–December 6, 2026");
    assert.equal(current.href, "/come-follow-me/2026-11-30");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "painting");
    assert.equal(current.cover.src, "/cfm/covers/assyrian-siege-relief-1600.webp");
    assert.equal(current.cover.credit.sourceUrl, "https://commons.wikimedia.org/wiki/File:Relief_fragment-_siege_of_a_city_by_Assyrian_troops_MET_DP-13006-002.jpg");
    assert.deepEqual(current.cover, getLessonCover("2026-11-30"));
    assert.deepEqual(starts(overview.previous), ["2026-11-23", "2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-12-07", "2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-12-02", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["micah 1-7", "nahum 1-3", "habakkuk 1-3", "zephaniah 1-3"]
  );
});

test("the December 7 guide is featured for its own week, with its Jerusalem-at-dawn landscape cover", () => {
  for (const today of ["2026-12-07", "2026-12-10", "2026-12-13"]) {
    const overview = getLessonOverview(today, guides);
    const { current } = overview;
    assert.equal(overview.schedule, "during");
    assert.equal(current.start, "2026-12-07", today);
    assert.equal(current.guide.slug, "2026-12-07-haggai-zechariah");
    assert.equal(current.title, "Holiness unto the Lord");
    assert.equal(current.dateLabel, "December 7–13, 2026");
    assert.equal(current.href, "/come-follow-me/2026-12-07");
    assert.notEqual(current.cover, FALLBACK_COVER);
    assert.equal(current.cover.kind, "generated");
    assert.equal(current.cover.src, "/cfm/covers/zion-dawn.webp");
    assert.equal(current.cover.focus, "100% 45%");
    assert.notEqual(current.cover.alt, getLessonCover("2026-10-12").alt);
    assert.deepEqual(current.cover, getLessonCover("2026-12-07"));
    assert.deepEqual(starts(overview.previous), ["2026-11-30", "2026-11-23", "2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
    assert.deepEqual(starts(overview.upcoming), ["2026-12-14", "2026-12-21"]);
  }
  assert.deepEqual(
    weekReading(getLessonOverview("2026-12-09", guides).current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["haggai 1-2", "zechariah 1-4", "zechariah 7-14"]
  );
});

test("a scheduled week without a guide is featured as its reading, never as the latest guide", () => {
  const unpublished = guides.filter((guide) => guide.startDate !== "2026-12-14");
  const overview = getLessonOverview("2026-12-16", unpublished);
  const { current } = overview;
  assert.equal(current.start, "2026-12-14");
  assert.equal(current.guide, null);
  assert.equal(current.title, "Malachi");
  assert.equal(current.dateLabel, "December 14–20, 2026");
  assert.equal(current.href, "/come-follow-me/2026-12-14");
  assert.equal(current.cover.src, "/art/browse-oldtestament.webp");
  assert.equal(getLessonCover("2026-12-28").src, "/art/browse-newtestament.webp");
  assert.equal(getLessonCover("2027-01-04"), FALLBACK_COVER);
  assert.deepEqual(
    weekReading(current.week).map((range) => `${range.book} ${range.from}-${range.to}`),
    ["malachi 1-4"]
  );
  assert.deepEqual(starts(overview.previous), ["2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);
  assert.deepEqual(starts(overview.upcoming), ["2026-12-21"]);
});

test("special weeks fall back to their suggested reading", () => {
  const withoutChristmas = guides.filter((guide) => guide.startDate !== "2026-12-21");
  const { current } = getLessonOverview("2026-12-25", withoutChristmas);
  assert.equal(current.title, "Christmas");
  assert.deepEqual(weekReading(current.week), [{ volume: "oldtestament", book: "isaiah", from: 9, to: 9 }]);
});

test("outside the schedule nothing is called this week", () => {
  const after = getLessonOverview("2028-02-01", guides);
  assert.equal(after.schedule, "after");
  assert.equal(after.current, null);
  assert.deepEqual(starts(after.previous), ["2026-12-21", "2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16", "2026-11-09", "2026-11-02", "2026-10-26", "2026-10-19", "2026-10-12", "2026-10-05", "2026-09-28"]);

  const before = getLessonOverview("2025-11-03", guides);
  assert.equal(before.schedule, "before");
  assert.equal(before.current, null);
  assert.deepEqual(before.previous, []);
  assert.deepEqual(starts(before.upcoming), ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
});

test("a guide published ahead of its week is upcoming, not current", () => {
  const overview = getLessonOverview("2026-10-15", guides);
  assert.equal(overview.current.start, "2026-10-12");
  assert.deepEqual(starts(overview.upcoming), ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.deepEqual(starts(overview.previous), ["2026-10-05", "2026-09-28"]);
});

test("every published guide has its own cover and study page", () => {
  for (const guide of guides) {
    const lesson = getLessonForWeek(guide.startDate, guides);
    assert.equal(lesson.href, `/come-follow-me/${guide.startDate}`, guide.slug);
    assert.notEqual(lesson.cover, FALLBACK_COVER, `${guide.slug} needs a cover in lessonCovers.ts`);
  }
  assert.equal(getLessonForWeek("2027-01-04", guides).scripture, "Matthew 2; Luke 2");
  assert.equal(getLessonForWeek("2028-01-03", guides), null);
});

test("covers exist, have alt text, and credit every painting in full", () => {
  for (const cover of [FALLBACK_COVER, ...lessonCoverWeeks().map(getLessonCover)]) {
    assert.ok(fs.existsSync(path.join(root, "public", cover.src)), cover.src);
    assert.ok(cover.alt.length > 20, cover.src);
    assert.ok(cover.width > 0 && cover.height > 0, cover.src);
    if (cover.kind === "painting") {
      const { title, artist, date, license, sourceUrl } = cover.credit;
      assert.ok(title && artist && date && license, cover.src);
      assert.match(sourceUrl, /^https:\/\//);
      assert.equal(shortCoverCredit(cover), `${artist}, ${title}`);
    } else {
      assert.match(cover.src, /^\/(?:cfm\/covers\/|art\/browse-(?:old|new)testament\.webp$)/);
      assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior|Saviour|Lord|God|angel|man|woman|person|people|figure)\b/i);
      assert.equal(shortCoverCredit(cover), null);
    }
  }
});

test("lessons depicting the Savior use the historical paintings", () => {
  assert.equal(getLessonCover("2026-10-05").credit.artist, "Carl Bloch");
  assert.equal(getLessonCover("2026-09-28").credit.artist, "James Tissot");
  for (const week of lessonCoverWeeks()) {
    const cover = getLessonCover(week);
    if (/\b(Jesus|Christ|Savior)\b/.test(cover.alt)) assert.equal(cover.kind, "painting", week);
  }
});

test("lesson dates read like the guides' own labels", () => {
  assert.equal(formatLessonDates("2026-10-19", "2026-10-25"), "October 19–25, 2026");
  assert.equal(formatLessonDates("2026-09-28", "2026-10-04"), "September 28–October 4, 2026");
  assert.equal(formatLessonDates("2025-12-29", "2026-01-04"), "December 29, 2025–January 4, 2026");
  for (const guide of guides) assert.equal(formatLessonDates(guide.startDate, guide.endDate), guide.dateLabel);
});

test("the October 26 cover is Rembrandt's Jeremiah, a public-domain painting credited in full", () => {
  const cover = getLessonCover("2026-10-26");
  assert.equal(cover.kind, "painting");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], ["/cfm/covers/rembrandt-jeremiah.webp", 1180, 1500, "50% 38%"]);
  assert.deepEqual(cover.credit, {
    title: "Jeremiah Lamenting the Destruction of Jerusalem",
    artist: "Rembrandt van Rijn",
    date: "1630",
    collection: "Rijksmuseum",
    license: "Public domain",
    sourceLabel: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Rembrandt_-_Jeremiah_lamenting.jpg",
  });
  assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior)\b/);
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});

test("the December 7 cover reuses the generated Jerusalem-at-dawn landscape with its own alt text and focus", () => {
  const cover = getLessonCover("2026-12-07");
  const original = getLessonCover("2026-10-12");
  assert.equal(cover.kind, "generated");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], [original.src, original.width, original.height, "100% 45%"]);
  assert.equal(cover.alt, "The sun breaks through clouds over a walled hilltop city of pale stone with a large building on its heights, seen past an old olive tree, cypresses and low stone walls.");
  assert.notEqual(cover.alt, original.alt);
  assert.equal(shortCoverCredit(cover), null);
  assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior|Lord|God|temple)\b/i);
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.length, 487524);
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});

test("the November 30 cover is the Met's Neo-Assyrian siege relief, public domain and credited in full", () => {
  const cover = getLessonCover("2026-11-30");
  assert.equal(cover.kind, "painting");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], ["/cfm/covers/assyrian-siege-relief-1600.webp", 1600, 1283, "40% 30%"]);
  assert.deepEqual(cover.credit, {
    title: "Relief fragment: siege of a city by Assyrian troops",
    artist: "Unknown Neo-Assyrian sculptor",
    date: "ca. 704–681 BCE",
    collection: "The Metropolitan Museum of Art",
    license: "Public domain (CC0)",
    sourceLabel: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Relief_fragment-_siege_of_a_city_by_Assyrian_troops_MET_DP-13006-002.jpg",
  });
  assert.equal(shortCoverCredit(cover), "Unknown Neo-Assyrian sculptor, Relief fragment: siege of a city by Assyrian troops");
  assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior|Lord|God)\b/);
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.length, 274134);
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});

test("the November 23 cover is Lucas Gassel's Jonah print from the Met, public domain and credited in full", () => {
  const cover = getLessonCover("2026-11-23");
  assert.equal(cover.kind, "painting");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], ["/cfm/covers/gassel-jonah-plate.webp", 1600, 1207, "62% 95%"]);
  assert.deepEqual(cover.credit, {
    title: "Landscape with a Ship and Jonah and the Whale",
    artist: "Lucas Gassel",
    date: "ca. 1560–70",
    collection: "The Metropolitan Museum of Art",
    license: "Public domain (CC0)",
    sourceLabel: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Landscape_with_a_Ship_and_Jonah_and_the_Whale_MET_DP875195.jpg",
  });
  assert.equal(shortCoverCredit(cover), "Lucas Gassel, Landscape with a Ship and Jonah and the Whale");
  assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior)\b/);
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.length, 879726);
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});

test("the November 9 cover is Briton Rivière's Daniel's Answer to the King, a public-domain painting credited in full", () => {
  const cover = getLessonCover("2026-11-09");
  assert.equal(cover.kind, "painting");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], ["/cfm/covers/riviere-daniels-answer.webp", 1200, 772, "30% 30%"]);
  assert.deepEqual(cover.credit, {
    title: "Daniel’s Answer to the King",
    artist: "Briton Rivière",
    date: "1890",
    collection: "Manchester Art Gallery",
    license: "Public domain",
    sourceLabel: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Daniel%27s_Answer_to_the_King,_by_Briton_Riviere,_GMIII_MCAG_1937_123-001.jpg",
  });
  assert.equal(shortCoverCredit(cover), "Briton Rivière, Daniel’s Answer to the King");
  assert.doesNotMatch(cover.alt, /\b(Jesus|Christ|Savior)\b/);
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});

test("the November 2 cover is James Tissot's Good Shepherd, the September 28 painting credited in full", () => {
  const cover = getLessonCover("2026-11-02");
  const shepherd = getLessonCover("2026-09-28");
  assert.equal(cover.kind, "painting");
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], ["/cfm/art/tissot-good-shepherd.webp", 382, 713, "50% 12%"]);
  assert.deepEqual([cover.src, cover.width, cover.height, cover.focus], [shepherd.src, shepherd.width, shepherd.height, shepherd.focus]);
  assert.deepEqual(cover.credit, shepherd.credit);
  assert.deepEqual(cover.credit, {
    title: "The Good Shepherd",
    artist: "James Tissot",
    date: "1886–1894",
    collection: "Brooklyn Museum",
    license: "Public domain",
    sourceLabel: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Brooklyn_Museum_-_The_Good_Shepherd_(Le_bon_pasteur)_-_James_Tissot_-_overall.jpg",
  });
  assert.equal(shortCoverCredit(cover), "James Tissot, The Good Shepherd");
  const webp = fs.readFileSync(path.join(root, "public", cover.src));
  assert.equal(webp.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
});
