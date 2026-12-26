"use client";
// Canvas → 24-bit RGB PNG bytes (see png-rgb.ts for why not toDataURL).
// Encoding a full-size export is ~100ms of filtering and deflate, so it runs
// on a small worker pool: exports keep rendering the next screen meanwhile.
// Without workers, or if one fails, the same encoder runs inline.
import { encodeRgbPixels } from "./png-rgb";

type Job = {
  worker: Worker;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  resolve: (png: Uint8Array) => void;
  reject: (error: unknown) => void;
  release: () => void;
};
type Result = { id: number; png?: Uint8Array; error?: string };

let pool: Worker[] | null = null;
let nextWorker = 0;
let nextId = 0;
const jobs = new Map<number, Job>();

function encodeInline(job: Job) {
  // Export canvases are private and never redrawn once encoding starts.
  // Only read a second time if the worker failed after taking the buffer.
  try {
    const pixels = job.ctx.getImageData(0, 0, job.width, job.height).data;
    encodeRgbPixels(pixels, job.width, job.height).then(job.resolve, job.reject);
  } catch (error) {
    job.reject(error);
  }
}

function retireWorker(worker: Worker) {
  worker.terminate();
  pool = (pool || []).filter((w) => w !== worker);
  for (const job of jobs.values()) {
    if (job.worker !== worker) continue;
    job.release();
    encodeInline(job);
  }
}

function workers(): Worker[] {
  if (pool) return pool;
  pool = [];
  try {
    const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < size; i++) {
      const worker = new Worker(new URL("./png-worker.ts", import.meta.url));
      worker.onmessage = ({ data }: MessageEvent<Result>) => {
        const job = jobs.get(data.id);
        if (!job) return;
        job.release();
        if (data.png) job.resolve(data.png);
        else encodeInline(job);
      };
      // A worker that fails to load or crashes leaves the pool, and its jobs
      // finish inline instead of leaving the export waiting forever.
      worker.onerror = (event) => {
        event.preventDefault();
        retireWorker(worker);
      };
      worker.onmessageerror = () => retireWorker(worker);
      pool.push(worker);
    }
  } catch {
    // Keep any workers that did start; an empty pool means inline encoding.
  }
  return pool;
}

export function encodeCanvasPng(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Uint8Array> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas 2D context unavailable"));
  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const available = workers();
  if (!available.length) return encodeRgbPixels(pixels, width, height);
  const id = nextId++;
  const worker = available[nextWorker++ % available.length];
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => retireWorker(worker), 15000);
    // On cancellation release the fallback canvas immediately.
    // A late response is ignored, and a silent worker won't retry this job inline.
    const release = () => {
      clearTimeout(timeout);
      jobs.delete(id);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      release();
      reject(signal?.reason);
    };
    jobs.set(id, { worker, ctx, width, height, resolve, reject, release });
    signal?.addEventListener("abort", onAbort, { once: true });
    try { worker.postMessage({ id, pixels, width, height }, [pixels.buffer]); }
    catch { retireWorker(worker); }
  });
}
