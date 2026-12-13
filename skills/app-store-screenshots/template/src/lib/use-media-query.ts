"use client";
import { useCallback, useSyncExternalStore } from "react";

/** Whether `query` matches, kept current as the viewport or input device changes. False on the server. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** A touch-first device (phone, tablet): drags must not hijack scrolling, and targets need to be finger-sized. */
export function useCoarsePointer(): boolean {
  return useMediaQuery("(pointer: coarse)");
}
