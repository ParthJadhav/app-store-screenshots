import { describe, expect, it } from "vitest";
import { ANDROID_HARDWARE } from "../../src/components/editor/android-hardware";
import { FRAME_ASPECT } from "../../src/lib/frame-assets";

const { phone, tabletPortrait, tabletLandscape } = ANDROID_HARDWARE;

describe("Android hardware", () => {
  it("is drawn at the aspect its device is placed with", () => {
    expect(phone.w / phone.h).toBeCloseTo(FRAME_ASPECT.android, 6);
    expect(tabletPortrait.w / tabletPortrait.h).toBeCloseTo(FRAME_ASPECT.tabletPortrait, 6);
    expect(tabletLandscape.w / tabletLandscape.h).toBeCloseTo(FRAME_ASPECT.tabletLandscape, 6);
  });

  // Saved decks position things against the screenshot, so it must not move.
  it("keeps the capture at 93% of the short side, centred", () => {
    for (const { w, h, screen } of Object.values(ANDROID_HARDWARE)) {
      expect(Math.min(screen.w, screen.h) / Math.min(w, h)).toBeCloseTo(0.93, 6);
      expect(2 * screen.x + screen.w).toBeCloseTo(w, 6);
      expect(2 * screen.y + screen.h).toBeCloseTo(h, 6);
    }
  });

  it("has an even bezel inside the frame", () => {
    for (const { w, h, screen, body } of Object.values(ANDROID_HARDWARE)) {
      expect(screen.x - body.x).toBeCloseTo(screen.y - body.y, 0);
      expect(body.x).toBeGreaterThanOrEqual(5); // half a button stands out
      expect(body.y).toBeGreaterThanOrEqual(5);
      expect(2 * body.x + body.w).toBeCloseTo(w, 6);
      expect(2 * body.y + body.h).toBeCloseTo(h, 6);
    }
  });

  it("keeps cameras off the app: in the phone's status bar and the tablet's bezel", () => {
    const { camera, screen } = phone;
    const statusBar = (24 / 412) * screen.w; // 24 dp on a 412 dp wide phone
    expect(camera.y - camera.size / 2).toBeGreaterThan(screen.y);
    expect(camera.y + camera.size / 2).toBeLessThanOrEqual(screen.y + statusBar);
    expect(tabletPortrait.camera.x - tabletPortrait.camera.size / 2).toBeGreaterThan(tabletPortrait.screen.x + tabletPortrait.screen.w);
    expect(tabletLandscape.camera.y + tabletLandscape.camera.size / 2).toBeLessThan(tabletLandscape.screen.y);
  });
});
