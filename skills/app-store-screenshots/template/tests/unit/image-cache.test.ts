import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the server would return for each path; null is a 404. An image is "<w>x<h>:<content>".
const files = new Map<string, string | null>();
const requests: { path: string; cache?: RequestCache }[] = [];
// Set to hold every response back until the test releases it, in any order.
let held: (() => void)[] | null = null;
let unreachable = false;

vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
  requests.push({ path, cache: init?.cache });
  const body = files.get(path) ?? null;
  if (unreachable && init?.cache !== "only-if-cached") throw new TypeError("Failed to fetch");
  if (held) await new Promise<void>((release) => held!.push(release));
  return new Response(body, { status: body === null ? 404 : 200 });
});
vi.stubGlobal("FileReader", class {
  result = "";
  onloadend = () => {};
  readAsDataURL(blob: Blob) {
    void blob.text().then((text) => { this.result = `data:${text}`; this.onloadend(); });
  }
});
vi.stubGlobal("Image", class {
  src = "";
  naturalWidth = 0;
  naturalHeight = 0;
  async decode() {
    const size = /^data:(\d+)x(\d+):/.exec(this.src);
    if (!size) throw new Error("Corrupt image");
    [this.naturalWidth, this.naturalHeight] = [Number(size[1]), Number(size[2])];
  }
});

// The cache is module state, so every test gets its own.
let cache: typeof import("@/lib/image-cache");
beforeEach(async () => {
  files.clear();
  requests.length = 0;
  held = null;
  unreachable = false;
  vi.resetModules();
  cache = await import("@/lib/image-cache");
});

/** How often subscribers have been told to repaint. */
const repaints = () => Number(renderToStaticMarkup(createElement(() => String(cache.useImageCache()))));

const SHOT = "/screenshots/apple/iphone/en/01.png";

describe("refreshCanvasImages", () => {
  it("can preview a cached capture when the server drops without an offline event", async () => {
    files.set(SHOT, "100x200:old");
    unreachable = true;
    const onOfflinePreview = vi.fn();
    await cache.preloadImages([SHOT], { onOfflinePreview });
    expect(cache.img(SHOT)).toBe("data:100x200:old");
    expect(requests.map((r) => r.cache)).toEqual([undefined, "only-if-cached"]);
    expect(onOfflinePreview).toHaveBeenCalledOnce();
    expect(await cache.refreshImages([SHOT])).toEqual([SHOT]);
    expect(requests.map((r) => r.cache)).toEqual([undefined, "only-if-cached", "no-cache"]);
    unreachable = false;
    files.set(SHOT, "300x400:new");
    await cache.refreshCanvasImages([SHOT]);
    expect(cache.img(SHOT)).toBe("data:300x400:new");
  });

  it("does not substitute cached previews for missing or corrupt files", async () => {
    const onOfflinePreview = vi.fn();
    files.set("/broken.png", "<html>");
    await cache.preloadImages([SHOT, "/broken.png"], { onOfflinePreview });
    expect(requests).toHaveLength(2);
    expect(onOfflinePreview).not.toHaveBeenCalled();
    expect(cache.didFail(SHOT)).toBe(true);
    expect(cache.didFail("/broken.png")).toBe(true);
  });

  it("allows a cached offline preview but requires fresh captures for export", async () => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT], { offlinePreview: true });
    expect(requests).toEqual([{ path: SHOT, cache: "force-cache" }]);
    files.set(SHOT, null);
    expect(await cache.refreshImages([SHOT])).toEqual([SHOT]);
    expect(requests.at(-1)).toEqual({ path: SHOT, cache: "no-cache" });
    expect(cache.img(SHOT)).toBe("data:100x200:old");
    files.set(SHOT, "300x400:new");
    await cache.refreshCanvasImages([SHOT]);
    expect(cache.img(SHOT)).toBe("data:300x400:new");
  });

  it("retries a hidden upload after reconnect without refetching good immutable files", async () => {
    const missing = "/screenshots/uploaded/0123456789abcdef.png";
    const frame = "/frames/watch.png?v=1";
    files.set(frame, "100x200:frame");
    await cache.preloadImages([missing, frame]);
    files.set(missing, "100x200:upload");
    requests.length = 0;
    await cache.refreshCanvasImages([frame]);
    expect(requests).toEqual([]);
    await cache.preloadImages([missing, frame]);
    expect(cache.img(missing)).toBe("data:100x200:upload");
    expect(requests).toEqual([{ path: missing, cache: "no-cache" }]);
  });

  it("supersedes a stalled read on reconnect", async () => {
    held = [];
    const frame = "/frames/watch.png?v=1";
    const loading = cache.preloadImages([frame]);
    files.set(frame, "100x200:frame");
    const reconnected = cache.refreshCanvasImages([frame]);
    held[1]();
    await reconnected;
    expect(cache.img(frame)).toBe("data:100x200:frame");
    held[0]();
    await loading;
    expect(cache.didFail(frame)).toBe(false);
  });

  it("defers rechecking hidden captures, including failed reads, until they are needed", async () => {
    const other = "/other.png";
    const missing = "/missing.png";
    files.set(SHOT, "100x200:open");
    files.set(other, "100x200:old");
    await cache.preloadImages([SHOT, other, missing]);
    files.set(other, "100x200:new");
    files.set(missing, "100x200:found");
    requests.length = 0;
    await cache.refreshCanvasImages([SHOT]);
    expect(requests).toEqual([{ path: SHOT, cache: "no-cache" }]);
    expect(cache.img(other)).toBe("data:100x200:old");
    await cache.preloadImages([other, missing]);
    expect(cache.img(other)).toBe("data:100x200:new");
    expect(cache.img(missing)).toBe("data:100x200:found");
    await cache.preloadImages([other, missing]);
    expect(requests).toHaveLength(3);
  });
});

describe("refreshImages", () => {
  it("replaces a capture that was overwritten under the same name, with its size", async () => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT]);
    files.set(SHOT, "300x400:new");
    const before = repaints();
    expect(await cache.refreshImages([SHOT])).toEqual([]);
    expect(cache.img(SHOT)).toBe("data:300x400:new");
    expect(cache.imgSize(SHOT)).toEqual({ w: 300, h: 400 });
    expect(repaints()).toBe(before + 1);
    // Revalidated with the server, not answered from the browser's HTTP cache.
    expect(requests.at(-1)).toEqual({ path: SHOT, cache: "no-cache" });
  });

  it("doesn't repaint when the file is the same", async () => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT]);
    const before = repaints();
    expect(await cache.refreshImages([SHOT])).toEqual([]);
    expect(requests).toHaveLength(2);
    expect(repaints()).toBe(before);
  });

  it("skips images whose content can't change under the same address", async () => {
    const fixed = ["", "data:100x200:inline", "/screenshots/uploaded/0123456789abcdef.png", "/frames/watch.png?v=1"];
    expect(await cache.refreshImages(fixed)).toEqual([]);
    expect(requests).toEqual([]);
    // A file someone put in the uploads folder by hand has no hash in its name.
    files.set("/screenshots/uploaded/home.png", "100x200:home");
    await cache.refreshImages(["/screenshots/uploaded/home.png"]);
    expect(requests).toHaveLength(1);
  });

  it.each([["missing", null], ["corrupt", "<html>"]])("reports a %s file and keeps the copy it has", async (_, body) => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT]);
    files.set(SHOT, body);
    const before = repaints();
    expect(await cache.refreshImages([SHOT])).toEqual([SHOT]);
    expect(cache.img(SHOT)).toBe("data:100x200:old");
    expect(cache.didFail(SHOT)).toBe(false);
    expect(repaints()).toBe(before);
  });

  it("marks a file it never had as failed, and clears that once the file is there", async () => {
    expect(await cache.refreshImages([SHOT])).toEqual([SHOT]);
    expect(cache.didFail(SHOT)).toBe(true);
    files.set(SHOT, "100x200:added");
    expect(await cache.refreshImages([SHOT])).toEqual([]);
    expect(cache.didFail(SHOT)).toBe(false);
    expect(cache.img(SHOT)).toBe("data:100x200:added");
  });

  it("keeps the newest read when an older one finishes last", async () => {
    held = [];
    files.set(SHOT, "100x200:old");
    const older = cache.preloadImages([SHOT]);
    files.set(SHOT, "300x400:new");
    const newer = cache.refreshImages([SHOT]);
    held[1]();
    await newer;
    held[0]();
    await older;
    expect(cache.img(SHOT)).toBe("data:300x400:new");
    expect(cache.imgSize(SHOT)).toEqual({ w: 300, h: 400 });
  });

  it("an older read that finishes first waits for the newest", async () => {
    held = [];
    files.set(SHOT, "100x200:old");
    const older = cache.preloadImages([SHOT]);
    files.set(SHOT, "300x400:new");
    void cache.refreshImages([SHOT]);
    let settled = false;
    void older.then(() => { settled = true; });
    held[0]();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).toBe(false);
    held[1]();
    await older;
    expect(cache.img(SHOT)).toBe("data:300x400:new");
  });

  it("an image set while a read is under way wins over it", async () => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT]);
    held = [];
    files.set(SHOT, "300x400:new");
    const read = cache.refreshImages([SHOT]);
    cache.setImage(SHOT, "data:500x600:set", { w: 500, h: 600 });
    held[0]();
    expect(await read).toEqual([]);
    expect(cache.img(SHOT)).toBe("data:500x600:set");
    expect(cache.imgSize(SHOT)).toEqual({ w: 500, h: 600 });
  });
});
