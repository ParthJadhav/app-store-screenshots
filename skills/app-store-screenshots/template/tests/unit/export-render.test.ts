import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderSlide, waitForPaint } from "@/lib/export-render";

// A page small enough to hide. A canvas holds one value, for the last thing drawn on it.
const PIXEL = { blank: 10, probe: 20, fill: 30, capture: 40 };
const SVG = "data:image/svg+xml;charset=utf-8,";

vi.mock("html-to-image", () => ({
  toSvg: async () => SVG + encodeURIComponent('<svg><img src="capture.png"/></svg>'),
}));

let page: FakePage;
let captureOnScreen: boolean;

/** Like a browser: no animation frames and no image decoding while hidden. */
class FakePage extends EventTarget {
  hidden = false;
  frames = 0;
  listeners = new Set<unknown>();
  private parked: (() => void)[] = [];

  addEventListener(...args: Parameters<EventTarget["addEventListener"]>) {
    this.listeners.add(args[1]);
    super.addEventListener(...args);
  }
  removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
    this.listeners.delete(args[1]);
    super.removeEventListener(...args);
  }
  whenShown(work: () => void) {
    if (this.hidden) this.parked.push(work);
    else work();
  }
  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event("visibilitychange"));
    if (!hidden) for (const work of this.parked.splice(0)) work();
  }
  createElement() {
    let pixel = 0;
    const canvas = {
      get pixel() { return pixel; },
      getContext: () => ({
        clearRect: () => { pixel = 0; },
        fillRect: () => { pixel = PIXEL.fill; },
        createLinearGradient: () => ({ addColorStop: () => {} }),
        drawImage: (source: { pixel: number }) => { pixel = source.pixel; },
        getImageData: () => ({ data: [pixel, pixel, pixel, pixel] }),
      }),
    };
    return canvas;
  }
}

class FakeImage {
  onload = () => {};
  private url = "";
  get src() { return this.url; }
  set src(url: string) {
    this.url = url;
    setTimeout(() => this.onload());
  }
  get pixel() {
    const markup = decodeURIComponent(this.url);
    if (markup.includes("linear-gradient")) return PIXEL.probe;
    return markup.includes("capture.png") && captureOnScreen ? PIXEL.capture : PIXEL.blank;
  }
  decode() {
    return new Promise<void>((resolve) => page.whenShown(resolve));
  }
}

const box = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
const slide = {
  getBoundingClientRect: () => box,
  querySelectorAll: () => [{
    complete: true,
    dataset: {},
    naturalWidth: 100,
    naturalHeight: 100,
    pixel: 255,
    getAttribute: () => "capture.png",
    getBoundingClientRect: () => box,
    decode: () => new Promise<void>((resolve) => page.whenShown(resolve)),
  }],
} as unknown as HTMLElement;

/** Follow a promise without waiting for it. */
function track(work: Promise<unknown>) {
  const result = { state: "waiting" };
  work.then(() => { result.state = "done"; }, (error: Error) => { result.state = error.message; });
  return result;
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  page = new FakePage();
  captureOnScreen = true;
  vi.stubGlobal("document", page);
  vi.stubGlobal("Image", FakeImage);
  const callbacks: ((() => void) | null)[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    const frame = callbacks.push(callback) - 1;
    setTimeout(() => page.whenShown(() => {
      page.frames++;
      callbacks[frame]?.();
    }), 16);
    return frame;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => { callbacks[frame] = null; });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("waitForPaint", () => {
  it("goes on without animation frames while the page is hidden", async () => {
    page.setHidden(true);
    const paint = track(waitForPaint());
    await pass(500);
    expect(paint.state).toBe("done");
    expect(page.frames).toBe(0);
    expect(page.listeners.size).toBe(0);
  });

  it("goes on when the page is hidden during the wait", async () => {
    const paint = track(waitForPaint());
    await pass(5);
    page.setHidden(true);
    await pass(500);
    expect(paint.state).toBe("done");
    expect(page.listeners.size).toBe(0);
  });

  it("waits for two real frames while the page is visible, however late they are", async () => {
    const late: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => late.push(callback));
    const paint = track(waitForPaint());
    for (let frame = 0; frame < 2; frame++) {
      // Hidden and back before the fallback runs: still a frame's turn.
      page.setHidden(true);
      await pass(10);
      page.setHidden(false);
      await pass(5000);
      expect(paint.state).toBe("waiting");
      late.shift()!();
      await pass(0);
    }
    expect(paint.state).toBe("done");
    expect(page.listeners.size).toBe(0);
  });
});

describe("renderSlide", () => {
  it("finishes a screen while the page stays hidden", async () => {
    page.setHidden(true);
    const render = track(renderSlide(slide, 100, 100));
    await pass(2000);
    expect(render.state).toBe("done");
    expect(page.listeners.size).toBe(0);
  });

  it("doesn't count hidden time towards the drawing limit", async () => {
    captureOnScreen = false;
    const render = track(renderSlide(slide, 100, 100));
    await pass(2000);
    page.setHidden(true);
    await pass(9000);
    page.setHidden(false);
    await pass(1000);
    expect(render.state).toBe("waiting");
    captureOnScreen = true;
    await pass(500);
    expect(render.state).toBe("done");
    expect(page.listeners.size).toBe(0);
  });

  it("still fails a capture that isn't drawn within 8 visible seconds", async () => {
    captureOnScreen = false;
    const render = track(renderSlide(slide, 100, 100));
    await pass(7500);
    expect(render.state).toBe("waiting");
    await pass(1000);
    expect(render.state).toBe("1 image(s) did not finish rendering. Check the screenshots and retry.");
    expect(page.listeners.size).toBe(0);
  });

  it("can be cancelled while the page is hidden", async () => {
    captureOnScreen = false;
    const cancel = new AbortController();
    const render = track(renderSlide(slide, 100, 100, undefined, cancel.signal));
    await pass(1000);
    page.setHidden(true);
    await pass(1000);
    expect(render.state).toBe("waiting");
    cancel.abort(new Error("Cancelled"));
    await pass(500);
    expect(render.state).toBe("Cancelled");
    expect(page.listeners.size).toBe(0);
  });
});
