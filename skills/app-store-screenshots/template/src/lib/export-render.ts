"use client";
// Rasterises one export slide to PNG.
//
// WHY THIS IS NOT JUST `toPng(node)`
// ----------------------------------
// html-to-image serialises the node into an SVG <foreignObject>, loads that SVG
// as an image and draws it to a canvas exactly once. WebKit (Safari, and any
// WebKit-based browser) decodes the <img> data URLs *nested inside* an SVG
// image asynchronously, kicked off by the first paint. That single draw can
// therefore capture the headline, background and CSS device frame while every
// screenshot is still blank, with no error. Whether it wins the race depends on
// image size and machine load, so a different slide failed on each export and a
// 4K render could fail where 1080p passed. Chrome paints nested data URLs on the
// first draw, which is why the bug looked intermittent.
//
// THE FIX
// -------
// 1. Embed only the images inside the captured slide. A connected deck renders
//    every screen side by side; embedding all of them made each SVG N× larger.
// 2. Render a blank baseline, then settle any raster bezels in isolation.
//    Keep their pixels in the baseline used to verify the screenshots.
// 3. Draw the real SVG repeatedly until every visible image region differs from
//    that baseline and two consecutive draws are identical. Only then export.
//    If an image never shows up within the timeout, report it instead of
//    silently shipping a blank device.
import { toSvg } from "html-to-image";
import { encodeCanvasPng } from "./png-encode";

const SETTLE_POLL_MS = 50;
const SETTLE_TIMEOUT_MS = 8000;
const HIDDEN_WAIT_MS = 50;
const FINGERPRINT_SIZE = 12;
/** Too little of an image to tell whether it was painted, such as a phone's rounded corner. */
const MIN_VISIBLE_SHARE = 0.05;
const BLANK_GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const SVG_PREFIX = "data:image/svg+xml;charset=utf-8,";

type Box = { x: number; y: number; w: number; h: number };
type Sample = Box & { full?: Box; bezel: boolean };

export type RenderedSlide = {
  /** Draw the settled slide at the given export size as opaque 24-bit PNG bytes. */
  toPng: (w: number, h: number) => Promise<Uint8Array>;
};

/**
 * Wait for `work`, or only a short time while the page is hidden: browsers stop
 * animation frames there, and may put off decoding images, until it is shown.
 */
function waitUnlessHidden(work: Promise<unknown>): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden) timer = setTimeout(done, HIDDEN_WAIT_MS);
    };
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      resolve();
    };
    document.addEventListener("visibilitychange", update);
    update();
    work.then(done, done);
  });
}

function nextFrame(): Promise<void> {
  let frame = 0;
  const painted = new Promise((resolve) => { frame = requestAnimationFrame(resolve); });
  return waitUnlessHidden(painted).then(() => cancelAnimationFrame(frame));
}

/**
 * Wait two animation frames, so React's render and the browser's layout and
 * paint of a just-mounted node settle before it is captured. One frame is
 * occasionally not enough on slower machines.
 */
export const waitForPaint = () => nextFrame().then(nextFrame);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      void waitUnlessHidden(image.decode()).then(() => resolve(image));
    };
    image.onerror = () => reject(new Error("Couldn't load the rendered slide"));
    image.src = src;
  });
}

function intersects(a: DOMRect, b: DOMRect) {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
}

// html-to-image encodes XMLSerializer output with encodeURIComponent. Work
// directly on that string so the probes never decode and re-encode megabytes
// of embedded captures. Escaped text in the XML cannot start an image tag.
const IMG = encodeURIComponent("<img ");
const TAG_END = encodeURIComponent(">");
const SRC = encodeURIComponent(' src="');
const QUOTE = encodeURIComponent('"');
const BEZEL = encodeURIComponent(' data-export-check="full"');
const SVG_END = encodeURIComponent("</svg>");

export function imageProbes(svg: string) {
  if (!svg.startsWith(SVG_PREFIX) || !svg.endsWith(SVG_END)) throw new Error("Could not verify images in the rendered slide.");
  let blank = "";
  let bezels = "";
  let cursor = 0;
  for (let start = svg.indexOf(IMG); start !== -1; start = svg.indexOf(IMG, cursor)) {
    const end = svg.indexOf(TAG_END, start);
    if (end === -1) throw new Error("Could not verify images in the rendered slide.");
    const tag = svg.slice(start, end);
    const src = tag.indexOf(SRC);
    const before = svg.slice(cursor, start);
    let empty = tag;
    if (src !== -1) {
      const value = src + SRC.length;
      const close = tag.indexOf(QUOTE, value);
      if (close === -1) throw new Error("Could not verify images in the rendered slide.");
      empty = tag.slice(0, value) + encodeURIComponent(BLANK_GIF) + tag.slice(close);
    }
    blank += before + empty;
    bezels += before + (empty.includes(BEZEL) ? tag : empty);
    cursor = end;
  }
  blank += svg.slice(cursor);
  bezels += svg.slice(cursor);
  const highlight = (mode: "frames" | "images") => {
    const target = mode === "frames" ? "[data-export-frame]" : 'img:not([data-export-check="full"])';
    const style = `<style>${target}{background:linear-gradient(red,cyan)!important}</style>`;
    return blank.slice(0, -SVG_END.length) + encodeURIComponent(style) + SVG_END;
  };
  return { blank, bezels, highlight };
}

function createContext(width: number, height: number, readBack = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", readBack ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  return { canvas, ctx };
}

// Downsampled pixels of each box: cheap to compare, sensitive to "is it there".
function fingerprint(source: HTMLCanvasElement, boxes: Sample[], scratch: CanvasRenderingContext2D) {
  const read = (b: Box) => {
    scratch.clearRect(0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
    scratch.drawImage(source, b.x, b.y, b.w, b.h, 0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
    return scratch.getImageData(0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE).data.join(",");
  };
  // A dark screen may match the device background throughout its center.
  // Include the edges, where its controls or status bar can still be visible.
  return boxes.map((b) => b.full ? read(b) + "|" + read(b.full) : read(b));
}

// Does the image have visible pixels in its inner 60% ("opaque-center"), only
// nearer its edges ("edges-only"), or none at all ("empty")? Sampled from the
// decoded image itself at fingerprint resolution.
function alphaCoverage(
  image: HTMLImageElement,
  scratch: CanvasRenderingContext2D,
): "opaque-center" | "edges-only" | "empty" {
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  if (!w || !h) return "opaque-center";
  const hasAlpha = (sx: number, sy: number, sw: number, sh: number) => {
    scratch.clearRect(0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
    scratch.drawImage(image, sx, sy, sw, sh, 0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE);
    const data = scratch.getImageData(0, 0, FINGERPRINT_SIZE, FINGERPRINT_SIZE).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 8) return true;
    return false;
  };
  try {
    if (hasAlpha(w * 0.2, h * 0.2, w * 0.6, h * 0.6)) return "opaque-center";
    return hasAlpha(0, 0, w, h) ? "edges-only" : "empty";
  } catch {
    // Unreadable (e.g. tainted) images keep the original inner-box check.
    return "opaque-center";
  }
}

export async function renderSlide(
  el: HTMLElement,
  width: number,
  height: number,
  backgroundColor = "#ffffff",
  signal?: AbortSignal,
): Promise<RenderedSlide> {
  const root = el.getBoundingClientRect();
  const sx = width / (root.width || width);
  const sy = height / (root.height || height);
  const isVisible = (node: Element) => intersects(node.getBoundingClientRect(), root);

  const visible = Array.from(el.querySelectorAll("img")).filter(
    (image) => !!image.getAttribute("src") && isVisible(image),
  );
  await Promise.all(visible.map(async (image) => {
    // An image that hasn't loaded would look empty below and skip its check.
    if (!image.complete) {
      await new Promise((resolve) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      });
    }
    await waitUnlessHidden(image.decode());
  }));

  signal?.throwIfAborted();
  const { ctx: scratch } = createContext(FINGERPRINT_SIZE, FINGERPRINT_SIZE, true);

  // Inner 60% of each visible image, in canvas pixels. The inset keeps bezels,
  // rounded corners and overlapping frames out of the comparison. An image
  // whose own centre is see-through (the iPhone mockup around an empty screen,
  // a ring-shaped logo overlay) would look "missing" there even when painted,
  // so those are checked over their full box instead, as are frames marked
  // data-export-check="full" whose middle is covered by the screen layer.
  // Images with no visible pixels at all, or barely on this screen, are skipped.
  const boxes = visible
    .map((image): Sample | null => {
      const coverage = alphaCoverage(image, scratch);
      if (coverage === "empty") return null;
      const bezel = image.dataset.exportCheck === "full";
      const inset = coverage === "opaque-center" && !bezel ? 0.2 : 0;
      const r = image.getBoundingClientRect();
      const left = Math.max(r.left, root.left);
      const top = Math.max(r.top, root.top);
      const w = (Math.min(r.right, root.right) - left) * sx;
      const h = (Math.min(r.bottom, root.bottom) - top) * sy;
      if (Math.min(w / (r.width * sx), h / (r.height * sy)) < MIN_VISIBLE_SHARE) return null;
      return {
        bezel,
        full: inset ? { x: (left - root.left) * sx, y: (top - root.top) * sy, w, h } : undefined,
        x: (left - root.left) * sx + w * inset,
        y: (top - root.top) * sy + h * inset,
        w: w * (1 - inset * 2),
        h: h * (1 - inset * 2),
      };
    })
    .filter((b): b is Sample => !!b && b.w >= 2 && b.h >= 2);

  const svg = await toSvg(el, {
    width,
    height,
    cacheBust: false,
    backgroundColor,
    filter: (node) => !(node instanceof HTMLImageElement) || isVisible(node),
  });

  signal?.throwIfAborted();
  const { canvas, ctx } = createContext(width, height);
  const draw = (image: HTMLImageElement) => {
    signal?.throwIfAborted();
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
  };

  // The screenshot may be missing even when a rounded bezel paints over its
  // corners. Verify the bezels first, then use that settled view as the
  // screenshot baseline. Both passes share the same canvas and time budget.
  // Only visible time counts: a hidden tab may not paint until it is shown.
  let deadline = performance.now() + SETTLE_TIMEOUT_MS;
  let hiddenAt = document.hidden ? performance.now() : null;
  const onVisibilityChange = () => {
    if (document.hidden) {
      hiddenAt ??= performance.now();
    } else if (hiddenAt !== null) {
      deadline += performance.now() - hiddenAt;
      hiddenAt = null;
    }
  };
  const settle = async (src: string, baseline: (string | undefined)[]) => {
    const image = await loadImage(src);
    let prev: string[] | null = null;
    for (;;) {
      draw(image);
      const cur = fingerprint(canvas, boxes, scratch);
      const missing = cur.filter((fp, i) => fp === baseline[i]).length;
      const stable = prev !== null && cur.every((fp, i) => fp === prev![i]);
      if (stable && missing === 0) return cur;
      if ((hiddenAt ?? performance.now()) >= deadline) {
        throw new Error(missing
          ? `${missing} image(s) did not finish rendering. Check the screenshots and retry.`
          : "The slide did not finish rendering. Retry the export.");
      }
      prev = cur;
      await nextFrame();
      await sleep(SETTLE_POLL_MS);
    }
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  try {
    if (boxes.length > 0) {
      const probes = imageProbes(svg);
      draw(await loadImage(probes.blank));
      const blank = fingerprint(canvas, boxes, scratch);
      const baseline: (string | undefined)[] = [...blank];
      // An image's bounding box can reach this screen when none of its pixels do:
      // a tilted phone or a magnifier next door, or a bezel behind an opaque
      // screen that fills the crop. Paint a colour where each image sits, so its
      // transforms and clipping still apply, and check only those it shows for.
      // Frames get their own pass because the screen in front would hide them.
      // Never infer visibility from a potentially late WebKit image decode.
      // A browser that hides canvas pixels from scripts reads every draw the same;
      // a box then stays in the check unless a plain fill proves it can be read.
      const gradient = ctx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, "red");
      gradient.addColorStop(1, "cyan");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      const filled = fingerprint(canvas, boxes, scratch);
      for (const mode of ["frames", "images"] as const) {
        const probed = (b: Sample) => b.bezel === (mode === "frames");
        if (!boxes.some(probed)) continue;
        draw(await loadImage(probes.highlight(mode)));
        const probe = fingerprint(canvas, boxes, scratch);
        boxes.forEach((b, i) => {
          if (probed(b) && probe[i] === blank[i] && filled[i] !== blank[i]) baseline[i] = undefined;
        });
      }
      if (boxes.some((b, i) => b.bezel && baseline[i] !== undefined) && boxes.some((b) => !b.bezel)) {
        const painted = await settle(probes.bezels, baseline.map((fp, i) => boxes[i].bezel ? fp : undefined));
        boxes.forEach((b, i) => {
          if (!b.bezel && baseline[i] !== undefined) baseline[i] = painted[i];
        });
      }
      await settle(svg, baseline);
    } else {
      draw(await loadImage(svg));
    }
  } finally {
    document.removeEventListener("visibilitychange", onVisibilityChange);
  }

  return {
    toPng: (w, h) => {
      if (w === width && h === height) return encodeCanvasPng(canvas, signal);
      const { canvas: out, ctx: octx } = createContext(w, h);
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = "high";
      // Cover, not stretch: some slots differ from the canvas aspect by a few
      // percent (Apple Watch 422×514 → 312×390), and stretching would squash
      // the device frame. Cover trims the same few pixels off the edges instead.
      const scale = Math.max(w / width, h / height);
      const dw = width * scale;
      const dh = height * scale;
      octx.drawImage(canvas, (w - dw) / 2, (h - dh) / 2, dw, dh);
      return encodeCanvasPng(out, signal);
    },
  };
}
