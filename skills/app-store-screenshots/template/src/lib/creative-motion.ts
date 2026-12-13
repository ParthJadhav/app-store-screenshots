export type Motion = "Breathe" | "Drift";
export const SECONDS = 6;
export const FPS = 30;

// Preview and encode use the same continuous path. A full cycle ends at
// phase 1, which is also frame zero of the next loop.
export function drawMotion(ctx: CanvasRenderingContext2D, art: HTMLCanvasElement, motion: Motion, phase: number) {
  const { width, height } = ctx.canvas;
  const angle = phase * Math.PI * 2;
  const scale = motion === "Breathe" ? 1 + 0.018 * (1 - Math.cos(angle)) : 1.04;
  const dx = motion === "Drift" ? 0.016 * Math.sin(angle) : 0;
  const dy = motion === "Drift" ? 0.012 * Math.cos(angle) : 0;
  ctx.drawImage(art, width * ((1 - scale) / 2 + dx), height * ((1 - scale) / 2 + dy), width * scale, height * scale);
}

export async function encodeMotion(art: HTMLCanvasElement, motion: Motion, width: number, height: number,
  signal: AbortSignal, onProgress: (percent: number) => void) {
  // Only load the MP4 muxer when a user chooses video export.
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo, QUALITY_HIGH } = await import("mediabunny");
  if (!await canEncodeVideo("avc", { width, height, frameRate: FPS, quality: QUALITY_HIGH })) {
    throw new Error("H.264 encoding at this size is unavailable. Try Chrome with hardware acceleration enabled. PNG export is still available.");
  }
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas rendering unavailable.");
  ctx.imageSmoothingQuality = "high";
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: "avc", quality: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: FPS });
  const frames = FPS * SECONDS;
  try {
    await output.start();
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      drawMotion(ctx, art, motion, i / frames);
      await source.add(i / FPS, 1 / FPS);
      onProgress(Math.floor(100 * (i + 1) / frames));
    }
    source.close();
    await output.finalize();
    return new Blob([output.target.buffer!], { type: "video/mp4" });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
  }
}
