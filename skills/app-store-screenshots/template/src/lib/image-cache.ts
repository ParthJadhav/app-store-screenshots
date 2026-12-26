"use client";
import { useSyncExternalStore } from "react";
import { ASSET_FILENAME, assetUrl } from "./uploaded-assets";

// Pre-loads images as base64 data URIs so html-to-image exports without
// non-deterministic image fetch races. Always use img(path) in render.

const cache = new Map<string, string>();
// Natural pixel size of each cached image, so frames can check a capture's aspect.
const sizes = new Map<string, { w: number; h: number }>();
const failed = new Set<string>();
// Captures on other canvases may have changed while the editor was in the background.
const stale = new Set<string>();
// The newest read of each path still under way, resolving to whether the file could be read.
const pending = new Map<string, Promise<boolean>>();

// Canvases are memoised per screen, so they subscribe to the cache instead of
// relying on a parent re-render to pick up a newly loaded (or failed) image.
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const getVersion = () => version;

/** Re-renders the calling component whenever an image finishes loading, fails, or is replaced. */
export function useImageCache(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

async function fetchAsDataUrl(path: string, cacheMode?: RequestCache): Promise<{ data: string; w: number; h: number } | null> {
  try {
    // A capture saved inline in the project is already a data URI: just decode
    // it, so its size is known (frames and warnings check a capture's aspect).
    if (path.startsWith("data:")) {
      const image = new Image();
      image.src = path;
      await image.decode();
      return { data: path, w: image.naturalWidth, h: image.naturalHeight };
    }
    const resp = await fetch(path, { cache: cacheMode, signal: AbortSignal.timeout(10000) });
    if (!resp.ok) return null;
    const data = await readAsDataUrl(await resp.blob());
    // Already decoded when it was cached.
    const size = sizes.get(path);
    if (size && cache.get(path) === data) return { data, ...size };
    // A successful HTTP response may still be an HTML error page or corrupt
    // image. Catch that before export silently substitutes an empty device.
    const image = new Image();
    image.src = data;
    await image.decode();
    return { data, w: image.naturalWidth, h: image.naturalHeight };
  } catch (error) {
    // Only a transport failure can justify a stale preview. A 404 or a
    // decode failure is a real problem with the file.
    if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) throw error;
    return null;
  }
}

export function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// The editor server can disappear while navigator.onLine is still true.
// Never start a second network request or consult another origin here.
async function cachedPreview(path: string) {
  try {
    // Even a cache-only fetch can stall. Keep this last attempt bounded
    // after the network read has already used its ten-second deadline.
    const response = await fetch(path, {
      cache: "only-if-cached",
      mode: "same-origin",
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return null;
    return await fetchAsDataUrl(await readAsDataUrl(await response.blob()));
  } catch {
    return null;
  }
}

function load(path: string, cacheMode?: RequestCache, onOfflinePreview?: () => void): Promise<boolean> {
  stale.delete(path);
  let offline = false;
  const read = fetchAsDataUrl(path, cacheMode).catch(() => {
    // A reconnect or upload may already have superseded the failed read.
    if (!onOfflinePreview || cacheMode || pending.get(path) !== task || path.startsWith("data:")) return null;
    offline = true;
    return cachedPreview(path);
  });
  const task: Promise<boolean> = read.then((loaded) => {
    // A newer read or upload has taken over, so this result may be out of date.
    if (pending.get(path) !== task) return pending.get(path) ?? !failed.has(path);
    if (offline && loaded) {
      stale.add(path);
      onOfflinePreview?.();
    }
    pending.delete(path);
    if (loaded && cache.get(path) !== loaded.data) {
      cache.set(path, loaded.data);
      sizes.set(path, { w: loaded.w, h: loaded.h });
      failed.delete(path);
      changed();
    } else if (!loaded && !cache.has(path) && !failed.has(path)) {
      failed.add(path);
      changed();
    }
    return !!loaded;
  });
  pending.set(path, task);
  return task;
}

export async function preloadImages(
  paths: string[],
  options: { retryFailed?: boolean; offlinePreview?: boolean; onOfflinePreview?: () => void } = {},
): Promise<void> {
  // Previously viewed captures can survive a reload in the HTTP cache.
  // Restrict stale reads to offline previews. Export still revalidates files.
  const mode = options.offlinePreview ? "force-cache" : undefined;
  await Promise.all(
    paths
      .filter(Boolean)
      .filter((p) => stale.has(p) || (!cache.has(p) && (options.retryFailed || !failed.has(p))))
      .map((p) => stale.has(p) ? load(p, "no-cache") : pending.get(p) ?? load(p, mode, options.onOfflinePreview)),
  );
}

// Inline images, uploads named by their content and bezels (whose URL carries
// a version) get a new address when they change.
function canChange(path: string): boolean {
  const uploads = assetUrl("image", "");
  return !path.startsWith("data:") && !path.startsWith("/frames/") &&
    !(path.startsWith(uploads) && ASSET_FILENAME.test(path.slice(uploads.length)));
}

/** Recheck visible captures now and the others when their canvas next opens. */
export async function refreshCanvasImages(paths: string[]) {
  // Even an immutable upload or bezel must be retried if it never arrived.
  for (const path of failed) stale.add(path);
  for (const path of pending.keys()) stale.add(path);
  for (const path of cache.keys()) {
    if (canChange(path)) stale.add(path);
  }
  await preloadImages(paths, { retryFailed: true });
}

/**
 * Reads images served from fixed paths again, so a capture overwritten under
 * the same name replaces the cached copy. Returns the paths that couldn't be
 * read; those keep the copy they had.
 */
export async function refreshImages(paths: string[]): Promise<string[]> {
  const targets = paths.filter(Boolean).filter(canChange);
  const read = await Promise.all(targets.map((p) => load(p, "no-cache")));
  return targets.filter((_, index) => !read[index]);
}

export function img(path: string | undefined): string {
  if (!path) return "";
  if (path.startsWith("data:")) return path;
  if (failed.has(path)) return "";
  return cache.get(path) || path;
}

export function setImage(path: string, dataUrl: string, size?: { w: number; h: number }) {
  cache.set(path, dataUrl);
  if (size) sizes.set(path, size);
  failed.delete(path);
  pending.delete(path);
  stale.delete(path);
  changed();
}

/** Natural size of a preloaded image, if known. */
export function imgSize(path: string | undefined): { w: number; h: number } | undefined {
  return path ? sizes.get(path) : undefined;
}

export function didFail(path: string | undefined): boolean {
  if (!path) return false;
  return failed.has(path);
}
