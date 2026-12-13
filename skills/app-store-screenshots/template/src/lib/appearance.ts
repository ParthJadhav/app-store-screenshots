/** How the editor's own interface is coloured. The screenshots are untouched by it. */
export type Appearance = "system" | "light" | "dark";

export const APPEARANCES: readonly Appearance[] = ["system", "light", "dark"];
/** A preference of this browser, not of the project, so it lives outside the project file. */
export const APPEARANCE_KEY = "app-store-screenshots:appearance";
export const SYSTEM_DARK = "(prefers-color-scheme: dark)";

export function isAppearance(value: unknown): value is Appearance {
  return (APPEARANCES as readonly unknown[]).includes(value);
}

/** Whether the interface is dark for a preference, given what the system asks for. */
export function isDark(appearance: Appearance, systemDark: boolean): boolean {
  return appearance === "dark" || (appearance === "system" && systemDark);
}

/**
 * Runs in <head> before the first paint, so a dark interface never flashes
 * light while the page loads. Must stay in step with `isDark`.
 */
export const APPEARANCE_SCRIPT = `try{var a=localStorage.getItem(${JSON.stringify(APPEARANCE_KEY)});if(a==="dark"||(a!=="light"&&matchMedia(${JSON.stringify(SYSTEM_DARK)}).matches))document.documentElement.classList.add("dark")}catch(e){}`;
