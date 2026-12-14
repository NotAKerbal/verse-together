import assert from "node:assert/strict";
import test from "node:test";
import { readGuide, readGuides } from "../../lib/cfm/cfmGuide.ts";
import { bindLessonLinks, guideLinks, proseSection, weeklyMarkAnchor } from "./guideSections.ts";

test("sectioning every published week preserves the original HTML and highlight order", () => {
  for (const metadata of readGuides()) {
    const { prose, introductionHtml, closingHtml, toc } = readGuide(metadata);
    const join = (part) => prose.filter((item) => item.part === part).map((item) => item.html).join("");
    assert.equal(join("introduction"), introductionHtml, metadata.slug);
    assert.equal(join("closing"), closingHtml, metadata.slug);
    assert.deepEqual(prose.filter((item) => item.id !== "guide-preamble").map((item) => item.id),
      toc.filter((item) => item.part !== "reader").map((item) => item.id));
    const links = guideLinks(prose, "selected-chapter");
    for (const item of prose) {
      assert.ok(links.some((link) => link.section === proseSection(item)));
    }
    for (const link of links.filter((link) => !["overview", "chapters"].includes(link.section))) {
      assert.ok(prose.some((item) => item.html.includes(`id="${link.id}"`)), link.id);
    }
  }
});

test("the header uses the current chapter and the headings present in each week's guide", () => {
  const links = (week) => guideLinks(readGuide(readGuides().find((guide) => guide.startDate === week)).prose, "selected-chapter");
  assert.deepEqual(links("2026-12-14").map(({ label, id }) => [label, id]), [
    ["Overview", "guide-overview"],
    ["Insights", "significant-insights"],
    ["Chapters", "selected-chapter"],
    ["Lesson ideas", "weekly-study-and-discussion-plan"],
    ["Sources", "public-sources"],
  ]);
  assert.deepEqual(links("2026-09-28").map(({ id }) => id), ["guide-overview", "synthesis", "selected-chapter", "source-notes"]);
  assert.equal(links("2026-10-12")[1].id, "significant-points-for-this-week");
  assert.equal(links("2026-10-19")[3].id, "weekly-discussion-and-study-plan");
});

test("weekly marks before the first heading reopen the preamble without changing stored anchors", () => {
  assert.equal(weeklyMarkAnchor("introduction", ""), "guide-preamble");
  assert.equal(weeklyMarkAnchor("introduction", "significant-insights"), "significant-insights");
  assert.equal(weeklyMarkAnchor("reader", "malachi-3"), "malachi-3");
});

test("repeated lesson links go through guide navigation even when the hash stays the same", () => {
  const link = Object.assign(new EventTarget(), { hash: "#scripture-malachi-1" });
  const jumps = [];
  const unbind = bindLessonLinks([link], (id) => jumps.push(id));
  const click = (options = {}) => link.dispatchEvent(Object.assign(new Event("click", { cancelable: true }), { button: 0, ...options }));
  assert.equal(click(), false);
  assert.equal(click(), false);
  assert.equal(click({ ctrlKey: true }), true);
  assert.equal(click({ button: 1 }), true);
  unbind();
  assert.equal(click(), true);
  assert.deepEqual(jumps, ["scripture-malachi-1", "scripture-malachi-1"]);
});
