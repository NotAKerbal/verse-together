export type SheetSize = "half" | "full";

const DRAG_SETTLE_DISTANCE = 60;
const CLOSE_FROM_FULL_FRACTION = 0.5;
const REVEAL_MARGIN = 20;

export function settleSheet(size: SheetSize, distance: number, viewportHeight: number): SheetSize | "closed" {
  if (size === "half") {
    if (distance <= -DRAG_SETTLE_DISTANCE) return "full";
    return distance >= DRAG_SETTLE_DISTANCE ? "closed" : "half";
  }
  if (distance >= viewportHeight * CLOSE_FROM_FULL_FRACTION) return "closed";
  return distance >= DRAG_SETTLE_DISTANCE ? "half" : "full";
}

export function scrollToReveal(anchor: { top: number; bottom: number }, visible: { top: number; bottom: number }): number {
  const height = anchor.bottom - anchor.top;
  const room = visible.bottom - visible.top - height;
  if (room < 0) return 0;
  const margin = Math.min(REVEAL_MARGIN, room / 2);
  if (anchor.top >= visible.top + margin && anchor.bottom <= visible.bottom - margin) return 0;
  return Math.round(anchor.top + height / 2 - (visible.top + visible.bottom) / 2);
}
