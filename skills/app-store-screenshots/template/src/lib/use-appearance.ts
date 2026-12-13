"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { APPEARANCE_KEY, SYSTEM_DARK, isAppearance, isDark, type Appearance } from "./appearance";

const CHANGED = "app-store-screenshots:appearance-changed";

// The choice, while the browser won't store it: it then lasts until the page closes.
let unstored: Appearance | null = null;

function stored(): Appearance {
  if (unstored) return unstored;
  try {
    const value = window.localStorage.getItem(APPEARANCE_KEY);
    return isAppearance(value) ? value : "system";
  } catch {
    return "system";
  }
}

function subscribe(onChange: () => void) {
  const system = window.matchMedia(SYSTEM_DARK);
  // `storage` fires in other tabs only; CHANGED covers this one.
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  system.addEventListener("change", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
    system.removeEventListener("change", onChange);
  };
}

/** The chosen appearance, whether that is dark right now, and a setter. Follows other tabs and the system. */
export function useAppearance() {
  const appearance = useSyncExternalStore(subscribe, stored, () => "system" as Appearance);
  const systemDark = useSyncExternalStore(subscribe, () => window.matchMedia(SYSTEM_DARK).matches, () => false);
  const dark = isDark(appearance, systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const setAppearance = useCallback((next: Appearance) => {
    try {
      if (next === "system") window.localStorage.removeItem(APPEARANCE_KEY);
      else window.localStorage.setItem(APPEARANCE_KEY, next);
      unstored = null;
    } catch {
      // Storage full or blocked: keep the choice here so the menu, the
      // toasts and later system changes all still follow it.
      unstored = next;
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  return { appearance, dark, setAppearance };
}
