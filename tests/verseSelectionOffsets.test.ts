import { expect, test } from "vitest";
import { scriptureSourceOffsets, selectedVersePassages, wordAtTextPoint } from "../src/lib/verseSelection";

test("CFM typographic dashes map to canonical scripture offsets in both directions", () => {
  const offsets = scriptureSourceOffsets("A--B--C", "A—B—C");
  expect(offsets).toEqual([0, 1, 3, 4, 6, 7]);
  expect(offsets?.indexOf(6)).toBe(4);
  expect(scriptureSourceOffsets("A—B", "A—B")).toEqual([0, 1, 2, 3]);
});

test("text differences beyond typography are refused rather than marking different words", () => {
  expect(scriptureSourceOffsets("Old words", "New words")).toBeNull();
  expect(scriptureSourceOffsets("A--B", "A—BC")).toBeNull();
  expect(scriptureSourceOffsets("A--BC", "A—B")).toBeNull();
});


test("note quotations split around excluded JST verses and retain partial selection text", () => {
  expect(selectedVersePassages([
    { verse: 3, text: "Start chosen end", start: 6, end: 12 },
    { verse: 5, text: "Second verse", start: 0, end: 6 },
  ])).toEqual([
    { verseStart: 3, verseEnd: 3, text: "chosen" },
    { verseStart: 5, verseEnd: 5, text: "Second" },
  ]);
});

test("contiguous note quotations separate verses with a blank line, without crossing chapters", () => {
  expect(selectedVersePassages([
    { verse: 3, text: "Start selected", start: 6, end: 14, chapter: 9 },
    { verse: 4, text: "next words", start: 0, end: 4, chapter: 9 },
    { verse: 5, text: "new chapter", start: 0, end: 3, chapter: 10 },
  ])).toEqual([
    { verseStart: 3, verseEnd: 4, text: "selected\n\nnext" },
    { verseStart: 5, verseEnd: 5, text: "new" },
  ]);
  expect(selectedVersePassages([])).toEqual([]);
});

test("a word split by a mark is found whole from any of its pieces", () => {
  const nodes = ["In the ", "beg", "inning", " was"].map((data) => ({ data, length: data.length }) as Text);
  const word = { start: { node: nodes[1], offset: 0 }, end: { node: nodes[2], offset: 6 } };
  expect(wordAtTextPoint(nodes, nodes[1], 1)).toEqual(word);
  expect(wordAtTextPoint(nodes, nodes[2], 4)).toEqual(word);
  expect(wordAtTextPoint(nodes, nodes[1], 3)).toEqual(word);
});

test("a point beside a word finds it, and one among spaces finds nothing", () => {
  const nodes = ["God;  ", " and"].map((data) => ({ data, length: data.length }) as Text);
  expect(wordAtTextPoint(nodes, nodes[0], 3)).toEqual({ start: { node: nodes[0], offset: 0 }, end: { node: nodes[0], offset: 3 } });
  expect(wordAtTextPoint(nodes, nodes[1], 4)).toEqual({ start: { node: nodes[1], offset: 1 }, end: { node: nodes[1], offset: 4 } });
  expect(wordAtTextPoint(nodes, nodes[0], 5)).toBeNull();
  expect(wordAtTextPoint([], nodes[0], 0)).toBeNull();
});
