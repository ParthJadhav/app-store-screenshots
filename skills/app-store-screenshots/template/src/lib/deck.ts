// Edits to a deck, as pure project → project functions. The editor
// passes them to useProject's setState, which records undo history.
import { isDuoDevice } from "./devices";
import { elementRects, getElementTransform } from "./layouts";
import { nid } from "./defaults";
import { imageElementKey, isBuiltInElementId, isImageElementId, isTextElementId, textElementKey } from "./elements";
import { pickText } from "./locale";
import type { Device, ElementId, ElementTransform, ImageElement, LocalizedText, Orientation, ProjectState, Slide } from "./types";

/**
 * Local edits share the untouched slides between snapshots. Follow one edit or
 * one contiguous insertion/removal (including a bulk import). Reordering,
 * replacing a whole deck and project settings should keep the user's place.
 */
export function historyScreen(before: Slide[], after: Slide[]): { id: string | null } | null {
  if (before === after) return null;
  const common = Math.min(before.length, after.length);
  let index = 0;
  while (index < common && before[index] === after[index]) index++;
  if (before.length === after.length) {
    if (index === common || before[index].id !== after[index].id) return null;
    for (let i = index + 1; i < common; i++) if (before[i] !== after[i]) return null;
    return { id: after[index].id };
  }

  // The rest must be the same screens shifted by the size of the batch.
  for (let i = 1; i <= common - index; i++) {
    if (before.at(-i) !== after.at(-i)) return null;
  }
  return { id: (after[index] ?? after.at(-1))?.id ?? null };
}

/** Replace one deck's screens. */
export function updateDeck(state: ProjectState, device: Device, update: (slides: Slide[]) => Slide[]): ProjectState {
  return {
    ...state,
    slidesByDevice: { ...state.slidesByDevice, [device]: update(state.slidesByDevice[device] || []) },
  };
}

/** Merge `update(slide)` into one screen of the open deck. */
export function updateSlide(state: ProjectState, id: string, update: (slide: Slide) => Partial<Slide>): ProjectState {
  return updateDeck(state, state.device, (slides) =>
    slides.map((slide) => (slide.id === id ? { ...slide, ...update(slide) } : slide)),
  );
}

/** A screen with one element moved, resized, rotated or restacked. */
export function withElementTransform(slide: Slide, id: ElementId, transform: ElementTransform): Slide {
  if (isTextElementId(id)) {
    const key = textElementKey(id);
    return {
      ...slide,
      textElements: (slide.textElements || []).map((element) => (element.id === key ? { ...element, transform } : element)),
    };
  }
  if (isImageElementId(id)) {
    const key = imageElementKey(id);
    return {
      ...slide,
      imageElements: (slide.imageElements || []).map((element) => (element.id === key ? { ...element, transform } : element)),
    };
  }
  if (!isBuiltInElementId(id)) return slide;
  return { ...slide, transforms: { ...(slide.transforms || {}), [id]: transform } };
}

/** A deep copy of a screen with fresh ids for it and its elements. */
export function copySlide(slide: Slide): Slide {
  return {
    ...slide,
    id: nid(),
    label: { ...slide.label },
    headline: { ...slide.headline },
    transforms: slide.transforms
      ? Object.fromEntries(Object.entries(slide.transforms).map(([key, value]) => [key, { ...value }]))
      : undefined,
    textElements: slide.textElements?.map((element) => ({
      ...element,
      id: nid(),
      text: { ...element.text },
      transform: { ...element.transform },
    })),
    imageElements: slide.imageElements?.map((element): ImageElement => ({
      ...element,
      id: nid(),
      transform: { ...element.transform },
    })),
  };
}

/** Remove one visible layer. Keep the primary capture available for Add device. */
export function withoutElement(slide: Slide, id: ElementId, device: Device, orientation: Orientation): Partial<Slide> {
  if (isTextElementId(id)) return { textElements: slide.textElements?.filter(el => el.id !== textElementKey(id)) };
  if (isImageElementId(id)) return { imageElements: slide.imageElements?.filter(el => el.id !== imageElementKey(id)) };
  const transforms = { ...slide.transforms };
  const layoutZ = { ...slide.layoutZ };
  delete layoutZ[id];
  if (id === "callout") {
    delete transforms.callout;
    return { callout: undefined, transforms, layoutZ };
  }
  const drawn = elementRects(slide, device, orientation);
  if (id === "caption" || !drawn[id]) return {};
  delete transforms[id];
  if (id === "deviceSecondary" && drawn.device) {
    return { layout: "hero", screenshotSecondary: undefined, transforms, layoutZ };
  }

  // The magnifier belongs to the removed primary capture.
  delete transforms.callout;
  delete layoutZ.callout;
  const cleared = { callout: undefined, transforms, layoutZ, screenshotSecondary: undefined };
  if (id === "device" && drawn.deviceSecondary) {
    if (isDuoDevice(device)) {
      // The companion has a different bezel and capture. Keep it in place
      // as a manually positioned layer, without moving the caption over it.
      transforms.deviceSecondary = getElementTransform(slide, device, orientation, "deviceSecondary");
      transforms.caption = getElementTransform(slide, device, orientation, "caption");
      return { layout: "no-device", callout: undefined, transforms, layoutZ };
    }
    if (transforms.deviceSecondary) transforms.device = transforms.deviceSecondary;
    if (layoutZ.deviceSecondary !== undefined) layoutZ.device = layoutZ.deviceSecondary;
    delete layoutZ.deviceSecondary;
    delete transforms.deviceSecondary;
    return { ...cleared, layout: "hero", screenshot: slide.screenshotSecondary || slide.screenshot };
  }
  return { ...cleared, layout: "no-device" };
}

/** The project with `code` added to its languages and opened for editing. */
export function withLocale(state: ProjectState, code: string): ProjectState {
  if (state.locales.some((locale) => locale.toLowerCase() === code.toLowerCase())) return state;
  return { ...state, locales: [...state.locales, code], locale: code };
}

/**
 * The project without the language `code` and without its copy. Copy that
 * existed only in that language moves to the first remaining one, so no
 * screen goes blank. A project keeps at least one language.
 */
export function withoutLocale(state: ProjectState, code: string): ProjectState {
  if (!state.locales.includes(code) || state.locales.length < 2) return state;
  const locales = state.locales.filter((locale) => locale !== code);
  const heir = locales[0];
  const strip = (field: LocalizedText): LocalizedText => {
    if (!(code in field)) return field;
    const { [code]: removed, ...rest } = field;
    return removed && !pickText(rest, heir) ? { ...rest, [heir]: removed } : rest;
  };
  const slidesByDevice = Object.fromEntries(
    Object.entries(state.slidesByDevice).map(([device, slides]) => [
      device,
      slides.map((slide): Slide => ({
        ...slide,
        label: strip(slide.label),
        headline: strip(slide.headline),
        textElements: slide.textElements?.map((element) => ({ ...element, text: strip(element.text) })),
      })),
    ]),
  ) as ProjectState["slidesByDevice"];
  return { ...state, locales, locale: state.locale === code ? heir : state.locale, slidesByDevice };
}
