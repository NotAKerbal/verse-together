import { describe, expect, test } from "vitest";
import { withComparisonQuery } from "../src/lib/browseRoutes";

describe("a new verse note's link keeps the chapter's comparison translations", () => {
  test("keeps translation and compare, in order, before the verse anchor", () => {
    expect(withComparisonQuery("/browse/oldtestament/genesis/1#v-3", "?translation=eng_net&compare=spa_r09&compare=fra_lsg&simple=1")).toBe(
      "/browse/oldtestament/genesis/1?translation=eng_net&compare=spa_r09&compare=fra_lsg#v-3"
    );
  });

  test("leaves the link alone when the chapter compares nothing", () => {
    expect(withComparisonQuery("/browse/bookofmormon/1nephi/3#v-7", "")).toBe("/browse/bookofmormon/1nephi/3#v-7");
    expect(withComparisonQuery("/browse/bookofmormon/1nephi/3#v-7", "?simple=1")).toBe("/browse/bookofmormon/1nephi/3#v-7");
  });

  test("works for a link without an anchor", () => {
    expect(withComparisonQuery("/browse/oldtestament/genesis/1", "?compare=spa_r09")).toBe("/browse/oldtestament/genesis/1?compare=spa_r09");
  });
});
