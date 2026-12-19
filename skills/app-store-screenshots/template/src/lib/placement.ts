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

export type GuideSnap = {
  box: Box;
  /** Canvas x of the vertical guide the box snapped to, if any. */
  guideX: number | null;
  /** Canvas y of the horizontal guide the box snapped to, if any. */
  guideY: number | null;
  /** Left edge of the screen the box is centred over. */
  screenX: number;
};

/**
 * Where an overlay may sit, as the canvas clamps it: one screen, or the whole
 * strip on a connected canvas. `offsetX` is the left edge of the element's
 * screen within those bounds (0 unless connected).
 */
export type PlacementBounds = { width: number; height: number; offsetX: number; allowOverflow: boolean };

function screenLeft(box: Box, screenW: number, boundsW: number) {
  const cx = box.x + box.width / 2;
  const screens = Math.max(1, Math.round(boundsW / screenW));
  const index = Math.max(0, Math.min(screens - 1, Math.floor(cx / screenW)));
  return index * screenW;
}

export type ScreenAlignment = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Align the same selection box and screen used by drag guides. Keep the other axis intact. */
export function alignedToScreen(
  t: ElementTransform, alignment: ScreenAlignment, screenW: number, bounds: PlacementBounds,
): ElementTransform {
  const shown = clampRect({ ...t, x: t.x + bounds.offsetX }, bounds.width, bounds.height, bounds.allowOverflow);
  const left = screenLeft(shown, screenW, bounds.width);
  const target = { ...shown };
  switch (alignment) {
    case "left": target.x = left; break;
    case "center": target.x = left + (screenW - shown.width) / 2; break;
    case "right": target.x = left + screenW - shown.width; break;
    case "top": target.y = 0; break;
    case "middle": target.y = (bounds.height - shown.height) / 2; break;
    case "bottom": target.y = bounds.height - shown.height; break;
  }
  const next = clampRect(target, bounds.width, bounds.height, bounds.allowOverflow);
  if (next.x !== shown.x) return { ...t, x: next.x - bounds.offsetX };
  if (next.y !== shown.y) return { ...t, y: next.y };
  return t;
}

/** Use the screen under the selection centre, even across a connected strip. */
export function snapToGuides(
  box: Box, screenW: number, boundsW: number, boundsH: number, threshold: number,
  axis: DragAxis = "both", peers: readonly Box[] = [], allowOverflow = false,
): GuideSnap {
  const screenX = screenLeft(box, screenW, boundsW);
  const screen = { x: screenX, y: 0, width: screenW, height: boundsH };
  const targets = [screen, ...peers.filter((p) => p.x < screenX + screenW && p.x + p.width > screenX)];

  function align(key: "x" | "y") {
    const start = box[key];
    let position = start;
    let guide: number | null = null;
    if (axis !== "both" && axis !== key) return { position, guide };
    const size = key === "x" ? "width" : "height";
    let distance = Infinity;
    function consider(line: number, offset: number) {
      if (line < screen[key] || line > screen[key] + screen[size]) return;
      const next = line - offset;
      const delta = Math.abs(next - start);
      // Screen wins ties. Skip alignments the bounds would undo on release.
      if (delta > threshold || delta >= distance) return;
      if (clampRect({ ...box, [key]: next }, boundsW, boundsH, allowOverflow)[key] !== next) return;
      position = next;
      guide = line;
      distance = delta;
    }
    for (const target of targets) {
      consider(target[key] + target[size] / 2, box[size] / 2);
      for (const edge of [target[key], target[key] + target[size]]) {
        consider(edge, 0);
        consider(edge, box[size]);
      }
    }
    return { position, guide };
  }

  const x = align("x");
  const y = align("y");
  return {
    box: { ...box, x: x.position, y: y.position },
    guideX: x.guide, guideY: y.guide, screenX,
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
  bounds: PlacementBounds,
): ElementTransform {
  const shown = clampRect({ ...t, x: t.x + bounds.offsetX }, bounds.width, bounds.height, bounds.allowOverflow);
  const next = clampRect({ ...shown, x: shown.x + dx, y: shown.y + dy }, bounds.width, bounds.height, bounds.allowOverflow);
  return { ...t, x: next.x - bounds.offsetX, y: next.y, width: next.width, height: next.height };
}
