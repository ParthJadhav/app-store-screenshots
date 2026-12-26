// A slow but working link (50 KB/s) gets the time its image needs; a server
// that never answers still can't hold an import forever.
const BASE_TIMEOUT_MS = 15_000;
const SLOWEST_BYTES_PER_MS = 50;
// A dropped connection gets a minute to come back. Uploads are named by their
// content, so sending one again after a lost reply stores nothing twice.
const RETRY_WINDOW_MS = 60_000;
const RETRY_WAITS_MS = [1000, 2000, 4000, 8000, 15_000, 15_000, 15_000];

/** The server couldn't be reached in time, so other uploads would fail too. */
export class UploadUnreachableError extends Error {}

/** Waits out a retry pause, or less if the browser comes back online first. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}

/**
 * Stores an image through the editor's server and returns the address to save
 * in the project, or undefined once `current` says nobody wants it any more.
 * Only a missing endpoint (a static export) keeps the image inline: any other
 * failure throws, because an inline image is sent again with every later save.
 */
export async function uploadImage(dataUrl: string, current: () => boolean, onRetry?: () => void): Promise<string | undefined> {
  const body = JSON.stringify({ dataUrl });
  let retryUntil: number | undefined;
  const unreachable = () => new UploadUnreachableError("The editor's server can't be reached, so the image wasn't saved. Check your connection and try again.");
  for (let attempt = 0; current(); attempt++) {
    // Include time spent sending retries, including after a suspended tab
    // wakes up. A slow request already in flight can still finish.
    if (retryUntil !== undefined && Date.now() > retryUntil) throw unreachable();
    const signal = AbortSignal.timeout(BASE_TIMEOUT_MS + Math.ceil(body.length / SLOWEST_BYTES_PER_MS));
    const reply = await fetch("/api/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal,
    }).then(async (resp) => {
      // A rejected upload stays rejected even if its error body was lost.
      const text = await resp.text().catch(() => null);
      if (text === null && resp.ok) return null;
      return { status: resp.status, text: text ?? "" };
    }).catch(() => null);

    if (reply?.status === 404) return dataUrl;
    // 502 to 504 come from a proxy or tunnel whose own connection dropped.
    if (reply && ![502, 503, 504].includes(reply.status)) {
      const { ok, path, error } = parse(reply.text);
      if (reply.status >= 200 && reply.status < 300 && ok === true && typeof path === "string" && path) return path;
      if (reply.status >= 400 && reply.status < 500) throw new Error(error || "Image upload was rejected");
      throw new Error(`The server couldn't save the image (${error || `HTTP ${reply.status}`})`);
    }
    if (signal.aborted) throw new UploadUnreachableError("The upload took too long, so the image wasn't saved. Check your connection and try again.");
    retryUntil ??= Date.now() + RETRY_WINDOW_MS;
    const remaining = retryUntil - Date.now();
    if (attempt === RETRY_WAITS_MS.length || remaining <= 0) throw unreachable();
    if (attempt === 0) onRetry?.();
    await pause(Math.min(remaining, RETRY_WAITS_MS[attempt]));
  }
}

function parse(text: string): { ok?: boolean; path?: string; error?: string } {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
}
