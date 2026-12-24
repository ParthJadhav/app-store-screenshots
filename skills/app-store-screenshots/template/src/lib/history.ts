import { deckOrientation } from "./devices";
import type { ProjectState } from "./types";

// Omit screen for project-wide changes and reorders. A null ID represents an empty deck.
export type ScreenTarget = string | { undo: string | null; redo: string | null };
export type HistoryEntry = {
  state: ProjectState;
  screen?: ScreenTarget;
  editKey?: string;
  diskLoad?: boolean;
};

export function sameGroup(entry: HistoryEntry | undefined, screen?: ScreenTarget, key?: string) {
  return key !== undefined && key === entry?.editKey && screen === entry.screen;
}

export function historyStep(entry: HistoryEntry, current: ProjectState, direction: "undo" | "redo") {
  const { screen, state } = entry;
  const id = typeof screen === "string" ? screen : screen?.[direction];
  const { device, orientation, locale } = state;
  // Navigation between edits must not redirect the reverse step to another deck.
  const reverse = screen === undefined ? current : { ...current, device, orientation, locale };
  // Only a file load owns the entire project. Deck edits never own the saved
  // look library or how the tablets were turned since.
  const next = entry.diskLoad
    ? state
    : { ...state, savedLooks: current.savedLooks, tabletOrientation: deckOrientation(current, "android-7") };
  return { id, next, reverse: { ...entry, state: reverse } };
}
