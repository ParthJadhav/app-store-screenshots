// Copying, pasting and duplicating the text and image overlays on a screen.
// Pure: the editor wires these to the clipboard, the keyboard and the inspector.
import { nid } from "./defaults";
import { canvasSize } from "./devices";
import { imageElementKey, isImageElementId, isTextElementId, textElementKey, toImageElementId, toTextElementId } from "./elements";
import { elementRects, elementZ } from "./layouts";
import { clampRect, type PlacementBounds } from "./placement";
import { assetUrl, UPLOADED_ASSETS, UPLOAD_ERRORS } from "./uploaded-assets";
import { isRecord } from "./utils";
import type { BuiltInElementId, Device, ElementId, ElementTransform, ImageElement, Orientation, ProjectState, Slide, TextElement } from "./types";

type Canvas = { cW: number; cH: number };

/** The bounds for an element on the open deck's screen at `index`. */
export function placementBounds(state: ProjectState, index: number, allowOverflow: boolean): PlacementBounds {
  const { cW, cH } = canvasSize(state.device, state.orientation);
  const screens = (state.slidesByDevice[state.device] || []).length;
  return state.connectedCanvas
    ? { width: cW * Math.max(1, screens), height: cH, offsetX: Math.max(0, index) * cW, allowOverflow }
    : { width: cW, height: cH, offsetX: 0, allowOverflow };
}

/** An overlay lifted off a screen, with the canvas it was placed on so it can be fitted to another. */
export type CopiedElement =
  | { kind: "text"; element: TextElement; canvas: Canvas }
  | { kind: "image"; element: ImageElement; canvas: Canvas; upload?: true };

/** Clipboard format for a copied overlay. Other apps get the plain text beside it. */
export const ELEMENT_CLIPBOARD_TYPE = "application/x-app-store-screenshots-element";

/** Canvas paint order breaks ties between elements with the same z-index. */
export function presentElements(slide: Slide, device: Device, orientation: Orientation): ElementId[] {
  const rects = elementRects(slide, device, orientation);
  const builtIns: BuiltInElementId[] = ["deviceSecondary", "device", "caption", "callout"];
  const present: ElementId[] = builtIns.filter((id) => rects[id]);
  for (const element of slide.imageElements || []) present.push(toImageElementId(element.id));
  for (const element of slide.textElements || []) present.push(toTextElementId(element.id));
  return present;
}

/** Reorder one layer without taking ownership of any layout-managed geometry. */
export function restack(
  slide: Slide, device: Device, orientation: Orientation, id: ElementId, direction: "front" | "back" | "up" | "down",
): Partial<Slide> | null {
  const stack = presentElements(slide, device, orientation).sort((a, b) => elementZ(slide, a) - elementZ(slide, b));
  const from = stack.indexOf(id);
  const to = { front: stack.length - 1, back: 0, up: from + 1, down: from - 1 }[direction];
  if (from < 0 || to < 0 || to >= stack.length || from === to) return null;
  stack.splice(from, 1);
  stack.splice(to, 0, id);
  const ranks = new Map(stack.map((key, index) => [key, index + 1]));
  const transforms = { ...slide.transforms };
  const layoutZ = { ...slide.layoutZ };
  for (const [key, zIndex] of ranks) {
    if (isTextElementId(key) || isImageElementId(key)) continue;
    const placed = transforms[key];
    if (placed) {
      transforms[key] = { ...placed, zIndex };
      delete layoutZ[key];
    } else {
      layoutZ[key] = zIndex;
    }
  }
  return {
    layoutZ,
    transforms: Object.keys(transforms).length ? transforms : undefined,
    textElements: slide.textElements?.map((el) => ({
      ...el, transform: { ...el.transform, zIndex: ranks.get(toTextElementId(el.id)) },
    })),
    imageElements: slide.imageElements?.map((el) => ({
      ...el, transform: { ...el.transform, zIndex: ranks.get(toImageElementId(el.id)) },
    })),
  };
}

/** The layer a new element takes so it lands above everything already on the screen. */
export function topZ(slide: Slide, device: Device, orientation: Orientation): number {
  return Math.max(5, ...presentElements(slide, device, orientation).map((id) => elementZ(slide, id))) + 1;
}

/** Whether `id` is an overlay, which can be copied; the layout's own elements exist once per screen. */
export function isCopyable(id: ElementId | null | undefined): id is ElementId {
  return isTextElementId(id) || isImageElementId(id);
}

export function copyElement(slide: Slide, id: ElementId, device: Device, orientation: Orientation): CopiedElement | null {
  const canvas = canvasSize(device, orientation);
  if (isTextElementId(id)) {
    const element = slide.textElements?.find((item) => item.id === textElementKey(id));
    return element ? { kind: "text", element, canvas } : null;
  }
  if (isImageElementId(id)) {
    const element = slide.imageElements?.find((item) => item.id === imageElementKey(id));
    return element ? { kind: "image", element, canvas } : null;
  }
  return null;
}

/**
 * `copied` added to `slide` as a new top-most element. On a canvas of another
 * size it keeps its relative position and scales with the canvas; where it
 * would land exactly on an element that is already there, it steps aside.
 * It is kept within `within`, which defaults to the element's own screen.
 */
export function pasteElement(
  slide: Slide,
  copied: CopiedElement,
  device: Device,
  orientation: Orientation,
  within?: PlacementBounds,
): { patch: Partial<Slide>; id: ElementId } {
  const { cW, cH } = canvasSize(device, orientation);
  const bounds = within ?? { width: cW, height: cH, offsetX: 0, allowOverflow: true };
  const from = copied.canvas;
  const scale = Math.min(cW / from.cW, cH / from.cH);
  const source = copied.element.transform;
  const width = source.width * scale;
  const height = source.height * scale;
  let x = ((source.x + source.width / 2) / from.cW) * cW - width / 2;
  let y = ((source.y + source.height / 2) / from.cH) * cH - height / 2;

  const taken = [...(slide.textElements || []), ...(slide.imageElements || [])].map((element) => element.transform);
  const step = Math.max(8, Math.round(cW * 0.03));
  for (let tries = 0; tries < 20 && taken.some((t) => Math.abs(t.x - x) < 1 && Math.abs(t.y - y) < 1); tries++) {
    x += step;
    y += step;
  }

  // Clamp where the canvas draws it, so an overlay resting on a neighbouring
  // screen of a connected canvas gets its copy beside it, not pulled back.
  const placed = clampRect({ x: x + bounds.offsetX, y, width, height }, bounds.width, bounds.height, bounds.allowOverflow);
  const transform: ElementTransform = {
    ...placed,
    x: placed.x - bounds.offsetX,
    rotation: source.rotation ?? 0,
    zIndex: topZ(slide, device, orientation),
  };
  const id = nid();
  if (copied.kind === "text") {
    const { fontSize } = copied.element;
    const element: TextElement = {
      ...copied.element,
      id,
      text: { ...copied.element.text },
      transform,
      fontSize: typeof fontSize === "number" ? Math.max(1, Math.round(fontSize * scale)) : undefined,
    };
    return { patch: { textElements: [...(slide.textElements || []), element] }, id: toTextElementId(id) };
  }
  const element: ImageElement = { ...copied.element, id, transform, fade: copied.element.fade && { ...copied.element.fade } };
  return { patch: { imageElements: [...(slide.imageElements || []), element] }, id: toImageElementId(id) };
}

/** A copy of one overlay on the same screen, or null when `id` isn't one. */
export function duplicateElement(slide: Slide, id: ElementId, device: Device, orientation: Orientation, within?: PlacementBounds) {
  const copied = copyElement(slide, id, device, orientation);
  return copied ? pasteElement(slide, copied, device, orientation, within) : null;
}

const imageHeader = /^data:(image\/(?:png|jpeg));base64,/;

export function serializeElement(copied: CopiedElement, resolveImage?: (src: string) => string): string {
  if (copied.kind === "image" && copied.element.src.startsWith(assetUrl("image", ""))) {
    const src = resolveImage?.(copied.element.src);
    if (!src || !imageHeader.test(src)) return "";
    // Only project uploads need a new file on paste. Legacy inline images stay inline.
    return JSON.stringify({ ...copied, upload: true, element: { ...copied.element, src } });
  }
  return JSON.stringify(copied);
}

// Bound the clipboard payload before allocating decoded bytes. importImage
// checks the exact file size and pixel count just as for a native file paste.
export function clipboardImageFile(src: string): File {
  const header = imageHeader.exec(src);
  if (!header) throw new Error(UPLOAD_ERRORS.imageCorrupt);
  const data = src.slice(header[0].length);
  if (data.length > Math.ceil(UPLOADED_ASSETS.image.maxBytes / 3) * 4) throw new Error(UPLOAD_ERRORS.imageTooLarge);
  if (!data || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error(UPLOAD_ERRORS.imageCorrupt);
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
  return new File([bytes], "clipboard", { type: header[1] });
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const optional = <T,>(value: unknown, valid: (v: unknown) => v is T): value is T | undefined => value === undefined || valid(value);
const oneOf = <T extends string>(...values: T[]) => (value: unknown): value is T => (values as unknown[]).includes(value);
const shortText = (value: unknown): value is string => typeof value === "string" && value.length <= 64;

function parseTransform(value: unknown): ElementTransform | null {
  if (!isRecord(value)) return null;
  const { x, y, width, height, rotation, zIndex } = value;
  if (!finite(x) || !finite(y) || !positive(width) || !positive(height)) return null;
  if (!optional(rotation, finite) || !optional(zIndex, finite)) return null;
  return { x, y, width, height, rotation, zIndex };
}

/**
 * Reads what `serializeElement` wrote. Clipboard contents can come from
 * anywhere, so anything that isn't exactly an overlay is refused and only the
 * known fields are kept.
 */
export function parseElement(raw: string): CopiedElement | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || !isRecord(data.element) || !isRecord(data.canvas)) return null;
  const { cW, cH } = data.canvas;
  const transform = parseTransform(data.element.transform);
  if (!positive(cW) || !positive(cH) || !transform) return null;
  const canvas = { cW, cH };
  const source = data.element;

  if (data.kind === "text") {
    const { text, fontSize, fontWeight, color, align } = source;
    if (!isRecord(text) || !Object.values(text).every((value) => typeof value === "string")) return null;
    if (!optional(fontSize, positive) || !optional(fontWeight, positive) || !optional(color, shortText)) return null;
    if (!optional(align, oneOf("left", "center", "right"))) return null;
    return { kind: "text", canvas, element: { id: "", text: text as Record<string, string>, transform, fontSize, fontWeight, color, align } };
  }
  if (data.kind === "image") {
    const { src, fit, fade } = source;
    if (typeof src !== "string" || !optional(fit, oneOf("cover", "contain"))) return null;
    let cleanFade: ImageElement["fade"];
    if (fade !== undefined) {
      if (!isRecord(fade) || !oneOf("top", "bottom", "left", "right")(fade.edge) || !finite(fade.amount)) return null;
      cleanFade = { edge: fade.edge, amount: Math.max(1, Math.min(100, fade.amount)) };
    }
    return { kind: "image", canvas, upload: data.upload === true ? true : undefined, element: { id: "", src, transform, fit, fade: cleanFade } };
  }
  return null;
}
