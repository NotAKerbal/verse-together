import assert from "node:assert/strict";
import test from "node:test";
import { suppressNativeSelectionMenu } from "./selectionGesture.ts";

function installDocument(selection) {
  const listeners = new Map();
  const listenersFor = (type) => listeners.get(type) ?? listeners.set(type, new Set()).get(type);
  globalThis.document = {
    addEventListener: (type, listener) => listenersFor(type).add(listener),
    removeEventListener: (type, listener) => listenersFor(type).delete(listener),
    getSelection: () => selection,
  };
  const dispatch = (type, event) => listenersFor(type).forEach((listener) => listener(event));
  return {
    listenerCount: () => [...listeners.values()].reduce((count, set) => count + set.size, 0),
    press: (pointerType, target = lessonWord, pointerId) => dispatch("pointerdown", { pointerType, target, pointerId }),
    lift: (pointerId) => dispatch("pointerup", { pointerId }),
    key: (key, shiftKey = false) => dispatch("keydown", { key, shiftKey }),
    openMenu: (target, pointerType = "", pointerId) => {
      let prevented = false;
      dispatch("contextmenu", { target, pointerType, pointerId, preventDefault: () => (prevented = true) });
      return prevented;
    },
  };
}

function element(area, ownMenu = false) {
  return { area, closest: () => (ownMenu ? {} : null) };
}

const lessonWord = element("lesson");
const lessonLink = element("lesson", true);
const elsewhere = element("elsewhere");
const appMenuButton = element("menu", true);
const lessonRange = { area: "lesson" };
const selectionOf = (range) => ({ isCollapsed: !range, rangeCount: range ? 1 : 0, getRangeAt: () => range });
const lesson = { contains: (node) => node.area === "lesson", owns: (range) => range.area === "lesson" };

test("a touch long-press on lesson text the menu acts on gets no native selection menu", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch");
  assert.equal(page.openMenu(lessonWord), true);
  page.press("pen");
  assert.equal(page.openMenu(lessonWord), true);
  stop();
});

test("the menu after a selection-handle drag is suppressed wherever the handle lands", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch");
  assert.equal(page.openMenu(lessonWord), true);
  page.lift();
  assert.equal(page.openMenu(lessonWord, "mouse"), true);
  assert.equal(page.openMenu(lessonLink), true);
  assert.equal(page.openMenu(elsewhere), true);
  stop();
});

test("without pointer ids, a handle drag some time after a tap is still treated as a handle drag", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch", lessonWord);
  page.lift();
  t.mock.timers.tick(2000);
  assert.equal(page.openMenu(lessonLink), true);
  stop();
});

test("without pointer ids, a long-press that ends just before its menu opens is still a fresh press", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch", lessonLink);
  page.lift();
  t.mock.timers.tick(100);
  assert.equal(page.openMenu(lessonLink), false);
  stop();
});

test("a handle drag onto a link right after a tap on the app's menu is told apart by its pointer id", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch", lessonWord, 4);
  page.lift(4);
  assert.equal(page.openMenu(lessonLink, "mouse", 1), true);
  stop();
});

test("a long-press reported with its own pointer id is a fresh press however late its menu opens", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch", lessonLink, 5);
  page.lift(5);
  t.mock.timers.tick(2000);
  assert.equal(page.openMenu(lessonLink, "touch", 5), false);
  page.press("touch", lessonWord, 6);
  assert.equal(page.openMenu(lessonWord, "touch", 6), true);
  stop();
});

test("a stylus long-press on a link keeps its menu even when the menu reports a new pointer id", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("pen", lessonLink, 3);
  assert.equal(page.openMenu(lessonLink, "pen", 8), false);
  page.press("pen", appMenuButton, 3);
  page.lift(3);
  assert.equal(page.openMenu(lessonLink, "pen", 8), true);
  page.press("pen", lessonWord, 3);
  page.lift(3);
  assert.equal(page.openMenu(lessonLink, "mouse", 1), true);
  stop();
});

test("a touch context menu reported by the event itself is suppressed", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  assert.equal(page.openMenu(lessonWord, "touch"), true);
  stop();
});

test("a mouse right-click keeps the native context menu", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch");
  page.press("mouse");
  assert.equal(page.openMenu(lessonWord, "mouse"), false);
  stop();
});

test("the keyboard context-menu key after a touch selection keeps the native menu", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch");
  page.key("ContextMenu");
  assert.equal(page.openMenu(lessonWord, "mouse"), false);
  page.press("touch");
  page.key("F10", true);
  assert.equal(page.openMenu(lessonWord, "mouse"), false);
  stop();
});

test("long-pressing a link or image, or anything outside the text, keeps its native menu while text stays selected", () => {
  const page = installDocument(selectionOf(lessonRange));
  const stop = suppressNativeSelectionMenu(lesson);
  page.press("touch", lessonLink);
  assert.equal(page.openMenu(lessonLink), false);
  page.press("touch", elsewhere);
  assert.equal(page.openMenu(elsewhere), false);
  page.press("touch", elsewhere);
  assert.equal(page.openMenu(null), false);
  stop();
});

test("the native menu stays without a selection or for a selection the menu doesn't act on", () => {
  const empty = installDocument(selectionOf(null));
  let stop = suppressNativeSelectionMenu(lesson);
  empty.press("touch");
  assert.equal(empty.openMenu(lessonWord), false);
  stop();

  const foreign = installDocument(selectionOf({ area: "elsewhere" }));
  stop = suppressNativeSelectionMenu(lesson);
  foreign.press("touch");
  assert.equal(foreign.openMenu(lessonWord), false);
  stop();
});

test("several menus on one page each suppress only for their own text and clean up only their own listeners", () => {
  const scripture = { contains: (node) => node.area === "scripture", owns: (range) => range.area === "scripture" };
  const page = installDocument(selectionOf(lessonRange));
  const stopLesson = suppressNativeSelectionMenu(lesson);
  const stopScripture = suppressNativeSelectionMenu(scripture);
  page.press("touch");
  assert.equal(page.openMenu(lessonWord), true);
  stopLesson();
  page.press("touch");
  assert.equal(page.openMenu(lessonWord), false);
  assert.equal(page.listenerCount(), 5);
  stopScripture();
  assert.equal(page.listenerCount(), 0);
});
