import { describe, expect, it } from "vitest";
import { sameJson } from "@/lib/utils";

describe("sameJson", () => {
  it("ignores key order at every depth", () => {
    expect(sameJson({ a: 1, b: { c: [1, { d: 2, e: 3 }] } }, { b: { c: [1, { e: 3, d: 2 }] }, a: 1 })).toBe(true);
  });

  it("treats an undefined property as absent, as JSON does", () => {
    expect(sameJson({ a: 1, scene: undefined }, { a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 1, scene: undefined })).toBe(true);
  });

  it.each([
    ["a changed value", { a: 1 }, { a: 2 }],
    ["an extra key", { a: 1 }, { a: 1, b: null }],
    ["a missing key", { a: 1, b: 0 }, { a: 1 }],
    ["a reordered list", [1, 2], [2, 1]],
    ["a longer list", [1], [1, 1]],
    ["a list against an object", [], {}],
    ["null against an object", null, {}],
    ["a number against its text", 1, "1"],
  ])("tells %s apart", (_name, a, b) => {
    expect(sameJson(a, b)).toBe(false);
    expect(sameJson(b, a)).toBe(false);
  });
});
