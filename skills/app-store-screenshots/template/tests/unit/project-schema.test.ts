import { describe, expect, it } from "vitest";
import { PROJECT_SCHEMA_VERSION } from "../../src/lib/constants";
import { DEFAULT_PROJECT } from "../../src/lib/defaults";
import { archiveRetiredDecks, normalizeProject, projectValidationError } from "../../src/lib/project-schema";
import type { ProjectState } from "../../src/lib/types";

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

  it("falls back to a portrait deck when the saved orientation isn't available on the device", () => {
    const project = normalizeProject({ ...clone(DEFAULT_PROJECT), device: "iphone", orientation: "landscape" });
    expect(project.orientation).toBe("portrait");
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
