import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the server would return for each path; null is a 404. An image is "<w>x<h>:<content>".
const files = new Map<string, string | null>();
const requests: { path: string; cache?: RequestCache }[] = [];
// Set to hold every response back until the test releases it, in any order.
let held: (() => void)[] | null = null;

vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
  requests.push({ path, cache: init?.cache });
  const body = files.get(path) ?? null;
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
  vi.resetModules();
  cache = await import("@/lib/image-cache");
});

/** How often subscribers have been told to repaint. */
const repaints = () => Number(renderToStaticMarkup(createElement(() => String(cache.useImageCache()))));

const SHOT = "/screenshots/apple/iphone/en/01.png";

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

  it("publishes a batch once, including a missing image and an unchanged last read", async () => {
    files.set(SHOT, "100x200:old");
    await cache.preloadImages([SHOT]);
    const before = repaints();
    const others = Array.from({ length: 40 }, (_, i) => `/other-${i}.png`);
    for (const path of others) files.set(path, "300x400:new");
    expect(await cache.refreshImages([...others, "/missing.png", SHOT])).toEqual(["/missing.png"]);
    expect(repaints()).toBe(before + 1);
    expect(cache.img(others[0])).toBe("data:300x400:new");
    expect(cache.didFail("/missing.png")).toBe(true);
  });

  it("shows ready images during a stalled batch and publishes direct edits immediately", async () => {
    vi.useFakeTimers();
    try {
      held = [];
      files.set(SHOT, "100x200:ready");
      const before = repaints();
      const loading = cache.preloadImages([SHOT, "/slow.png"]);
      held[0]();
      await vi.advanceTimersByTimeAsync(0);
      expect(repaints()).toBe(before);
      await vi.advanceTimersByTimeAsync(32);
      expect(repaints()).toBe(before + 1);
      expect(cache.img(SHOT)).toBe("data:100x200:ready");
      cache.setImage(SHOT, "data:100x200:edit");
      expect(repaints()).toBe(before + 2);
      held[1]();
      await loading;
      expect(repaints()).toBe(before + 3);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
