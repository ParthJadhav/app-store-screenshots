import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_ID } from "@/lib/constants";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { normalizeProject } from "@/lib/project-schema";
import { cleanLook } from "@/lib/scene";
import { NO_LOCKS, currentLook, generateLook, sameLook, withLocks } from "@/lib/style-lab";
import type { Look, Scene } from "@/lib/types";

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
