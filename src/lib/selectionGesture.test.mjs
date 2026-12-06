import assert from "node:assert/strict";
import test from "node:test";
import { suppressNativeSelectionMenu } from "./selectionGesture.ts";

function installDocument(selection) {
  const listeners = new Map();
  globalThis.document = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    getSelection: () => selection,
  };
  return {
    listeners,
    press: (pointerType) => listeners.get("pointerdown")?.({ pointerType }),
    openMenu: (pointerType = "") => {
      let prevented = false;
      listeners.get("contextmenu")?.({ pointerType, preventDefault: () => (prevented = true) });
      return prevented;
    },
  };
}

const ownedRange = { owned: true };
const selectionOf = (range) => ({ isCollapsed: !range, rangeCount: range ? 1 : 0, getRangeAt: () => range });

test("a touch long-press on a selection the page owns gets no native selection menu", () => {
  const page = installDocument(selectionOf(ownedRange));
  const stop = suppressNativeSelectionMenu((range) => range.owned === true);
  page.press("touch");
  assert.equal(page.openMenu(), true);
  page.press("pen");
  assert.equal(page.openMenu(), true);
  stop();
});

test("a touch context menu reported by the event itself is suppressed", () => {
  const page = installDocument(selectionOf(ownedRange));
  const stop = suppressNativeSelectionMenu(() => true);
  assert.equal(page.openMenu("touch"), true);
  stop();
});

test("a mouse right-click keeps the native context menu", () => {
  const page = installDocument(selectionOf(ownedRange));
  const stop = suppressNativeSelectionMenu(() => true);
  page.press("mouse");
  assert.equal(page.openMenu("mouse"), false);
  stop();
});

test("the native menu stays without a selection or for a selection the page doesn't own", () => {
  const empty = installDocument(selectionOf(null));
  let stop = suppressNativeSelectionMenu(() => true);
  empty.press("touch");
  assert.equal(empty.openMenu(), false);
  stop();

  const foreign = installDocument(selectionOf({ owned: false }));
  stop = suppressNativeSelectionMenu((range) => range.owned === true);
  foreign.press("touch");
  assert.equal(foreign.openMenu(), false);
  stop();
});

test("stopping removes both listeners", () => {
  const page = installDocument(selectionOf(ownedRange));
  const stop = suppressNativeSelectionMenu(() => true);
  stop();
  assert.equal(page.listeners.size, 0);
});
