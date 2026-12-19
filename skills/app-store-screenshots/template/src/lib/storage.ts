"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { STORAGE_KEY } from "./constants";
import { historyScreen } from "./deck";
import { DEFAULT_PROJECT } from "./defaults";
import { normalizeProject } from "./project-schema";
import type { Device, ProjectState } from "./types";
import { sameJson } from "./utils";

const HISTORY_LIMIT = 50;
// Coalesce rapid edits (typing, slider drags) into a single undo step.
const COALESCE_MS = 500;
// Debounce file/localStorage writes — frequent enough to feel instant, infrequent enough not to thrash disk.
const SAVE_DEBOUNCE_MS = 600;
// How often an idle editor asks whether the project file changed under it
// (an agent or script wrote it, or another tab saved).
const DISK_POLL_MS = 3000;

function loadFromLocalStorage(): ProjectState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeProject(JSON.parse(raw) as Partial<ProjectState>);
  } catch {
    return null;
  }
}

/**
 * `current` is false when the file is missing or reading it changed something
 * (an older format, a retired deck, a repaired value), so it should be written back.
 */
async function loadFromFile(): Promise<
  { ok: true; state: ProjectState | null; revision: string | null; current: boolean } | { ok: false; error: string }
> {
  if (typeof window === "undefined") return { ok: false, error: "Window is not available" };
  try {
    const resp = await fetch("/api/project", { cache: "no-store", signal: AbortSignal.timeout(15000) });
    const json = (await resp.json()) as { ok: boolean; state: Partial<ProjectState> | null; error?: string };
    if (!resp.ok || !json.ok) return { ok: false, error: json.error || `HTTP ${resp.status}` };
    const revision = resp.headers.get("etag");
    if (!json.state) return { ok: true, state: null, revision, current: false };
    const state = normalizeProject(json.state);
    return { ok: true, state, revision, current: sameJson(state, json.state) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Project file could not be loaded" };
  }
}

// The browser copy is only a fallback for when the file can't be read, so a
// full or blocked localStorage is not a failed save: the file is what counts.
function saveToLocalStorage(state: ProjectState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota exceeded or storage blocked.
  }
}

/** The file's current revision without its contents, or undefined if it can't be read. */
async function diskRevision(): Promise<string | undefined> {
  try {
    const resp = await fetch("/api/project/revision", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!resp.ok) return undefined;
    const json = (await resp.json()) as { revision?: unknown };
    return typeof json.revision === "string" ? json.revision : undefined;
  } catch {
    return undefined;
  }
}

async function saveToFile(state: ProjectState, revision: string | null): Promise<{ ok: true; revision: string | null } | { ok: false; error: string; conflict: boolean }> {
  try {
    const resp = await fetch("/api/project", {
      method: "POST",
      headers: { "content-type": "application/json", ...(revision ? { "if-match": revision } : {}) },
      body: JSON.stringify(state),
      signal: AbortSignal.timeout(15000),
    });
    const json = (await resp.json()) as { ok: boolean; error?: string };
    // 412: the file no longer matches the revision this editor last saw.
    if (!resp.ok || !json.ok) return { ok: false, error: json.error || `HTTP ${resp.status}`, conflict: resp.status === 412 };
    return { ok: true, revision: resp.headers.get("etag") };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), conflict: false };
  }
}

// A new screen can be appended far from the one the user was editing.
// Keep that selection with the edit, outside the saved project.
type HistoryEntry = { state: ProjectState; beforeInsert?: string | null };

type Updater = ProjectState | ((prev: ProjectState) => ProjectState);

function applyUpdater(updater: Updater, prev: ProjectState): ProjectState {
  return typeof updater === "function" ? updater(prev) : updater;
}

export function useProject(revealScreen: (device: Device, id: string | null) => void) {
  const [state, _setState] = useState<ProjectState>(DEFAULT_PROJECT);
  const [hydrated, setHydrated] = useState(false);
  const [fileReady, setFileReady] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  const saveQueue = useRef(Promise.resolve());
  const saveRevision = useRef(0);
  const fileRevision = useRef<string | null>(null);
  const unsaved = useRef(false);
  const [retry, setRetry] = useState(0);
  // True from the moment a save is scheduled until the latest one settles.
  const pendingSave = useRef(false);
  // A state that came straight from disk: it is already saved.
  const fromDisk = useRef<ProjectState | null>(null);
  const [conflict, setConflict] = useState(false);
  const [diskLoads, setDiskLoads] = useState(0);

  // History stacks live in refs: only whether each is empty is rendered, and
  // that is mirrored into state whenever a project is committed.
  const pastRef = useRef<HistoryEntry[]>([]);
  const futureRef = useRef<HistoryEntry[]>([]);
  const lastPushAt = useRef(0);
  const lastEditKey = useRef<string | undefined>(undefined);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const syncHistory = useCallback(() => {
    const canUndo = pastRef.current.length > 0;
    const canRedo = futureRef.current.length > 0;
    setHistory((h) => (h.canUndo === canUndo && h.canRedo === canRedo ? h : { canUndo, canRedo }));
  }, []);

  // Run updates once, outside React render/updater replay. Async callbacks also
  // see the latest state before React has committed the next render.
  const commit = useCallback((next: ProjectState) => {
    stateRef.current = next;
    _setState(next);
    syncHistory();
  }, [syncHistory]);

  // Hydrate: prefer file (git-tracked) → localStorage (cache) → defaults.
  // localStorage is consulted first for instant paint, then file overwrites if present.
  useEffect(() => {
    let cancelled = false;
    const cached = loadFromLocalStorage();
    // localStorage only exists after mount; reading it during render would
    // make the first client render differ from the server's.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cached) commit(cached);

    void (async () => {
      const fromFile = await loadFromFile();
      if (cancelled) return;
      if (fromFile.ok) {
        fileRevision.current = fromFile.revision;
        if (fromFile.state) {
          // Nothing to write when the file already holds exactly this: opening
          // the editor then leaves the file, and its git status, untouched.
          if (fromFile.current) fromDisk.current = fromFile.state;
          commit(fromFile.state);
        } else {
          commit(DEFAULT_PROJECT);
        }
        setFileReady(true);
      } else {
        setFileReady(false);
        setSaveError(fromFile.error);
      }
      pastRef.current = [];
      futureRef.current = [];
      lastPushAt.current = 0;
      syncHistory();
      setHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [commit, syncHistory]);

  // A refresh inside the debounce window must not silently discard edits.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // Replace the open project with the file's. Without `force` this only
  // happens while there is nothing unsaved to lose. The replaced project stays
  // one Undo away either way.
  const loadDisk = useCallback(async (force: boolean): Promise<"loaded" | "same" | "busy" | "failed"> => {
    const fromFile = await loadFromFile();
    if (!fromFile.ok || !fromFile.state) return "failed";
    if (!force && (unsaved.current || pendingSave.current)) return "busy";
    if (!force && fromFile.revision === fileRevision.current) return "same";
    fileRevision.current = fromFile.revision;
    pastRef.current.push({ state: stateRef.current });
    if (pastRef.current.length > HISTORY_LIMIT) pastRef.current.shift();
    futureRef.current.length = 0;
    lastPushAt.current = 0;
    unsaved.current = false;
    fromDisk.current = fromFile.state;
    setConflict(false);
    setSaveError(null);
    commit(fromFile.state);
    setDiskLoads((count) => count + 1);
    return "loaded";
  }, [commit]);

  useEffect(() => {
    if (!hydrated || !fileReady) return;
    if (timer.current) clearTimeout(timer.current);
    const revision = ++saveRevision.current;
    if (state === fromDisk.current) {
      // Loaded from the file a moment ago: writing it back would only race
      // whoever is editing that file.
      pendingSave.current = false;
      saveToLocalStorage(state);
      setSavedAt(Date.now());
      return;
    }
    // Any other project ends that: coming back to the loaded one through
    // Undo/Redo is an edit like any other and has to be written.
    fromDisk.current = null;
    pendingSave.current = true;
    setSavedAt(null);
    timer.current = setTimeout(() => {
      saveToLocalStorage(state);
      // Serialize requests so a slow older write cannot overwrite a newer edit.
      saveQueue.current = saveQueue.current.then(async () => {
        if (revision !== saveRevision.current) return;
        const fileResult = await saveToFile(state, fileRevision.current);
        // Advance even if another edit arrived while this request was in flight.
        if (fileResult.ok) fileRevision.current = fileResult.revision;
        if (revision !== saveRevision.current) return;
        pendingSave.current = false;
        if (!fileResult.ok && fileResult.conflict && !unsaved.current) {
          // Nothing here was edited (this was the write that follows opening
          // the project), so there is nothing to choose between: follow the file.
          // An edit made while this was in flight keeps it open and saves next.
          if ((await loadDisk(false)) === "failed") setSaveError(`File save failed: ${fileResult.error}`);
        } else if (!fileResult.ok) {
          setConflict(fileResult.conflict);
          setSaveError(`File save failed: ${fileResult.error}`);
        } else {
          unsaved.current = false;
          setConflict(false);
          setSavedAt(Date.now());
          setSaveError(null);
        }
      });
    }, SAVE_DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [state, hydrated, fileReady, retry, loadDisk]);

  // `history: false` is for navigation (device, orientation, locale): it isn't
  // an edit, so it neither takes an undo step nor clears redo. Undo still
  // restores the snapshot's device, which takes you to the deck the undone
  // edit was made on.
  // A field key separates edits even when typing moves quickly between fields.
  // Structural actions form their own step and end the typing/slider group.
  const setState = useCallback((updater: Updater, options?: { history?: boolean; coalesce?: boolean; editKey?: string; beforeInsert?: string | null }) => {
    const prev = stateRef.current;
    const next = applyUpdater(updater, prev);
    if (next === prev) return;
    unsaved.current = true;
    if (options?.history === false) {
      // Navigation is a boundary: edits to another deck must not coalesce.
      lastPushAt.current = 0;
    } else {
      const now = Date.now();
      if (options?.coalesce === false || options?.editKey !== lastEditKey.current || now - lastPushAt.current > COALESCE_MS) {
        pastRef.current.push({ state: prev, beforeInsert: options?.beforeInsert });
        if (pastRef.current.length > HISTORY_LIMIT) pastRef.current.shift();
      }
      futureRef.current.length = 0;
      lastEditKey.current = options?.editKey;
      lastPushAt.current = options?.coalesce === false ? 0 : now;
    }
    commit(next);
  }, [commit]);

  const step = useCallback((direction: "undo" | "redo") => {
    const undoing = direction === "undo";
    const from = undoing ? pastRef.current : futureRef.current;
    const to = undoing ? futureRef.current : pastRef.current;
    const entry = from.pop();
    if (!entry) return;
    const { state: next, beforeInsert } = entry;
    const current = stateRef.current;
    const { device, orientation, locale } = next;
    // File loads and language changes can replace every slide. Only local
    // screen edits give us a specific place to return to.
    const target = current.locales === next.locales
      ? historyScreen(current.slidesByDevice[device] ?? [], next.slidesByDevice[device] ?? [])
      : null;
    // Carry the edit's view into the reverse step. Otherwise visiting another
    // device before undo would leave the redone change on a hidden deck.
    to.push({ state: target ? { ...current, device, orientation, locale } : current, beforeInsert });
    if (target) revealScreen(device, undoing && beforeInsert !== undefined ? beforeInsert : target.id);
    unsaved.current = true;
    lastPushAt.current = 0;
    commit(next);
  }, [commit, revealScreen]);

  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  // Follow the file while idle, so an agent's edit to app-store-screenshots.json
  // (or a save from another tab) shows up without a manual reload.
  useEffect(() => {
    if (!hydrated || !fileReady) return;
    let stopped = false;
    let checking = false;
    // A revision already looked at, so a file that can't be loaded isn't refetched every tick.
    let seen: string | null = null;
    const check = async () => {
      if (checking || document.hidden || unsaved.current || pendingSave.current) return;
      checking = true;
      try {
        const revision = await diskRevision();
        if (stopped || !revision || revision === fileRevision.current || revision === seen) return;
        if ((await loadDisk(false)) !== "busy") seen = revision;
      } finally {
        checking = false;
      }
    };
    const interval = setInterval(check, DISK_POLL_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [hydrated, fileReady, loadDisk]);

  // After a conflict the user decides which version wins; nothing is overwritten silently.
  const resolveConflict = useCallback(async (keep: "mine" | "disk") => {
    if (keep === "disk") {
      if ((await loadDisk(true)) === "failed") setSaveError("The project file on disk could not be loaded.");
      return;
    }
    const revision = await diskRevision();
    if (!revision) {
      setSaveError("File save failed: the project file could not be checked. Try again.");
      return;
    }
    fileRevision.current = revision;
    setConflict(false);
    setRetry((value) => value + 1);
  }, [loadDisk]);

  // "Reset all devices" resets the decks only. App name, theme, font, icon and
  // languages are project settings.
  const reset = useCallback(() => {
    setState((prev) => ({ ...prev, slidesByDevice: DEFAULT_PROJECT.slidesByDevice }), { coalesce: false });
  }, [setState]);

  const resetDevice = useCallback((device: Device) => {
    setState((prev) => ({
      ...prev,
      slidesByDevice: {
        ...prev.slidesByDevice,
        [device]: DEFAULT_PROJECT.slidesByDevice[device],
      },
    }), { coalesce: false });
  }, [setState]);

  const retrySave = useCallback(() => setRetry((value) => value + 1), []);

  return {
    state,
    setState,
    hydrated,
    savedAt,
    saveError,
    retrySave: fileReady ? retrySave : undefined,
    /** The last save was refused because the file changed on disk. */
    conflict,
    resolveConflict,
    /** Counts projects loaded from disk after the first, for announcing them. */
    diskLoads,
    reset,
    resetDevice,
    undo,
    redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  };
}
