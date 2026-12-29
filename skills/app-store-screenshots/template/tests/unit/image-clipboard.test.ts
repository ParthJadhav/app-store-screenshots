import { expect, it } from "vitest";
import { parseElement, serializeElement, type CopiedElement } from "@/lib/element-edits";
import { img, setImage } from "@/lib/image-cache";

const overlay: CopiedElement = {
  kind: "image",
  canvas: { cW: 1320, cH: 2868 },
  element: {
    id: "logo",
    src: "/screenshots/uploaded/0123456789abcdef.png",
    transform: { x: 50, y: 60, width: 300, height: 300, rotation: 12 },
    fit: "contain",
    fade: { edge: "top", amount: 40 },
  },
};

it("copies the uploaded image bytes and styling without changing the original path", () => {
  const path = overlay.element.src;
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  setImage(path, png);

  const pasted = parseElement(serializeElement(overlay, img));
  expect(pasted).toEqual({ ...overlay, upload: true, element: { ...overlay.element, id: "", src: png } });
  expect(overlay.element.src).toBe(path);
});

it("refuses to copy an unloaded upload so cut can keep the original", () => {
  const element = { ...overlay.element, src: "/screenshots/uploaded/fedcba9876543210.jpg" };
  expect(serializeElement({ ...overlay, element }, img)).toBe("");
});

it("keeps legacy inline images out of the upload path", () => {
  const src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII";
  const inline = { ...overlay, element: { ...overlay.element, src } };
  for (const raw of [JSON.stringify(inline), serializeElement(inline, img)]) {
    expect(parseElement(raw)).toEqual({ ...inline, element: { ...inline.element, id: "" } });
  }
});
