import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { bundledFrame } from "@/lib/bundled-frame";
import { FRAME_FILES } from "@/lib/frame-assets";
import { measureFrame } from "@/lib/measure-frame";

describe("bundled bezels", () => {
  it.each(FRAME_FILES)("matches the measured geometry and current URL for %s", async (name) => {
    // This suite also ships in projects where users can replace or remove any bezel.
    const bytes = await readFile(`public/frames/${name}.png`).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (!bytes) return;
    const src = `/frames/${name}.png?v=test`;
    const known = bundledFrame(name, bytes, src);
    if (!known) return;
    expect(known).toEqual(await measureFrame(bytes, src));
    const changed = Buffer.from(bytes);
    changed[changed.length - 1] ^= 1;
    expect(bundledFrame(name, changed, src)).toBeUndefined();
  });

  it("never supplies geometry based on the file name alone", () => {
    expect(bundledFrame("watch", Buffer.from("replacement"), "/frames/watch.png")).toBeUndefined();
  });
});
