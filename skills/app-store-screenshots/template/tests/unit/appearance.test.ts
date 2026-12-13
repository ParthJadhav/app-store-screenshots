import { describe, expect, it } from "vitest";
import { APPEARANCE_KEY, APPEARANCE_SCRIPT, isAppearance, isDark, type Appearance } from "@/lib/appearance";

describe("appearance", () => {
  it("dark and light are explicit; system follows the system", () => {
    expect(isDark("dark", false)).toBe(true);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
  });

  it("only the three known values are appearances", () => {
    for (const value of ["system", "light", "dark"]) expect(isAppearance(value)).toBe(true);
    for (const value of ["", "auto", null, undefined, 1]) expect(isAppearance(value)).toBe(false);
  });

  // The script runs before React, so it can't share code with isDark; run it
  // against every case to prove the two agree.
  it("the pre-paint script agrees with isDark for every preference", () => {
    const stored: (string | null)[] = [null, "system", "light", "dark", "nonsense"];
    for (const value of stored) {
      for (const systemDark of [true, false]) {
        const classes = new Set<string>();
        const run = new Function("localStorage", "matchMedia", "document", APPEARANCE_SCRIPT);
        run(
          { getItem: (key: string) => (key === APPEARANCE_KEY ? value : null) },
          () => ({ matches: systemDark }),
          { documentElement: { classList: { add: (name: string) => classes.add(name) } } },
        );
        const appearance: Appearance = isAppearance(value) ? value : "system";
        expect(classes.has("dark"), `${value} with system ${systemDark ? "dark" : "light"}`).toBe(isDark(appearance, systemDark));
      }
    }
  });

  it("the pre-paint script survives blocked storage", () => {
    const run = new Function("localStorage", "matchMedia", "document", APPEARANCE_SCRIPT);
    expect(() => run({ getItem: () => { throw new Error("blocked"); } }, () => ({ matches: true }), {})).not.toThrow();
  });
});
