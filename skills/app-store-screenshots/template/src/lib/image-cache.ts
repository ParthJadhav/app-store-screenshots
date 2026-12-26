"use client";
import { useSyncExternalStore } from "react";
import { ASSET_FILENAME, assetUrl } from "./uploaded-assets";

// Pre-loads images as base64 data URIs so html-to-image exports without
// non-deterministic image fetch races. Always use img(path) in render.

const cache = new Map<string, string>();
// Natural pixel size of each cached image, so frames can check a capture's aspect.
const sizes = new Map<string, { w: number; h: number }>();
// Only a successfully decoded response can validate the copy in cache.
const etags = new Map<string, string>();
const failed = new Set<string>();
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

async function fetchAsDataUrl(path: string, cacheMode?: RequestCache): Promise<{ data: string; w: number; h: number; etag?: string } | null> {
  try {
    // A capture saved inline in the project is already a data URI: just decode
    // it, so its size is known (frames and warnings check a capture's aspect).
    if (path.startsWith("data:")) {
      const image = new Image();
      image.src = path;
      await image.decode();
      return { data: path, w: image.naturalWidth, h: image.naturalHeight };
    }
    // A browser cache hit still gives fetch the entire file to read and
    // encode. Ask explicitly so a 304 can reuse our decoded copy instead.
    const validator = cacheMode === "no-cache" ? etags.get(path) : undefined;
    const resp = await fetch(path, {
      cache: cacheMode,
      signal: AbortSignal.timeout(10000),
      headers: validator ? { "If-None-Match": validator } : undefined,
    });
    const size = sizes.get(path);
    const cached = cache.get(path);
    if (resp.status === 304 && validator && cached && size) return { data: cached, ...size, etag: validator };
    if (!resp.ok) return null;
    // Avoid custom request headers on cross-origin URLs (CORS preflight).
    const header = /^\/(?!\/)/.test(path) && !resp.redirected ? resp.headers.get("etag") : null;
    // Only reuse a single quoted validator. A wildcard would match even a replaced file.
    const etag = header && /^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"$/.test(header) ? header : undefined;
    const data = await readAsDataUrl(await resp.blob());
    // Already decoded when it was cached.
    if (size && cached === data) return { data, ...size, etag };
    // A successful HTTP response may still be an HTML error page or corrupt
    // image. Catch that before export silently substitutes an empty device.
    const image = new Image();
    image.src = data;
    await image.decode();
    if (etag) return { data, etag, w: image.naturalWidth, h: image.naturalHeight };
    return { data, w: image.naturalWidth, h: image.naturalHeight };
  } catch {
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

function load(path: string, cacheMode?: RequestCache): Promise<boolean> {
  const task: Promise<boolean> = fetchAsDataUrl(path, cacheMode).then((loaded) => {
    // A newer read or upload has taken over, so this result may be out of date.
    if (pending.get(path) !== task) return pending.get(path) ?? !failed.has(path);
    pending.delete(path);
    if (loaded?.etag) etags.set(path, loaded.etag);
    else if (loaded) etags.delete(path);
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
  options: { retryFailed?: boolean } = {},
): Promise<void> {
  await Promise.all(
    paths
      .filter(Boolean)
      .filter((p) => !cache.has(p) && (options.retryFailed || !failed.has(p)))
      .map((p) => pending.get(p) ?? load(p)),
  );
}

// Inline images, uploads named by their content and bezels (whose URL carries
// a version) get a new address when they change.
function canChange(path: string): boolean {
  const uploads = assetUrl("image", "");
  return !path.startsWith("data:") && !path.startsWith("/frames/") &&
    !(path.startsWith(uploads) && ASSET_FILENAME.test(path.slice(uploads.length)));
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
  etags.delete(path);
  if (size) sizes.set(path, size);
  failed.delete(path);
  pending.delete(path);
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
