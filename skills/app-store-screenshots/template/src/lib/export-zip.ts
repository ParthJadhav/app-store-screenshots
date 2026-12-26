import type JSZip from "jszip";

// JSZip's accumulate() concatenates a second, archive-sized Uint8Array before
// copying it into a Blob. Hand the browser small immutable pieces as we go.
const PART_BYTES = 1024 * 1024;

export async function bundleZip(zip: JSZip, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  const stream = zip.generateInternalStream({ type: "uint8array" });
  const parts: Blob[] = [];
  let chunks: BlobPart[] = [];
  let bytes = 0;

  function flush() {
    if (!bytes) return;
    parts.push(new Blob(chunks));
    chunks = [];
    bytes = 0;
  }

  await new Promise<void>((resolve, reject) => {
    stream.on("data", (chunk) => {
      try {
        // The export may have been cancelled before the stream started.
        signal.throwIfAborted();
        chunks.push(chunk as BlobPart);
        bytes += chunk.byteLength;
        if (bytes >= PART_BYTES) flush();
      } catch (error) {
        stream.pause();
        reject(error);
      }
    }).on("error", reject).on("end", resolve).resume();
  });
  signal.throwIfAborted();
  flush();
  return new Blob(parts, { type: "application/zip" });
}
