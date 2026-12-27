import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT, starterDecks } from "@/lib/defaults";
import { openDevice, updateSlide, withLocale, withoutElement, withoutLocale } from "@/lib/deck";
import { getExportSizes } from "@/lib/devices";
import { bundleName, exportCount, exportFolder, exportPlan, screenFileName } from "@/lib/export-plan";
import { normalizeProject } from "@/lib/project-schema";
import type { Device, ProjectState, Slide } from "@/lib/types";

const slide = (id: string): Slide => ({ id, layout: "hero", label: {}, headline: { en: id }, screenshot: "" });
const empty = Object.fromEntries(Object.keys(DEFAULT_PROJECT.slidesByDevice).map((device) => [device, []])) as unknown as Record<Device, Slide[]>;
const project = (extra: Partial<ProjectState> = {}): ProjectState => ({
  ...DEFAULT_PROJECT,
  appName: "My App",
  device: "iphone",
  orientation: "portrait",
  slidesByDevice: { ...empty, iphone: [slide("a"), slide("b"), slide("c")], "duo-outer-landscape": [slide("d")], watchos: [slide("w1"), slide("w2")], "android-10": [slide("t")] },
  ...extra,
});

describe("exportPlan", () => {
  it("the open deck is every screen of that deck at each of its sizes", () => {
    const plan = exportPlan(project(), { kind: "deck" });
    expect(plan).toHaveLength(1);
    expect(plan[0].project.device).toBe("iphone");
    expect(plan[0].indexes).toEqual([0, 1, 2]);
    expect(plan[0].sizes).toEqual(getExportSizes("iphone", "portrait"));
  });

  it("one screen keeps its position in the deck", () => {
    const plan = exportPlan(project(), { kind: "screen", slideId: "c" });
    expect(plan.map((deck) => deck.indexes)).toEqual([[2]]);
    expect(exportPlan(project(), { kind: "screen", slideId: "gone" })).toEqual([]);
  });

  it("all devices covers each deck that has screens and skips empty ones", () => {
    const plan = exportPlan(project(), { kind: "all" });
    expect(plan.map((deck) => deck.project.device)).toEqual(["iphone", "duo-outer-landscape", "watchos", "android-10"]);
    expect(plan.map((deck) => deck.indexes.length)).toEqual([3, 1, 2, 1]);
  });

  it("all devices leaves out starter decks nobody has touched, except the one that is open", () => {
    const starter = DEFAULT_PROJECT.slidesByDevice;
    const state = project({ slidesByDevice: { ...starter, watchos: [slide("w")], ipad: [...starter.ipad].reverse() } });
    expect(exportPlan(state, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone", "ipad", "watchos"]);
    expect(exportPlan({ ...state, device: "mac" }, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["ipad", "watchos", "mac"]);
    // A starter deck that has been through a save and reload is still a starter deck.
    const reloaded = JSON.parse(JSON.stringify({ ...state, device: "watchos" })) as ProjectState;
    expect(exportPlan(reloaded, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["ipad", "watchos"]);
  });

  it.each(["text", "image"] as const)("all devices skips the starter iPhone deck after deleting its only %s overlay", (kind) => {
    const android = [{ ...slide("ready"), screenshot: "/screenshots/android.png" }];
    const state = project({ slidesByDevice: { ...DEFAULT_PROJECT.slidesByDevice, android } });
    const { id } = state.slidesByDevice.iphone[0];
    const overlay = { id: "one", transform: { x: 0, y: 0, width: 100, height: 40 } };
    const added = updateSlide(state, id, () => kind === "text"
      ? { textElements: [{ ...overlay, text: { en: "New" } }] }
      : { imageElements: [{ ...overlay, src: "/logo.png" }] });
    const devices = (p: ProjectState) => exportPlan(openDevice(p, "android"), { kind: "all" }).map((deck) => deck.project.device);
    expect(devices(added)).toEqual(["iphone", "android"]);
    const removed = updateSlide(added, id, (s) => withoutElement(s, `${kind}:one`, added.device, added.orientation));
    expect(devices(removed)).toEqual(["android"]);
  });

  it("a starter deck saved in an earlier session, under that session's screen ids, is still untouched", () => {
    // Starter screens get new ids each time the editor starts; the saved file keeps the old ones.
    const saved = JSON.parse(JSON.stringify(DEFAULT_PROJECT)) as ProjectState;
    for (const slides of Object.values(saved.slidesByDevice)) slides.forEach((s, index) => (s.id = `earlier-session-${index}`));
    const reopened = normalizeProject({ ...saved, device: "iphone" });
    expect(exportPlan(reopened, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone"]);
    // Changing a screen's copy, and nothing else, puts its deck in use.
    const mac = reopened.slidesByDevice.mac;
    const edited = { ...reopened, slidesByDevice: { ...reopened.slidesByDevice, mac: [{ ...mac[0], headline: { en: "Ours" } }, ...mac.slice(1)] } };
    expect(exportPlan(edited, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone", "mac"]);
    // "id" is also Indonesian: a deck whose only change is its Indonesian copy is in use.
    const watch = reopened.slidesByDevice.watchos;
    const indonesian = { ...reopened, locales: ["en", "id"], slidesByDevice: { ...reopened.slidesByDevice, watchos: [{ ...watch[0], headline: { ...watch[0].headline, id: "Di pergelangan tangan." } }, ...watch.slice(1)] } };
    expect(exportPlan(indonesian, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone", "watchos"]);
    // Overlays keep their own generated ids out of the comparison too.
    const overlay = { id: "t-one", text: { en: "New" }, transform: { x: 0, y: 0, width: 100, height: 40 } };
    const twin = (id: string) => ({ ...reopened, slidesByDevice: { ...reopened.slidesByDevice, mac: [{ ...mac[0], textElements: [{ ...overlay, id }] }, ...mac.slice(1)] } });
    expect(exportPlan(twin("t-one"), { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone", "mac"]);
  });

  it("starter decks stay untouched when English is swapped for another language", () => {
    const german = withoutLocale(withLocale(project({ slidesByDevice: DEFAULT_PROJECT.slidesByDevice }), "de"), "en");
    expect(exportPlan(german, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone"]);
    // So do decks written in that language from the start, blank fields included.
    const reset = { ...german, slidesByDevice: starterDecks(["de"]) };
    expect(exportPlan(reset, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone"]);
    // Translating one of them puts it in use.
    const [first, ...rest] = german.slidesByDevice.mac;
    const mac = [{ ...first, headline: { de: "Hallo" } }, ...rest];
    const edited = { ...german, slidesByDevice: { ...german.slidesByDevice, mac } };
    expect(exportPlan(edited, { kind: "all" }).map((deck) => deck.project.device)).toEqual(["iphone", "mac"]);
  });

  it("a deck is exported in an orientation its device has", () => {
    const turned = exportPlan(project({ device: "android-10", orientation: "landscape" }), { kind: "all" });
    const byDevice = Object.fromEntries(turned.map((deck) => [deck.project.device, deck]));
    // A tablet deck turns with the project; a Duo deck is fixed to its own orientation.
    expect(byDevice["android-10"].project.orientation).toBe("landscape");
    expect(byDevice["android-10"].sizes).toEqual(getExportSizes("android-10", "landscape"));
    expect(byDevice["duo-outer-landscape"].project.orientation).toBe("landscape");
    expect(byDevice.iphone.project.orientation).toBe("portrait");
    expect(byDevice.watchos.project.orientation).toBe("portrait");
    const upright = exportPlan(project(), { kind: "all" });
    expect(upright.find((deck) => deck.project.device === "android-10")!.project.orientation).toBe("portrait");
    expect(upright.find((deck) => deck.project.device === "duo-outer-landscape")!.project.orientation).toBe("landscape");
  });

  it("all devices exports tablets in the orientation chosen for them, whichever deck is open", () => {
    const tablets = (extra: Partial<ProjectState>) => {
      const state = project(extra);
      state.slidesByDevice = { ...state.slidesByDevice, "android-7": [slide("s")] };
      return exportPlan(state, { kind: "all" })
        .filter((deck) => deck.project.device === "android-7" || deck.project.device === "android-10")
        .map((deck) => [deck.project.device, deck.project.orientation, deck.sizes]);
    };
    const landscape = [
      ["android-7", "landscape", getExportSizes("android-7", "landscape")],
      ["android-10", "landscape", getExportSizes("android-10", "landscape")],
    ];
    const portrait = [
      ["android-7", "portrait", getExportSizes("android-7", "portrait")],
      ["android-10", "portrait", getExportSizes("android-10", "portrait")],
    ];
    expect(tablets({ device: "iphone", orientation: "portrait", tabletOrientation: "landscape" })).toEqual(landscape);
    expect(tablets({ device: "duo-outer-landscape", orientation: "landscape", tabletOrientation: "portrait" })).toEqual(portrait);
    // Never chosen: portrait, even beside an open landscape deck.
    expect(tablets({ device: "duo-outer-landscape", orientation: "landscape" })).toEqual(portrait);
    // While a tablet is open, what it shows is what exports.
    expect(tablets({ device: "android-7", orientation: "landscape", tabletOrientation: "portrait" })).toEqual(landscape);
  });

  it("an empty deck has nothing to export", () => {
    expect(exportPlan(project({ device: "mac" }), { kind: "deck" })).toEqual([]);
    expect(exportPlan(project({ slidesByDevice: empty }), { kind: "all" })).toEqual([]);
  });

  it("counts one PNG per screen, size and language", () => {
    const plan = exportPlan(project(), { kind: "deck" });
    expect(exportCount(plan, 2)).toBe(3 * getExportSizes("iphone", "portrait").length * 2);
  });
});

describe("export names", () => {
  it("files are numbered by position and foldered by platform, device, size and language", () => {
    expect(screenFileName(2, "hero")).toBe("03-hero.png");
    expect(exportFolder(project(), { w: 1320, h: 2868 }, "de")).toBe("ios/iphone/1320x2868/de");
    expect(exportFolder(project({ device: "android" }), { w: 1080, h: 1920 }, "en")).toBe("android/android/1080x1920/en");
  });

  it("the bundle is named after what it holds", () => {
    const state = project();
    const stamp = "20261213-2300";
    expect(bundleName(state, { kind: "deck" }, exportPlan(state, { kind: "deck" }), stamp)).toBe("my-app-ios-iphone-20261213-2300");
    const one = { kind: "screen", slideId: "b" } as const;
    expect(bundleName(state, one, exportPlan(state, one), stamp)).toBe("my-app-ios-iphone-screen-02-20261213-2300");
    expect(bundleName(state, { kind: "all" }, exportPlan(state, { kind: "all" }), stamp)).toBe("my-app-all-devices-20261213-2300");
  });
});

describe("locale render groups", () => {
  const renderGroups = (state: ProjectState) => exportPlan(state, { kind: "deck" })[0].groups;

  it("matches explicit and fallback copy, even for nonadjacent languages", () => {
    const state = project({ locales: ["en", "de", "fr", "es"] });
    state.slidesByDevice.iphone[0].headline = { en: "First", de: "Erste", fr: "First" };
    expect(renderGroups(state)).toEqual([["en", "fr", "es"], ["de"]]);
  });

  it("checks labels and overlays on connected neighbors as well as headlines", () => {
    const state = project({ locales: ["en", "fr", "de"] });
    const neighbor = state.slidesByDevice.iphone[2];
    neighbor.label = { en: "One", fr: "Un" };
    neighbor.textElements = [{
      id: "note", text: { en: "Two", de: "Zwei" },
      transform: { x: 0, y: 0, width: 100, height: 40 },
    }];
    expect(renderGroups(state)).toEqual([["en"], ["fr"], ["de"]]);
  });

  it.each(["screenshot", "screenshotSecondary"] as const)("keeps a localized %s separate", (key) => {
    const state = project({ locales: ["en", "de"] });
    state.slidesByDevice.iphone[1][key] = "/screenshots/{locale}/02.png";
    expect(renderGroups(state)).toEqual([["en"], ["de"]]);
    expect(renderGroups({ ...state, device: "watchos" })).toEqual([["en", "de"]]);
  });
});
