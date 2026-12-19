import { describe, expect, it } from "vitest";
import { canvasSize } from "@/lib/devices";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { copyElement, duplicateElement, isCopyable, parseElement, pasteElement, placementBounds, restack, serializeElement, topZ } from "@/lib/element-edits";
import { toImageElementId, toTextElementId } from "@/lib/elements";
import { elementRects, elementZ, getElementTransform } from "@/lib/layouts";
import { normalizeProject } from "@/lib/project-schema";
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

  it("on a connected canvas a duplicate stays beside an overlay that rests on the next screen", () => {
    const { cW, cH } = canvasSize("iphone", "portrait");
    // 400px wide at x=1420: wholly on the second screen, though it belongs to the first.
    const resting = { ...image, transform: { x: cW + 100, y: 60, width: 400, height: 300, zIndex: 8 } };
    const source = slide({ imageElements: [resting] });
    const state = { ...DEFAULT_PROJECT, device: "iphone" as const, orientation: "portrait" as const, slidesByDevice: { ...DEFAULT_PROJECT.slidesByDevice, iphone: [source, slide({ id: "s2" }), slide({ id: "s3" })] } };
    const step = Math.round(cW * 0.03);

    const connected = placementBounds({ ...state, connectedCanvas: true }, 0, true);
    expect(connected).toEqual({ width: cW * 3, height: cH, offsetX: 0, allowOverflow: true });
    const copy = duplicateElement(source, toImageElementId("i1"), "iphone", "portrait", connected)!.patch.imageElements![1];
    expect(copy.transform).toMatchObject({ x: cW + 100 + step, y: 60 + step, width: 400, height: 300 });

    // From the last screen the strip ends at that screen's right edge.
    const last = placementBounds({ ...state, connectedCanvas: true }, 2, true);
    expect(last.offsetX).toBe(cW * 2);
    const atEnd = duplicateElement(source, toImageElementId("i1"), "iphone", "portrait", last)!.patch.imageElements![1];
    expect(atEnd.transform.x).toBe(cW - 40);

    // Isolated screens clip their overlays, so the copy is brought fully inside its own screen.
    const isolated = placementBounds({ ...state, connectedCanvas: false }, 0, false);
    expect(isolated).toEqual({ width: cW, height: cH, offsetX: 0, allowOverflow: false });
    const inside = duplicateElement(source, toImageElementId("i1"), "iphone", "portrait", isolated)!.patch.imageElements![1];
    expect(inside.transform).toMatchObject({ x: cW - 400, width: 400 });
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

describe("layer order", () => {
  it("persists order without pinning the device or caption to the portrait layout", () => {
    const original = slide({ imageElements: [image] });
    const patch = restack(original, "iphone", "portrait", "image:i1", "back")!;
    const saved = normalizeProject({ ...DEFAULT_PROJECT, slidesByDevice: { ...DEFAULT_PROJECT.slidesByDevice, iphone: [{ ...original, ...patch }] } });
    const next = saved.slidesByDevice.iphone[0];
    expect(next.transforms).toBeUndefined();
    expect(elementZ(next, "image:i1")).toBeLessThan(elementZ(next, "device"));
    expect(elementZ(next, "device")).toBeLessThan(elementZ(next, "caption"));
    expect(elementRects(next, "iphone", "landscape")).toEqual(elementRects(original, "iphone", "landscape"));
    expect(getElementTransform(next, "iphone", "landscape", "device")?.zIndex).toBe(elementZ(next, "device"));
    expect(restack(next, "iphone", "portrait", "image:i1", "down")).toBeNull();
    expect(image.transform.zIndex).toBe(8);
  });

  it("uses paint order for ties and moves a placed device by just one layer", () => {
    const placed = { ...text.transform, zIndex: 5 };
    const original = slide({
      transforms: { device: placed },
      layoutZ: { caption: 5 },
      imageElements: [{ ...image, transform: { ...image.transform, zIndex: 5 } }],
      textElements: [{ ...text, transform: { ...text.transform, zIndex: 5 } }],
    });
    expect(restack(original, "iphone", "portrait", "text:t1", "front")).toBeNull();
    const next = { ...original, ...restack(original, "iphone", "portrait", "device", "up") };
    expect(next.transforms?.device).toEqual({ ...placed, zIndex: 2 });
    expect(next.layoutZ).toEqual({ caption: 1 });
    expect(elementZ(next, "image:i1")).toBe(3);
    expect(elementZ(next, "text:t1")).toBe(4);
    expect(original.transforms?.device?.zIndex).toBe(5);
  });
});
