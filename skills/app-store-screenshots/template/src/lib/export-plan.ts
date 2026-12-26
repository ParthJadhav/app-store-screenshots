// What an export covers: which decks, which of their screens, at which sizes.
import { DEFAULT_PROJECT } from "./defaults";
import { ALL_DEVICES, deckOrientation, getExportSizes, platformOf, type ExportSize } from "./devices";
import { pickText } from "./locale";
import type { Device, ProjectState, Slide } from "./types";
import { sameJson, slugify } from "./utils";

/** The open deck, one screen of it, or every deck in use. */
export type ExportScope = { kind: "deck" } | { kind: "screen"; slideId: string } | { kind: "all" };

// Starter screens get fresh ids every session, so a starter deck that was saved
// and reopened differs from this session's only by its ids.
// Only the identifiers are left out: "id" is also the Indonesian language code,
// a key in every piece of translated copy.
// Removing English hands its copy to another language, which leaves a starter
// deck untouched: compare what the copy says, not the language it is filed under.
const comparable = (slides: Slide[]): unknown =>
  slides.map(({ id: _slide, label, headline, textElements, imageElements, ...content }) => ({
    ...content,
    label: Object.values(label),
    headline: Object.values(headline),
    textElements: textElements?.map(({ id: _text, ...element }) => element),
    imageElements: imageElements?.map(({ id: _image, ...element }) => element),
  }));

/**
 * Every project carries a starter deck for each device. A deck is in use once
 * its content differs from that starter, or while it is the one open.
 */
export function deckInUse(state: ProjectState, device: Device): boolean {
  if (device === state.device) return true;
  return !sameJson(comparable(state.slidesByDevice[device] || []), comparable(DEFAULT_PROJECT.slidesByDevice[device] || []));
}

export type DeckExport = {
  /** The project opened on this deck: its device, in an orientation that device has. */
  project: ProjectState;
  /** Positions, in the deck, of the screens to export. */
  indexes: number[];
  sizes: ExportSize[];
  /** One set of render jobs per group of visually identical languages. */
  groups: string[][];
};

/**
 * The decks `scope` exports, in toolbar order. Empty when there is nothing to
 * export. "All" leaves out untouched starter decks, which would only fill the
 * bundle with demo screens. Android tablets export in the orientation last
 * chosen for them, whichever deck is open.
 */
export function exportPlan(state: ProjectState, scope: ExportScope): DeckExport[] {
  const devices = scope.kind === "all" ? ALL_DEVICES.filter((device) => deckInUse(state, device)) : [state.device];
  const plan: DeckExport[] = [];
  for (const device of devices) {
    const slides = state.slidesByDevice[device] || [];
    const orientation = deckOrientation(state, device);
    const sizes = getExportSizes(device, orientation);
    const indexes =
      scope.kind === "screen"
        ? [slides.findIndex((slide) => slide.id === scope.slideId)].filter((index) => index >= 0)
        : slides.map((_, index) => index);
    if (indexes.length && sizes.length) {
      plan.push({ project: { ...state, device, orientation }, indexes, sizes, groups: renderGroups(slides, state.locales) });
    }
  }
  return plan;
}

/**
 * Locales that draw the same deck can share one render per screen. Compare
 * all screens, even for a single crop: connected layers can cross its edges.
 * A localized capture path always gets a separate render. For fixed paths
 * only the resolved copy varies, including text overlays and fallback text.
 */
function renderGroups(slides: Slide[], locales: string[]): string[][] {
  if (locales.length < 2 || slides.some((slide) =>
    slide.screenshot?.includes("{locale}") || slide.screenshotSecondary?.includes("{locale}")
  )) return locales.map((locale) => [locale]);

  const fields = slides.flatMap((slide) => [
    slide.label, slide.headline, ...(slide.textElements || []).map((element) => element.text),
  ]);
  const groups = new Map<string, string[]>();
  for (const locale of locales) {
    const key = JSON.stringify(fields.map((field) => pickText(field, locale)));
    const group = groups.get(key);
    if (group) group.push(locale);
    else groups.set(key, [locale]);
  }
  return [...groups.values()];
}

/** Number of PNGs a plan produces. */
export function exportCount(plan: DeckExport[], locales: number): number {
  return plan.reduce((total, deck) => total + deck.indexes.length * deck.sizes.length * locales, 0);
}

/** A screen's file name inside the bundle: its position, then its layout. */
export function screenFileName(index: number, layout: string): string {
  return `${String(index + 1).padStart(2, "0")}-${layout}.png`;
}

/** Folder of one deck's PNGs for one size and language. */
export function exportFolder(project: ProjectState, size: { w: number; h: number }, locale: string): string {
  return `${platformOf(project.device)}/${project.device}/${size.w}x${size.h}/${locale}`;
}

/** Name of the downloaded bundle, without its extension. */
export function bundleName(state: ProjectState, scope: ExportScope, plan: DeckExport[], stamp: string): string {
  const app = slugify(state.appName);
  if (scope.kind === "all") return `${app}-all-devices-${stamp}`;
  const deck = `${app}-${platformOf(state.device)}-${state.device}`;
  const screen = scope.kind === "screen" && plan[0] ? `-screen-${String(plan[0].indexes[0] + 1).padStart(2, "0")}` : "";
  return `${deck}${screen}-${stamp}`;
}
