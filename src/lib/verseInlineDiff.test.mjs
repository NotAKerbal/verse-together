import assert from "node:assert/strict";
import test from "node:test";
import { alignInlineDiffSlices, computeInlineDiffSegments } from "./verseInlineDiff.ts";

test("computeInlineDiffSegments aligns unchanged and substituted words", () => {
  const segments = computeInlineDiffSegments(
    "For God so loved the world, that he gave his only begotten Son",
    "For God loved the world so much that he gave his one and only Son"
  );
  assert.equal(segments[0].kind, "equal");
  assert.deepEqual(segments[0].primary, ["For", "God"]);
  assert.equal(segments.some((segment) => segment.kind === "change" && segment.primary.includes("begotten")), true);
});

test("alignInlineDiffSlices preserves exact primaryText UTF-16 offsets and whitespace", () => {
  const primary = "In the beginning  God created the heaven and the earth.";
  const compare = "In the beginning, God created the heavens and the earth.";
  const slices = alignInlineDiffSlices(primary, compare);
  assert.equal(slices.map((slice) => slice.primary).join(""), primary);
  assert.equal(slices.some((slice) => slice.kind === "change" && slice.compare === "heavens"), true);
});

test("alignInlineDiffSlices handles insertions and deletions without dropping primary text", () => {
  const primary = "Jesus wept.";
  const compare = "And Jesus wept bitterly.";
  const slices = alignInlineDiffSlices(primary, compare);
  assert.equal(slices.map((slice) => slice.primary).join(""), primary);
  assert.equal(slices[0].kind, "change");
  assert.equal(slices[0].primary, "");
  assert.equal(slices[0].compare, "And");
});

test("alignInlineDiffSlices preserves non-Latin Unicode letters and distinct punctuation tokens", () => {
  const primary = "Бог есть свет";
  const compare = "Господь дарит жизнь";
  const slices = alignInlineDiffSlices(primary, compare);
  assert.equal(slices.map((slice) => slice.primary).join(""), primary);
  assert.equal(slices.some((slice) => slice.kind === "change" && slice.compare === compare), true);

  const punctSlices = alignInlineDiffSlices("alpha — beta", "alpha ... beta");
  assert.equal(punctSlices.map((slice) => slice.primary).join(""), "alpha — beta");
  assert.equal(punctSlices.some((slice) => slice.kind === "change" && slice.compare === "..."), true);
});

test("alignInlineDiffSlices preserves exact primary UTF-16 slices with supplementary-plane characters", () => {
  const primary = "𐐀  light\tand truth";
  const compare = "𐐀 bright and truth";
  const slices = alignInlineDiffSlices(primary, compare);
  assert.equal(slices.map((slice) => slice.primary).join(""), primary);
  assert.equal(slices.some((slice) => slice.kind === "change" && slice.compare === "bright"), true);
});
