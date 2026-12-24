import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_ID } from "@/lib/constants";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { normalizeProject } from "@/lib/project-schema";
import { cleanLook } from "@/lib/scene";
import { NO_LOCKS, applyLook, currentLook, generateLook, sameLook, withLocks } from "@/lib/style-lab";
import type { Device, Look, ProjectState, Scene, Slide } from "@/lib/types";

const look = generateLook("playful", 2);

describe("sameLook", () => {
  it("ignores the id, name and direction", () => {
    expect(sameLook(look, { ...look, id: "other", name: "Other", direction: "minimal" })).toBe(true);
  });

  it("ignores the order of the scene's keys", () => {
    const scene = Object.fromEntries(Object.entries(look.scene).reverse()) as Scene;
    expect(Object.keys(scene)).not.toEqual(Object.keys(look.scene));
    expect(sameLook(look, { ...look, scene })).toBe(true);
  });

  const changes: [string, Partial<Look>][] = [
    ["theme", { themeId: "ocean-fresh" }],
    ["font", { fontId: "template-serif" }],
    ["scene", { scene: { ...look.scene, tilt: look.scene.tilt + 1 } }],
    ["layouts", { layouts: [...look.layouts, "hero"] }],
    ["inverted screens", { inverted: [...look.inverted, true] }],
  ];
  it.each(changes)("tells looks apart by %s", (_part, change) => {
    expect(sameLook(look, { ...look, ...change })).toBe(false);
  });

  it("tells a locked version from the look it came from, though both have one id", () => {
    const locked = withLocks(look, currentLook(DEFAULT_PROJECT), { ...NO_LOCKS, palette: true });
    expect(locked.id).toBe(look.id);
    expect(sameLook(look, locked)).toBe(false);
  });

  it("still matches after the look is saved to the project file and read back", () => {
    for (const direction of ["editorial", "playful", "cinematic", "minimal"]) {
      const generated = generateLook(direction, 1);
      expect(sameLook(generated, cleanLook(JSON.parse(JSON.stringify(generated)))!), direction).toBe(true);
    }
  });

  // A deck keeps a theme id this editor doesn't have and draws the default theme; a saved look stores the default's id.
  it("still matches after a reload when Colors is locked to a theme the editor doesn't have", () => {
    const deck = normalizeProject({ ...DEFAULT_PROJECT, themeId: "my-brand" });
    const locked = withLocks(look, currentLook(deck), { ...NO_LOCKS, palette: true });
    const reloaded = cleanLook(JSON.parse(JSON.stringify(locked)))!;
    expect([locked.themeId, reloaded.themeId]).toEqual(["my-brand", DEFAULT_THEME_ID]);
    expect(sameLook(locked, reloaded)).toBe(true);
  });
});

/** The starter project open on `device`, with `patch` on every screen of that deck. */
function deckOn(device: Device, patch: Partial<Slide> = {}): ProjectState {
  const slides = DEFAULT_PROJECT.slidesByDevice[device]!.map((slide) => ({ ...slide, ...patch }));
  return { ...DEFAULT_PROJECT, device, slidesByDevice: { ...DEFAULT_PROJECT.slidesByDevice, [device]: slides } };
}
const slidesOf = (state: ProjectState) => state.slidesByDevice[state.device]!;

// The Play banner draws a missing `inverted` as the theme's alternate background; every other screen draws the theme background.
describe("a look on the feature graphic", () => {
  const plain: Look = { ...look, themeId: "dark-bold", inverted: [false] };
  const inverted: Look = { ...plain, inverted: [true] };
  const lockColors = { ...NO_LOCKS, palette: true };
  const starts: [string, Partial<Slide>][] = [
    ["missing", {}],
    ["false", { inverted: false }],
    ["true", { inverted: true }],
  ];

  it.each(starts)("stores the look's background when Colors is unlocked and the banner starts with %s", (_start, patch) => {
    const deck = deckOn("feature-graphic", { ...patch, backgroundColor: "#123456" });
    const applied = applyLook(deck, plain, NO_LOCKS);
    expect(applied.themeId).toBe("dark-bold");
    expect(slidesOf(applied)[0].inverted).toBe(false);
    expect(slidesOf(applied)[0].backgroundColor).toBeUndefined();
    expect(slidesOf(applyLook(deck, inverted, NO_LOCKS))[0].inverted).toBe(true);
  });

  it.each(starts)("keeps the banner's colours when Colors is locked and it starts with %s", (_start, patch) => {
    const deck = deckOn("feature-graphic", { ...patch, backgroundColor: "#123456" });
    for (const applied of [applyLook(deck, plain, lockColors), applyLook(deck, inverted, lockColors)]) {
      expect(applied.themeId).toBe(deck.themeId);
      expect(slidesOf(applied)[0].inverted).toBe(patch.inverted);
      expect(slidesOf(applied)[0].backgroundColor).toBe("#123456");
    }
  });

  it.each(starts)("reads the background the banner shows when it starts with %s", (_start, patch) => {
    expect(currentLook(deckOn("feature-graphic", patch)).inverted).toEqual([patch.inverted ?? true]);
  });

  it("gives the banner the same background back from a look saved with Colors locked", () => {
    const deck = deckOn("feature-graphic");
    const saved = withLocks(plain, currentLook(deck), lockColors);
    expect(slidesOf(applyLook(deck, saved, NO_LOCKS))[0].inverted).toBe(true);
  });

  it("still leaves the flag out on other decks", () => {
    const deck = deckOn("iphone");
    expect(slidesOf(applyLook(deck, plain, NO_LOCKS)).map((slide) => slide.inverted)).toEqual(slidesOf(deck).map(() => undefined));
    expect(currentLook(deckOn("iphone", { inverted: undefined })).inverted).toEqual(slidesOf(deck).map(() => false));
  });
});
