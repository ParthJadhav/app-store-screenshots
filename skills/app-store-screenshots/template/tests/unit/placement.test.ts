import { describe, expect, it } from "vitest";
import { alignedToScreen, canLeaveScreen, clampRect, dragAxis, movedEnough, normalizeRotation, nudgeStep, nudged, snapRotation, snapToGuides } from "../../src/lib/placement";

it("measures drag and resize jitter at the displayed scale", () => {
  for (const scale of [0.2, 0.5, 1, 2]) {
    expect(movedEnough(1 / scale, -1 / scale, scale)).toBe(false);
    expect(movedEnough(-2 / scale, 0, scale)).toBe(true);
    expect(movedEnough(0, 2 / scale, scale)).toBe(true);
  }
});

it("locks Shift drags to the first dominant axis and releases for free movement", () => {
  expect(dragAxis("both", true, -12, 5)).toBe("x");
  expect(dragAxis("both", true, 3, -7)).toBe("y");
  expect(dragAxis("y", true, 50, -7)).toBe("y");
  expect(dragAxis("x", false, 50, -7)).toBe("both");
});

it("does not snap or show a guide on the locked coordinate", () => {
  const box = { x: 401, y: 452, width: 200, height: 100 };
  expect(snapToGuides(box, 1000, 1000, 1000, 6, "x")).toMatchObject({
    box: { x: 400, y: 452 }, guideX: 500, guideY: null,
  });
  expect(snapToGuides(box, 1000, 1000, 1000, 6, "y")).toMatchObject({
    box: { x: 401, y: 450 }, guideX: null, guideY: 500,
  });
});

describe("clampRect", () => {
  it("leaves a rect that already fits alone", () => {
    expect(clampRect({ x: 10, y: 20, width: 100, height: 50 }, 400, 300)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it("pulls a contained rect back inside and shrinks one that is too big", () => {
    expect(clampRect({ x: 380, y: -40, width: 100, height: 50 }, 400, 300)).toEqual({ x: 300, y: 0, width: 100, height: 50 });
    expect(clampRect({ x: 5, y: 5, width: 900, height: 900 }, 400, 300)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });

  it("lets an overflowing rect hang off the canvas but keeps a tenth of it reachable", () => {
    const far = clampRect({ x: 5000, y: -5000, width: 200, height: 100 }, 400, 300, true);
    expect(far).toEqual({ x: 380, y: -90, width: 200, height: 100 });
    // Size is never changed when overflow is allowed.
    expect(clampRect({ x: 0, y: 0, width: 900, height: 900 }, 400, 300, true)).toMatchObject({ width: 900, height: 900 });
  });
});

describe("rotation", () => {
  it("normalises to whole degrees within a half turn either way", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(190)).toBe(-170);
    expect(normalizeRotation(-190)).toBe(170);
    expect(normalizeRotation(725.4)).toBe(5);
    expect(normalizeRotation(180)).toBe(180);
  });

  it("snaps to 15° steps", () => {
    expect(snapRotation(7)).toBe(0);
    expect(snapRotation(8)).toBe(15);
    expect(snapRotation(-52)).toBe(-45);
    expect(snapRotation(178)).toBe(180);
  });
});

describe("snapToGuides", () => {
  const screenW = 1000;
  const boundsH = 2000;

  it("snaps a nearly centred box to its screen's centre line", () => {
    const snap = snapToGuides({ x: 395, y: 100, width: 200, height: 300 }, screenW, 3000, boundsH, 10);
    expect(snap.box.x).toBe(400);
    expect(snap.box.y).toBe(100);
    expect(snap.guideX).toBe(500);
    expect(snap.guideY).toBeNull();
  });

  it("uses the screen the box is over on a connected canvas", () => {
    const snap = snapToGuides({ x: 1404, y: 846, width: 200, height: 300 }, screenW, 3000, boundsH, 10);
    expect(snap.screenX).toBe(1000);
    expect(snap.guideX).toBe(1500);
    expect(snap.box.x).toBe(1400);
    // 846 + 150 is within 10 of the vertical centre (1000).
    expect(snap.guideY).toBe(1000);
    expect(snap.box.y).toBe(850);
  });

  it("leaves a box outside the threshold untouched", () => {
    const box = { x: 100, y: 100, width: 200, height: 300 };
    expect(snapToGuides(box, screenW, 3000, boundsH, 10)).toMatchObject({ box, guideX: null, guideY: null });
  });

  it("chooses the nearest edge on each axis, including an adjacent edge at the threshold", () => {
    const box = { x: 96, y: 214, width: 64, height: 40 };
    const peers = [
      { x: 90, y: 10, width: 100, height: 210 },
      { x: 98, y: 0, width: 72, height: 80 },
    ];
    expect(snapToGuides(box, screenW, 1000, boundsH, 6, "both", peers)).toMatchObject({
      box: { x: 98, y: 220 }, guideX: 98, guideY: 220,
    });
    expect(snapToGuides(box, screenW, 1000, boundsH, 5, "x", peers)).toMatchObject({
      box: { x: 98, y: 214 }, guideX: 98, guideY: null,
    });
  });

  it("aligns different-sized layers by centre and ignores layers on other screens", () => {
    const box = { x: 1103, y: 204, width: 100, height: 60 };
    const peer = { x: 1050, y: 170, width: 200, height: 120 };
    const other = { ...peer, x: 50, y: 174 };
    expect(snapToGuides(box, screenW, 3000, boundsH, 6, "both", [other, peer])).toMatchObject({
      box: { x: 1100, y: 200 }, guideX: 1150, guideY: 230, screenX: 1000,
    });
  });

  it("prefers the screen on ties, including seams, and keeps overflow reachable", () => {
    const box = { x: 897, y: 3, width: 100, height: 60 };
    const peer = { ...box, x: 894, y: 6 };
    expect(snapToGuides(box, screenW, 3000, boundsH, 6, "both", [peer], true)).toMatchObject({
      box: { x: 900, y: 0 }, guideX: 1000, guideY: 0,
    });
    const outside = { ...box, x: -99, y: 250 };
    expect(snapToGuides(outside, screenW, 1000, boundsH, 6, "both", [], true).guideX).toBeNull();
  });

  it("never snaps to a screen that doesn't exist", () => {
    // Centre is left of the first screen and right of the last.
    expect(snapToGuides({ x: -700, y: 0, width: 200, height: 10 }, screenW, 3000, boundsH, 10).screenX).toBe(0);
    expect(snapToGuides({ x: 3400, y: 0, width: 200, height: 10 }, screenW, 3000, boundsH, 10).screenX).toBe(2000);
  });
});

describe("nudging", () => {
  it("steps by about one preview pixel, ten with Shift", () => {
    expect(nudgeStep(1320, false)).toBe(3);
    expect(nudgeStep(1320, true)).toBe(30);
    expect(nudgeStep(422, false)).toBe(1);
  });

  it("moves in the element's own screen coordinates on a connected canvas", () => {
    const t = { x: 100, y: 200, width: 300, height: 400, rotation: 12, zIndex: 3 };
    const next = nudged(t, 10, -5, { width: 3000, height: 2000, offsetX: 1000, allowOverflow: true });
    expect(next).toEqual({ ...t, x: 110, y: 195 });
  });

  it("stops at the edge of an isolated screen", () => {
    const t = { x: 695, y: 0, width: 300, height: 400 };
    const next = nudged(t, 30, -30, { width: 1000, height: 2000, offsetX: 0, allowOverflow: false });
    expect(next).toMatchObject({ x: 700, y: 0 });
  });

  it("starts from where the canvas draws an out-of-bounds element, not from its saved position", () => {
    const t = { x: 5000, y: 0, width: 300, height: 400 };
    const next = nudged(t, -10, 0, { width: 1000, height: 2000, offsetX: 0, allowOverflow: false });
    expect(next.x).toBe(690);
  });
});

describe("canLeaveScreen", () => {
  it("always lets devices and the magnifier overflow, and other elements only when connected", () => {
    expect(canLeaveScreen("device", false)).toBe(true);
    expect(canLeaveScreen("deviceSecondary", false)).toBe(true);
    expect(canLeaveScreen("callout", false)).toBe(true);
    expect(canLeaveScreen("caption", false)).toBe(false);
    expect(canLeaveScreen("text:a", false)).toBe(false);
    expect(canLeaveScreen("image:a", true)).toBe(true);
  });
});

describe("align selection to screen", () => {
  const bounds = { width: 422, height: 514, offsetX: 0, allowOverflow: false };
  const layer = { x: 43, y: 27, width: 161, height: 91, rotation: -16, zIndex: 8 };

  it("moves only the requested axis and centers odd sizes exactly", () => {
    for (const [direction, patch] of [
      ["left", { x: 0 }], ["center", { x: 130.5 }], ["right", { x: 261 }],
      ["top", { y: 0 }], ["middle", { y: 211.5 }], ["bottom", { y: 423 }],
    ] as const) {
      const result = alignedToScreen(layer, direction, 422, bounds);
      expect(result).toEqual({ ...layer, ...patch });
      expect(alignedToScreen(result, direction, 422, bounds)).toBe(result);
    }
  });

  it("targets the screen under the middle of a straddling layer in either direction", () => {
    const strip = { ...bounds, width: 1266, offsetX: 422, allowOverflow: true };
    expect(alignedToScreen({ ...layer, x: -100 }, "center", 422, strip).x).toBe(-291.5);
    expect(alignedToScreen({ ...layer, x: 360 }, "left", 422, strip).x).toBe(422);
  });

  it("leaves a clipped default alone when its displayed edge is already aligned", () => {
    const clipped = { ...layer, x: -40 };
    expect(alignedToScreen(clipped, "left", 422, bounds)).toBe(clipped);
    expect(alignedToScreen(clipped, "top", 422, bounds)).toEqual({ ...clipped, y: 0 });
  });
});
