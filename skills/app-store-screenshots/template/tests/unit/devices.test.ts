import { describe, expect, it } from "vitest";
import {
  ALL_DEVICES,
  DEVICES,
  canvasSize,
  centredCrop,
  deviceForOrientation,
  getExportSizes,
  orientationOf,
  supportsLandscape,
  validOrientation,
} from "../../src/lib/devices";
import { DEFAULT_PROJECT } from "../../src/lib/defaults";
import type { Orientation } from "../../src/lib/types";

const ORIENTATIONS: Orientation[] = ["portrait", "landscape"];

describe("device catalogue", () => {
  it("designs every deck at its largest export size, so no export is an upscale", () => {
    for (const device of ALL_DEVICES) {
      for (const orientation of ORIENTATIONS) {
        const { cW, cH } = canvasSize(device, orientation);
        const sizes = getExportSizes(device, orientation);
        expect(sizes.length, device).toBeGreaterThan(0);
        for (const size of sizes) {
          expect(size.w, `${device} ${size.label} width`).toBeLessThanOrEqual(cW);
          expect(size.h, `${device} ${size.label} height`).toBeLessThanOrEqual(cH);
          // Export is a cover-scale of the canvas: aspect may differ by a few percent at most.
          expect(Math.abs(size.w / size.h - cW / cH) / (cW / cH), `${device} ${size.label} aspect`).toBeLessThan(0.04);
        }
      }
    }
  });

  it("pairs each split-orientation device with a partner that points back at it", () => {
    for (const device of ALL_DEVICES) {
      const pair = DEVICES[device].orientations;
      if (!pair) continue;
      expect([pair.portrait, pair.landscape]).toContain(device);
      expect(DEVICES[pair.portrait].orientations).toEqual(pair);
      expect(DEVICES[pair.landscape].orientations).toEqual(pair);
      expect(orientationOf(pair.landscape, "portrait")).toBe("landscape");
      expect(deviceForOrientation(device, "landscape")).toBe(pair.landscape);
    }
  });

  it("only offers landscape where the device has one", () => {
    expect(validOrientation("iphone", "landscape")).toBe("portrait");
    expect(validOrientation("android-10", "landscape")).toBe("landscape");
    expect(validOrientation("duo-inner-landscape", "portrait")).toBe("landscape");
    expect(supportsLandscape("mac")).toBe(false);
  });

  it("ships a starter deck for every device", () => {
    for (const device of ALL_DEVICES) {
      expect(DEFAULT_PROJECT.slidesByDevice[device]?.length, device).toBeGreaterThan(0);
    }
  });
});

describe("centredCrop", () => {
  it("cuts the largest centred box of the given aspect", () => {
    expect(centredCrop(1000, 500, 1)).toEqual({ x: 250, y: 0, w: 500, h: 500 });
    expect(centredCrop(1000, 500, 4)).toEqual({ x: 0, y: 125, w: 1000, h: 250 });
  });
});
