import { describe, expect, it } from "vitest";
import { PROJECT_SCHEMA_VERSION } from "../../src/lib/constants";
import { DEFAULT_PROJECT } from "../../src/lib/defaults";
import { withLocale, withoutLocale } from "../../src/lib/deck";
import { archiveRetiredDecks, normalizeProject, openProject, projectValidationError, withoutStarterDecks } from "../../src/lib/project-schema";
import type { Device, ProjectState, Slide } from "../../src/lib/types";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("projectValidationError", () => {
  it("accepts the default project", () => {
    expect(projectValidationError(clone(DEFAULT_PROJECT))).toBeNull();
  });

  it.each([
    ["no decks", {}, "Project must contain a slidesByDevice object"],
    ["a future schema", { slidesByDevice: {}, schemaVersion: PROJECT_SCHEMA_VERSION + 1 }, "Unsupported project schema version"],
    ["an unknown device", { slidesByDevice: {}, device: "fridge" }, "Unknown project device"],
    ["an unknown deck", { slidesByDevice: { fridge: [] } }, "Unknown deck device: fridge"],
    ["duplicate locales", { slidesByDevice: {}, locales: ["en", "en"] }, "locales must be a list of unique locale codes"],
    ["a path-like locale", { slidesByDevice: {}, locales: ["../en"] }, "locales must be a list of unique locale codes"],
    [
      "duplicate screen ids",
      { slidesByDevice: { iphone: [{ id: "a", layout: "hero" }, { id: "a", layout: "hero" }] } },
      "iphone screens must have unique non-empty ids",
    ],
    ["an unknown layout", { slidesByDevice: { iphone: [{ id: "a", layout: "spiral" }] } }, "iphone: unknown screen layout"],
    [
      "a zero-width transform",
      { slidesByDevice: { iphone: [{ id: "a", layout: "hero", transforms: { device: { x: 0, y: 0, width: 0, height: 10 } } }] } },
      "iphone: invalid element transform",
    ],
    [
      "a non-finite text size",
      { slidesByDevice: { iphone: [{ id: "a", layout: "hero", textElements: [{ id: "t", text: "x", fontSize: -1, transform: { x: 0, y: 0, width: 1, height: 1 } }] }] } },
      "iphone: invalid text element",
    ],
  ])("rejects %s", (_name, project, message) => {
    expect(projectValidationError(project)).toBe(message);
  });

  // Every message the API can answer with, so a rewrite of the validator
  // cannot quietly change what a script or the editor is told.
  const t = { x: 0, y: 0, width: 10, height: 10 };
  const screen = (extra: object) => ({ slidesByDevice: { iphone: [{ id: "a", layout: "hero", ...extra }] } });
  it.each([
    ["null", null, "Project must contain a slidesByDevice object"],
    ["a list", [], "Project must contain a slidesByDevice object"],
    ["decks as a list", { slidesByDevice: [] }, "Project must contain a slidesByDevice object"],
    ["schema version 0", { slidesByDevice: {}, schemaVersion: 0 }, "Unsupported project schema version"],
    ["a fractional schema version", { slidesByDevice: {}, schemaVersion: 1.5 }, "Unsupported project schema version"],
    ["a text schema version", { slidesByDevice: {}, schemaVersion: "2" }, "Unsupported project schema version"],
    ["connectedCanvas as text", { slidesByDevice: {}, connectedCanvas: "false" }, "connectedCanvas must be a boolean"],
    ["a numeric app name", { slidesByDevice: {}, appName: 1 }, "appName must be a string"],
    ["a numeric theme", { slidesByDevice: {}, themeId: 1 }, "themeId must be a string"],
    ["a numeric locale", { slidesByDevice: {}, locale: 1 }, "locale must be a string"],
    ["an app icon object", { slidesByDevice: {}, appIcon: {} }, "appIcon must be a string"],
    ["a null app name", { slidesByDevice: {}, appName: null }, "appName must be a string"],
    ["an unknown orientation", { slidesByDevice: {}, orientation: "diagonal" }, "Unknown project orientation"],
    ["an unknown tablet orientation", { slidesByDevice: {}, tabletOrientation: "diagonal" }, "Unknown tablet orientation"],
    ["a null tablet orientation", { slidesByDevice: {}, tabletOrientation: null }, "Unknown tablet orientation"],
    ["locales as text", { slidesByDevice: {}, locales: "en" }, "locales must be a list of unique locale codes"],
    ["a numeric locale code", { slidesByDevice: {}, locales: [1] }, "locales must be a list of unique locale codes"],
    ["scene as a list", { slidesByDevice: {}, scene: [] }, "scene must be an object"],
    ["scene as text", { slidesByDevice: {}, scene: "aurora" }, "scene must be an object"],
    ["saved looks as an object", { slidesByDevice: {}, savedLooks: {} }, "savedLooks must be a list of looks"],
    ["a saved look that is text", { slidesByDevice: {}, savedLooks: ["x"] }, "savedLooks must be a list of looks"],
    ["a retired deck", { slidesByDevice: { "harmony-phone": [] } }, "Unknown deck device: harmony-phone"],
    ["a deck that is an object", { slidesByDevice: { iphone: {} } }, "iphone deck must be an array"],
    ["a screen that is null", { slidesByDevice: { iphone: [null] } }, "iphone screens must have unique non-empty ids"],
    ["a blank screen id", { slidesByDevice: { iphone: [{ id: "  ", layout: "hero" }] } }, "iphone screens must have unique non-empty ids"],
    ["a numeric screen id", { slidesByDevice: { iphone: [{ id: 1, layout: "hero" }] } }, "iphone screens must have unique non-empty ids"],
    ["a missing layout", { slidesByDevice: { android: [{ id: "a" }] } }, "android: unknown screen layout"],
    ["a numeric screenshot", screen({ screenshot: 1 }), "iphone: screenshot must be a string"],
    ["a null second screenshot", screen({ screenshotSecondary: null }), "iphone: screenshotSecondary must be a string"],
    ["a label that is a list of lists", screen({ label: { en: [] } }), "iphone: copy must be text or a locale-to-text object"],
    ["a numeric headline", screen({ headline: 5 }), "iphone: copy must be text or a locale-to-text object"],
    ["a headline list", screen({ headline: ["x"] }), "iphone: copy must be text or a locale-to-text object"],
    ["inverted as text", screen({ inverted: "yes" }), "iphone: inverted must be a boolean"],
    ["a callout that is text", screen({ callout: "x" }), "iphone: invalid callout"],
    ["a callout with a text zoom", screen({ callout: { zoom: "2" } }), "iphone: invalid callout"],
    ["a callout with an infinite focus", screen({ callout: { focusX: Infinity } }), "iphone: invalid callout"],
    ["an unknown built-in layer", screen({ layoutZ: { sticker: 2 } }), "iphone: invalid element transform"],
    ["a non-numeric layer", screen({ layoutZ: { caption: "front" } }), "iphone: invalid element transform"],
    ["transforms as a list", screen({ transforms: [] }), "iphone: invalid element transform"],
    ["a transform for an unknown element", screen({ transforms: { sticker: t } }), "iphone: invalid element transform"],
    ["a transform missing its height", screen({ transforms: { device: { x: 0, y: 0, width: 5 } } }), "iphone: invalid element transform"],
    ["a transform with a text rotation", screen({ transforms: { caption: { ...t, rotation: "5" } } }), "iphone: invalid element transform"],
    ["text elements as an object", screen({ textElements: {} }), "iphone: textElements must be an array"],
    ["a null text element", screen({ textElements: [null] }), "iphone: textElements must have unique non-empty ids"],
    ["duplicate text ids", screen({ textElements: [{ id: "t", transform: t }, { id: "t", transform: t }] }), "iphone: textElements must have unique non-empty ids"],
    ["a text element without a transform", screen({ textElements: [{ id: "t" }] }), "iphone: invalid textElements transform"],
    ["a text element with list copy", screen({ textElements: [{ id: "t", transform: t, text: [] }] }), "iphone: invalid text element"],
    ["a text element with a zero weight", screen({ textElements: [{ id: "t", transform: t, fontWeight: 0 }] }), "iphone: invalid text element"],
    ["image elements as text", screen({ imageElements: "x" }), "iphone: imageElements must be an array"],
    ["duplicate image ids", screen({ imageElements: [{ id: "i", src: "a", transform: t }, { id: "i", src: "b", transform: t }] }), "iphone: imageElements must have unique non-empty ids"],
    ["an image with a negative width", screen({ imageElements: [{ id: "i", src: "a", transform: { ...t, width: -1 } }] }), "iphone: invalid imageElements transform"],
    ["an image without a source", screen({ imageElements: [{ id: "i", transform: t }] }), "iphone: image src must be a string"],
  ])("answers %s with its own message", (_name, project, message) => {
    expect(projectValidationError(project)).toBe(message);
  });

  it.each([
    ["only decks", { slidesByDevice: {} }],
    ["legacy text copy", screen({ label: "LABEL", headline: "One\nTwo" })],
    ["localised copy", screen({ label: { en: "L", de: "L" }, headline: {} })],
    ["a partial callout", screen({ callout: { zoom: 2 } })],
    ["every built-in transform", screen({ transforms: { device: t, deviceSecondary: { ...t, rotation: 5, zIndex: 2 }, caption: t, callout: t } })],
    ["overlays", screen({ textElements: [{ id: "t", transform: t, text: { en: "x" }, fontSize: 40 }], imageElements: [{ id: "i", src: "/a.png", transform: t }] })],
    ["unknown extra keys", { slidesByDevice: {}, archivedDecks: { "harmony-phone": [] }, somethingNew: 1 }],
    ["the same id on two decks", { slidesByDevice: { iphone: [{ id: "a", layout: "hero" }], android: [{ id: "a", layout: "hero" }] } }],
    ["region and script locales", { slidesByDevice: {}, locales: ["en", "pt-BR", "zh_Hans"] }],
  ])("accepts %s", (_name, project) => {
    expect(projectValidationError(project)).toBeNull();
  });
});

describe("normalizeProject", () => {
  it("is stable: normalising a normalised project changes nothing", () => {
    const once = normalizeProject(clone(DEFAULT_PROJECT));
    expect(normalizeProject(clone(once))).toEqual(clone(once));
  });

  it("upgrades a version 1 project without opting it into the connected canvas", () => {
    const legacy = {
      appName: "Old",
      slidesByDevice: { iphone: [{ id: "a", layout: "hero", label: "LABEL", headline: "Line one\nLine two", screenshot: "" }] },
    } as unknown as Partial<ProjectState>;
    const project = normalizeProject(legacy);
    expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
    expect(project.connectedCanvas).toBe(false);
    expect(project.slidesByDevice.iphone[0].headline).toEqual({ en: "Line one\nLine two" });
    expect(project.slidesByDevice.iphone[0].label).toEqual({ en: "LABEL" });
    // Decks the file never mentioned still get their starter screens.
    expect(project.slidesByDevice.mac.length).toBeGreaterThan(0);
  });

  it("keeps the active locale inside the project's locale list", () => {
    const project = normalizeProject({ ...clone(DEFAULT_PROJECT), locales: ["de", "fr"], locale: "en" });
    expect(project.locale).toBe("de");
  });

  it("fills in missing decks in a language the project has", () => {
    const { iphone } = clone(DEFAULT_PROJECT).slidesByDevice;
    const project = normalizeProject({ ...clone(DEFAULT_PROJECT), locales: ["de", "fr"], locale: "fr", slidesByDevice: { iphone } as ProjectState["slidesByDevice"] });
    expect(Object.keys(project.slidesByDevice.ipad[0].headline)).toEqual(["de"]);
    expect(project.slidesByDevice.iphone[0].headline).toEqual(iphone[0].headline);
  });

  it("falls back to a portrait deck when the saved orientation isn't available on the device", () => {
    const project = normalizeProject({ ...clone(DEFAULT_PROJECT), device: "iphone", orientation: "landscape" });
    expect(project.orientation).toBe("portrait");
  });

  it("keeps a saved tablet orientation and never adds one", () => {
    const saved = { ...clone(DEFAULT_PROJECT), device: "iphone" as const, orientation: "portrait" as const };
    expect(normalizeProject({ ...saved, tabletOrientation: "landscape" })).toMatchObject({ orientation: "portrait", tabletOrientation: "landscape" });
    // Filling it in would rewrite an existing file just by opening it.
    expect(normalizeProject(saved)).not.toHaveProperty("tabletOrientation");
  });

  it("drops broken elements but keeps the rest of the screen", () => {
    const input = clone(DEFAULT_PROJECT);
    input.slidesByDevice.iphone = [{
      id: "a",
      layout: "hero",
      label: { en: "L" },
      headline: { en: "H" },
      screenshot: "",
      backgroundColor: "not-a-colour",
      imageElements: [{ id: "i", src: "/x.png", transform: { x: 0, y: 0, width: 10, height: 10 }, fade: { edge: "top", amount: 400 } }],
    }];
    const [slide] = normalizeProject(input).slidesByDevice.iphone;
    expect(slide.backgroundColor).toBeUndefined();
    expect(slide.imageElements![0].fade).toEqual({ edge: "top", amount: 100 });
  });

  it("throws rather than loading a project that fails validation", () => {
    expect(() => normalizeProject({ slidesByDevice: { fridge: [] } } as unknown as Partial<ProjectState>)).toThrow("Unknown deck device: fridge");
  });
});

describe("archiveRetiredDecks", () => {
  it("moves retired decks aside and reopens on a deck that still exists", () => {
    const archived = archiveRetiredDecks({
      device: "harmony-phone",
      orientation: "landscape",
      slidesByDevice: { "harmony-phone": [{ id: "h" }], android: [{ id: "a" }] },
    }) as Record<string, unknown>;
    expect(archived.device).toBe("android");
    expect(archived.orientation).toBe("portrait");
    expect(Object.keys(archived.slidesByDevice as object)).toEqual(["android"]);
    expect(archived.archivedDecks).toEqual({ "harmony-phone": [{ id: "h" }] });
  });

  it("returns projects without retired decks untouched", () => {
    const project = { slidesByDevice: { iphone: [] } };
    expect(archiveRetiredDecks(project)).toBe(project);
  });
});

describe("openProject", () => {
  const full = clone(DEFAULT_PROJECT);
  const only = (...devices: Device[]) => ({ ...full, slidesByDevice: Object.fromEntries(devices.map((device) => [device, full.slidesByDevice[device]])) as ProjectState["slidesByDevice"] });

  it.each([
    ["one deck", only("iphone")],
    ["some untouched starter decks", only("iphone", "mac", "ipad")],
    ["every starter deck", full],
    ["no deck for the open device", only("mac")],
  ])("has nothing to write back for a current file with %s", (_name, file) => {
    const { state, upgrade } = openProject(clone(file));
    expect(upgrade).toBeNull();
    expect(Object.keys(state.slidesByDevice)).toHaveLength(18);
  });

  it("upgrades an older file with the decks it had, no more and no fewer", () => {
    const { upgrade } = openProject({ ...only("iphone", "mac"), schemaVersion: 2 });
    expect(clone(upgrade)).toEqual(only("iphone", "mac"));
  });
});

describe("withoutStarterDecks", () => {
  const save = (state: ProjectState) => clone(withoutStarterDecks(state));
  const decks = (state: ProjectState) => Object.keys(state.slidesByDevice);
  const withDeck = (device: Device, slides: Slide[], state = DEFAULT_PROJECT): ProjectState => ({ ...state, slidesByDevice: { ...state.slidesByDevice, [device]: slides } });

  it("saves only the open deck of an untouched project, and changes nothing in memory", () => {
    const state = clone(DEFAULT_PROJECT);
    expect(decks(save(state))).toEqual(["iphone"]);
    expect(decks(save({ ...state, device: "mac" }))).toEqual(["mac"]);
    expect(state).toEqual(clone(DEFAULT_PROJECT));
  });

  it("leaves out a starter deck saved under an earlier session's screen ids", () => {
    const mac = DEFAULT_PROJECT.slidesByDevice.mac.map((slide, index) => ({ ...slide, id: `earlier-${index}` }));
    expect(decks(save(withDeck("mac", mac)))).toEqual(["iphone"]);
  });

  const [first, ...rest] = DEFAULT_PROJECT.slidesByDevice.mac;
  const box = { x: 1, y: 2, width: 3, height: 4 };
  it.each<[string, Slide[]]>([
    ["emptied on purpose", []],
    ["with a screen removed", rest],
    ["in another order", [...rest, first]],
    ["with new copy", [{ ...first, headline: { en: "Ours" } }, ...rest]],
    ["with cleared copy", [{ ...first, headline: {} }, ...rest]],
    ["with a translation", [{ ...first, headline: { ...first.headline, id: "Milik kami" } }, ...rest]],
    ["with its copy filed under another language", [{ ...first, headline: { de: first.headline.en } }, ...rest]],
    ["with another layout", [{ ...first, layout: "device-top" }, ...rest]],
    ["with a screenshot", [{ ...first, screenshot: "/a.png" }, ...rest]],
    ["with a colour", [{ ...first, backgroundColor: "#112233" }, ...rest]],
    ["with a moved element", [{ ...first, transforms: { device: box } }, ...rest]],
    ["with a text element", [{ ...first, textElements: [{ id: "t", text: { en: "New" }, transform: box }] }, ...rest]],
    ["with an image element", [{ ...first, imageElements: [{ id: "i", src: "/a.png", transform: box }] }, ...rest]],
    ["with a setting this editor doesn't know", [{ ...first, later: 1 } as Slide, ...rest]],
  ])("a deck %s survives a save and reload", (_name, mac) => {
    const saved = save(withDeck("mac", mac));
    expect(decks(saved)).toEqual(["iphone", "mac"]);
    expect(clone(openProject(saved).state.slidesByDevice.mac)).toEqual(clone(mac));
  });

  it("keeps unknown decks and archived ones", () => {
    const state = { ...withDeck("fridge" as Device, []), archivedDecks: { "harmony-phone": [{ id: "h" }] } };
    expect(save(state)).toMatchObject({ slidesByDevice: { fridge: [] }, archivedDecks: state.archivedDecks });
  });

  it("never changes the language of a project's placeholder copy", () => {
    const reload = (state: ProjectState) => {
      const back = openProject(save(state)).state;
      const copy = ({ slidesByDevice }: ProjectState) => Object.fromEntries(Object.entries(slidesByDevice).map(([device, slides]) => [device, slides.map((slide) => [slide.label, slide.headline])]));
      expect(copy(back)).toEqual(copy(state));
      return decks(save(state));
    };
    // English swapped for German: loading writes starter copy in German, so those decks can go.
    const german = withoutLocale(withLocale(DEFAULT_PROJECT, "de"), "en");
    expect(reload(german)).toEqual(["iphone"]);
    // Loading would write it in another language than these projects have it in, so those decks stay.
    expect(reload({ ...DEFAULT_PROJECT, locales: ["de"], locale: "de" })).toHaveLength(18);
    expect(reload(withLocale(german, "en"))).toHaveLength(18);
  });
});
