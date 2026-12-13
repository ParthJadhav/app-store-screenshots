/** How far the phone inspector sheet is pulled up. */
export type Detent = "peek" | "half" | "full";

export const DETENTS: readonly Detent[] = ["peek", "half", "full"];

/** Height of the sheet's handle, which is all that shows when it is put away. */
export const SHEET_PEEK = 44;
// A drag this long moves the sheet one stop even when it is let go nearer where it started.
const FLICK = 32;

/** Resting heights, in pixels, for a sheet in an area `available` pixels tall. */
export function sheetHeights(available: number): Record<Detent, number> {
  const full = Math.max(SHEET_PEEK, Math.round(available) - 8);
  const half = Math.min(full, Math.max(200, Math.round(available * 0.4)));
  return { peek: SHEET_PEEK, half, full };
}

/** The next stop up (`1`) or down (`-1`); the ends stay where they are. */
export function stepSheet(from: Detent, direction: 1 | -1): Detent {
  return DETENTS[Math.max(0, Math.min(DETENTS.length - 1, DETENTS.indexOf(from) + direction))];
}

/**
 * Where a sheet dragged from `from` and let go at `height` comes to rest.
 * `travel` is how far the drag moved it; positive is taller.
 */
export function settleSheet(height: number, travel: number, heights: Record<Detent, number>, from: Detent): Detent {
  const nearest = DETENTS.reduce((best, detent) =>
    Math.abs(heights[detent] - height) < Math.abs(heights[best] - height) ? detent : best);
  if (nearest === from && Math.abs(travel) >= FLICK) return stepSheet(from, travel > 0 ? 1 : -1);
  return nearest;
}
