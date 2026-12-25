import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { deckAssetPaths, preloadPaths } from "@/lib/export-assets";
import type { ProjectState, Slide } from "@/lib/types";

const slide = (id: string, extra: Partial<Slide> = {}): Slide => ({ id, layout: "no-device", label: {}, headline: { en: id }, screenshot: "", ...extra });
const logo = { id: "logo", src: "/logo.png", transform: { x: 0, y: 0, width: 100, height: 100 } };
const project = (connectedCanvas: boolean): ProjectState => ({
  ...DEFAULT_PROJECT,
  device: "android",
  orientation: "portrait",
  locales: ["en", "de"],
  connectedCanvas,
  slidesByDevice: {
    ...DEFAULT_PROJECT.slidesByDevice,
    android: [slide("plain"), slide("framed", { layout: "hero", screenshot: "/shots/{locale}/two.png" }), slide("badge", { imageElements: [logo] })],
  },
});

describe("preloadPaths", () => {
  it("loads just the open deck and locale, while export still includes every locale", () => {
    const state = project(true);
    state.locale = "de";
    state.slidesByDevice.iphone = [slide("another", { layout: "hero", screenshot: "/other.png" })];
    expect(preloadPaths(state)).toEqual(["/logo.png", "/shots/de/two.png"]);
    expect(deckAssetPaths(state, "android")).toContain("/shots/en/two.png");
    expect(preloadPaths({ ...state, locale: "en" })).toEqual(["/logo.png", "/shots/en/two.png"]);
    expect(preloadPaths({ ...state, device: "iphone" })).toContain("/other.png");
  });
});

describe("deckAssetPaths", () => {
  it("lists every screen's captures in each language, its overlays and the frames it draws", () => {
    const paths = deckAssetPaths(project(true), "android");
    expect(paths).toEqual(expect.arrayContaining(["/shots/en/two.png", "/shots/de/two.png", "/logo.png"]));
  });

  it("an isolated screen needs only its own images", () => {
    const isolated = project(false);
    expect(deckAssetPaths(isolated, "android", [0])).toEqual([]);
    expect(deckAssetPaths(isolated, "android", [2])).toEqual(["/logo.png"]);
    expect(deckAssetPaths(isolated, "android", [1])).toEqual(expect.arrayContaining(["/shots/en/two.png", "/shots/de/two.png"]));
    expect(deckAssetPaths(isolated, "android", [1])).not.toContain("/logo.png");
  });

  it("on a connected canvas a neighbour's elements can reach the screen, so the whole deck counts", () => {
    const connected = project(true);
    expect(deckAssetPaths(connected, "android", [0])).toEqual(deckAssetPaths(connected, "android"));
  });
});
