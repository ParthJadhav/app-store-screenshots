// Where a dragged, nudged or rotated element ends up. Pure geometry in canvas
// pixels, shared by the canvas (mouse and touch) and the keyboard shortcuts so
// both place an element exactly where the editor then draws it.
import type { ElementId, ElementTransform } from "./types";

export type Box = { x: number; y: number; width: number; height: number };

/** Ignore click jitter in preview pixels, independent of zoom or export resolution. */
export function movedEnough(dx: number, dy: number, scale: number) {
  return Math.max(Math.abs(dx), Math.abs(dy)) * scale >= 2;
}

// Fraction of an element's width/height that must remain inside the canvas
// when overflow is allowed. Keeps a graspable handle visible so the user can
// always drag the element back onto the canvas.
const MIN_VISIBLE_FRAC = 0.1;

/** `r` moved (and, when it may not overflow, shrunk) to fit a `boundsW`×`boundsH` canvas. */
export function clampRect(r: Box, boundsW: number, boundsH: number, allowOverflow = false): Box {
  if (allowOverflow) {
    const width = r.width;
    const height = r.height;
    const minVisX = Math.max(8, width * MIN_VISIBLE_FRAC);
    const minVisY = Math.max(8, height * MIN_VISIBLE_FRAC);
    const x = Math.max(-(width - minVisX), Math.min(r.x, boundsW - minVisX));
    const y = Math.max(-(height - minVisY), Math.min(r.y, boundsH - minVisY));
    return { x, y, width, height };
  }
  const width = Math.min(r.width, boundsW);
  const height = Math.min(r.height, boundsH);
  const x = Math.max(0, Math.min(r.x, boundsW - width));
  const y = Math.max(0, Math.min(r.y, boundsH - height));
  return { x, y, width, height };
}

/**
 * Devices and the magnifier may always hang off their screen; captions, text
 * and images only cross screen edges on a connected canvas.
 */
export function canLeaveScreen(id: ElementId, connectedCanvas: boolean): boolean {
  return id === "device" || id === "deviceSecondary" || id === "callout" || connectedCanvas;
}

/** Whole degrees within [-180, 180]. */
export function normalizeRotation(degrees: number): number {
  let next = degrees % 360;
  if (next > 180) next -= 360;
  if (next < -180) next += 360;
  return Math.round(next);
}

export const ROTATION_SNAP_DEGREES = 15;

/** The nearest multiple of `step` degrees (Shift while rotating). */
export function snapRotation(degrees: number, step = ROTATION_SNAP_DEGREES): number {
  return normalizeRotation(Math.round(degrees / step) * step);
}

export type DragAxis = "both" | "x" | "y";

/** Once Shift picks a direction, keep it until the user releases Shift. */
export function dragAxis(previous: DragAxis, shift: boolean, dx: number, dy: number): DragAxis {
  if (!shift) return "both";
  if (previous !== "both") return previous;
  return Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
}

export type CentreSnap = {
  box: Box;
  /** Canvas x of the vertical guide the box snapped to, if any. */
  guideX: number | null;
  /** Canvas y of the horizontal guide the box snapped to, if any. */
  guideY: number | null;
  /** Left edge of the screen the box is centred over. */
  screenX: number;
};

/**
 * Pull a box whose centre is within `threshold` of the centre of the screen it
 * is over (horizontally) or of the canvas (vertically) onto that centre line.
 * A connected canvas is a row of `screenW`-wide screens, `boundsW` in total.
 */
export function snapToCentre(box: Box, screenW: number, boundsW: number, boundsH: number, threshold: number, axis: DragAxis = "both"): CentreSnap {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const screens = Math.max(1, Math.round(boundsW / screenW));
  const index = Math.max(0, Math.min(screens - 1, Math.floor(cx / screenW)));
  const screenX = index * screenW;
  const centreX = screenX + screenW / 2;
  const centreY = boundsH / 2;
  const snapX = axis !== "y" && Math.abs(cx - centreX) <= threshold;
  const snapY = axis !== "x" && Math.abs(cy - centreY) <= threshold;
  return {
    box: {
      ...box,
      x: snapX ? centreX - box.width / 2 : box.x,
      y: snapY ? centreY - box.height / 2 : box.y,
    },
    guideX: snapX ? centreX : null,
    guideY: snapY ? centreY : null,
    screenX,
  };
}

/** Arrow-key step in canvas pixels: about one preview pixel, ten with Shift. */
export function nudgeStep(canvasW: number, large: boolean): number {
  const unit = Math.max(1, Math.round(canvasW / 400));
  return large ? unit * 10 : unit;
}

/**
 * `t` moved by (dx, dy) from where the canvas currently draws it. `offsetX` is
 * the left edge of the element's screen within the bounds (0 unless connected).
 */
export function nudged(
  t: ElementTransform,
  dx: number,
  dy: number,
  bounds: { width: number; height: number; offsetX: number; allowOverflow: boolean },
): ElementTransform {
  const shown = clampRect({ ...t, x: t.x + bounds.offsetX }, bounds.width, bounds.height, bounds.allowOverflow);
  const next = clampRect({ ...shown, x: shown.x + dx, y: shown.y + dy }, bounds.width, bounds.height, bounds.allowOverflow);
  return { ...t, x: next.x - bounds.offsetX, y: next.y, width: next.width, height: next.height };
}
