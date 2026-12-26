import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { bundleZip } from "@/lib/export-zip";

describe("bundleZip", () => {
  it("matches the original ZIP byte for byte across multiple parts and a short tail", async () => {
    const zip = new JSZip();
    const png = new Uint8Array(2 * 1024 * 1024 + 73);
    for (let i = 0; i < png.length; i++) png[i] = i % 251;
    zip.file("日本語/01.png", png);
    zip.file("en/02.png", png.subarray(42, 1200));
    const blob = await bundleZip(zip, new AbortController().signal);
    expect(blob.type).toBe("application/zip");
    const bytes = Buffer.from(await blob.arrayBuffer());
    expect(bytes.equals(await zip.generateAsync({ type: "nodebuffer" }))).toBe(true);
    const result = await JSZip.loadAsync(bytes, { checkCRC32: true });
    expect((await result.file("en/02.png")!.async("uint8array")).length).toBe(1158);
  });

  it("rejects a cancelled stream even if no data has arrived yet", async () => {
    const zip = new JSZip().file("01.png", new Uint8Array(1024));
    const controller = new AbortController();
    const running = bundleZip(zip, controller.signal);
    controller.abort();
    await expect(running).rejects.toBe(controller.signal.reason);
    await expect(bundleZip(zip, controller.signal)).rejects.toBe(controller.signal.reason);
  });

  it("propagates a failed entry without returning a partial archive", async () => {
    const zip = new JSZip().file("01.png", new Uint8Array(1024));
    zip.file("02.png", Promise.reject(new Error("unavailable")));
    await expect(bundleZip(zip, new AbortController().signal)).rejects.toThrow("unavailable");
  });
});
