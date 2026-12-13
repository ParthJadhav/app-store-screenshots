import { describe, expect, it } from "vitest";
import { canvasSize } from "@/lib/devices";
import { copyElement, duplicateElement, isCopyable, parseElement, pasteElement, serializeElement, topZ } from "@/lib/element-edits";
import { toImageElementId, toTextElementId } from "@/lib/elements";
import type { Slide } from "@/lib/types";

const slide = (extra: Partial<Slide> = {}): Slide => ({
  id: "s1",
  layout: "hero",
  label: { en: "LABEL" },
  headline: { en: "Headline" },
  screenshot: "",
  ...extra,
});
const text = { id: "t1", text: { en: "Hello", de: "Hallo" }, transform: { x: 100, y: 200, width: 400, height: 120, rotation: 12, zIndex: 7 }, fontSize: 80, align: "left" as const };
const image = { id: "i1", src: "/screenshots/logo.png", transform: { x: 50, y: 60, width: 300, height: 300, zIndex: 8 }, fit: "contain" as const, fade: { edge: "top" as const, amount: 40 } };

describe("copying overlays", () => {
  it("only overlays can be copied", () => {
    expect(isCopyable(toTextElementId("t1"))).toBe(true);
    expect(isCopyable(toImageElementId("i1"))).toBe(true);
    expect(isCopyable("caption")).toBe(false);
    expect(isCopyable(null)).toBe(false);
    expect(copyElement(slide({ textElements: [text] }), "device", "iphone", "portrait")).toBeNull();
    expect(copyElement(slide(), toTextElementId("gone"), "iphone", "portrait")).toBeNull();
  });

  it("a duplicate steps aside, lands on top and leaves the original alone", () => {
    const source = slide({ textElements: [text] });
    const result = duplicateElement(source, toTextElementId("t1"), "iphone", "portrait")!;
    const [original, copy] = result.patch.textElements!;
    expect(original).toBe(text);
    expect(copy.id).not.toBe("t1");
    expect(result.id).toBe(toTextElementId(copy.id));
    expect(copy.text).toEqual(text.text);
    expect(copy.text).not.toBe(text.text);
    expect(copy.transform.x).toBeGreaterThan(text.transform.x);
    expect(copy.transform.y).toBeGreaterThan(text.transform.y);
    expect(copy.transform.width).toBe(400);
    expect(copy.transform.rotation).toBe(12);
    expect(copy.transform.zIndex).toBe(topZ(source, "iphone", "portrait"));
    expect(copy.fontSize).toBe(80);
  });

  it("pasting twice never stacks two copies on the same spot", () => {
    const source = slide({ imageElements: [image] });
    const first = duplicateElement(source, toImageElementId("i1"), "iphone", "portrait")!;
    const second = duplicateElement({ ...source, ...first.patch }, toImageElementId("i1"), "iphone", "portrait")!;
    const xs = second.patch.imageElements!.map((element) => element.transform.x);
    expect(new Set(xs).size).toBe(3);
  });

  it("a paste onto another screen keeps the element where it was", () => {
    const copied = copyElement(slide({ textElements: [text] }), toTextElementId("t1"), "iphone", "portrait")!;
    const { patch } = pasteElement(slide({ id: "s2" }), copied, "iphone", "portrait");
    expect(patch.textElements![0].transform).toMatchObject({ x: 100, y: 200, width: 400, height: 120 });
  });

  it("a paste onto a canvas of another size scales the element and keeps its relative position", () => {
    const from = canvasSize("iphone", "portrait");
    const to = canvasSize("watchos", "portrait");
    const copied = copyElement(slide({ textElements: [text] }), toTextElementId("t1"), "iphone", "portrait")!;
    const pasted = pasteElement(slide(), copied, "watchos", "portrait").patch.textElements![0];
    const scale = Math.min(to.cW / from.cW, to.cH / from.cH);
    expect(pasted.transform.width).toBeCloseTo(400 * scale);
    expect((pasted.transform.x + pasted.transform.width / 2) / to.cW).toBeCloseTo((100 + 200) / from.cW);
    expect(pasted.fontSize).toBe(Math.round(80 * scale));
    expect(pasted.transform.x + pasted.transform.width).toBeLessThanOrEqual(to.cW);
  });
});

describe("the clipboard format", () => {
  it("round-trips text and image overlays", () => {
    for (const [id, source] of [[toTextElementId("t1"), slide({ textElements: [text] })], [toImageElementId("i1"), slide({ imageElements: [image] })]] as const) {
      const copied = copyElement(source, id, "iphone", "portrait")!;
      const parsed = parseElement(serializeElement(copied))!;
      expect(parsed.kind).toBe(copied.kind);
      expect(parsed.canvas).toEqual(copied.canvas);
      expect({ ...parsed.element, id: copied.element.id }).toEqual(copied.element);
    }
  });

  it("drops fields it does not know", () => {
    const copied = copyElement(slide({ textElements: [text] }), toTextElementId("t1"), "iphone", "portrait")!;
    const raw = JSON.parse(serializeElement(copied));
    raw.element.onload = "alert(1)";
    raw.extra = true;
    const parsed = parseElement(JSON.stringify(raw))!;
    expect(Object.keys(parsed)).toEqual(["kind", "canvas", "element"]);
    expect(parsed.element).not.toHaveProperty("onload");
  });

  it.each([
    ["not json", "{"],
    ["plain text", JSON.stringify("hello")],
    ["an unknown kind", JSON.stringify({ kind: "device", element: { transform: text.transform }, canvas: { cW: 10, cH: 10 } })],
    ["a missing canvas", JSON.stringify({ kind: "text", element: text })],
    ["a zero-sized canvas", JSON.stringify({ kind: "text", element: text, canvas: { cW: 0, cH: 10 } })],
    ["a transform that isn't numbers", JSON.stringify({ kind: "text", element: { ...text, transform: { ...text.transform, x: "1" } }, canvas: { cW: 10, cH: 10 } })],
    ["an empty frame", JSON.stringify({ kind: "image", element: { ...image, transform: { ...image.transform, width: 0 } }, canvas: { cW: 10, cH: 10 } })],
    ["copy that isn't text", JSON.stringify({ kind: "text", element: { ...text, text: { en: 5 } }, canvas: { cW: 10, cH: 10 } })],
    ["an image without a source", JSON.stringify({ kind: "image", element: { ...image, src: undefined }, canvas: { cW: 10, cH: 10 } })],
    ["an unknown fade edge", JSON.stringify({ kind: "image", element: { ...image, fade: { edge: "middle", amount: 5 } }, canvas: { cW: 10, cH: 10 } })],
  ])("refuses %s", (_name, raw) => {
    expect(parseElement(raw)).toBeNull();
  });
});
