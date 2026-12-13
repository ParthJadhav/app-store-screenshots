import { describe, expect, it } from "vitest";
import { SHEET_PEEK, settleSheet, sheetHeights, stepSheet } from "@/lib/sheet";

describe("sheetHeights", () => {
  it("leaves most of a phone's screen to the canvas at the middle stop", () => {
    expect(sheetHeights(795)).toEqual({ peek: SHEET_PEEK, half: 318, full: 787 });
  });

  it("keeps the middle stop usable on a short screen without passing the top one", () => {
    expect(sheetHeights(430)).toEqual({ peek: SHEET_PEEK, half: 200, full: 422 });
    expect(sheetHeights(180)).toEqual({ peek: SHEET_PEEK, half: 172, full: 172 });
  });

  it("never rests below its handle, even before the area is measured", () => {
    expect(sheetHeights(0)).toEqual({ peek: SHEET_PEEK, half: SHEET_PEEK, full: SHEET_PEEK });
  });
});

describe("stepSheet", () => {
  it("moves one stop and stays put at either end", () => {
    expect(stepSheet("peek", 1)).toBe("half");
    expect(stepSheet("half", 1)).toBe("full");
    expect(stepSheet("full", 1)).toBe("full");
    expect(stepSheet("half", -1)).toBe("peek");
    expect(stepSheet("peek", -1)).toBe("peek");
  });
});

describe("settleSheet", () => {
  const heights = sheetHeights(795);

  it("comes to rest at the nearest stop", () => {
    expect(settleSheet(64, 20, heights, "peek")).toBe("peek");
    expect(settleSheet(250, 206, heights, "peek")).toBe("half");
    expect(settleSheet(700, 382, heights, "half")).toBe("full");
    expect(settleSheet(60, -727, heights, "full")).toBe("peek");
  });

  it("treats a short flick as a step in its direction", () => {
    expect(settleSheet(120, 76, heights, "peek")).toBe("half");
    expect(settleSheet(heights.half + 40, 40, heights, "half")).toBe("full");
    expect(settleSheet(heights.half - 40, -40, heights, "half")).toBe("peek");
  });

  it("ignores a nudge that barely moved it", () => {
    expect(settleSheet(heights.half + 12, 12, heights, "half")).toBe("half");
    expect(settleSheet(heights.half - 12, -12, heights, "half")).toBe("half");
  });

  it("cannot flick past either end", () => {
    expect(settleSheet(heights.full, 0, heights, "full")).toBe("full");
    expect(settleSheet(SHEET_PEEK, -50, heights, "peek")).toBe("peek");
  });
});
