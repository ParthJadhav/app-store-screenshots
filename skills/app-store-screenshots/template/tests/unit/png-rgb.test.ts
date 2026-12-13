import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { encodeRgbPixels } from "../../src/lib/png-rgb";

// A gradient with noise exercises every PNG row filter.
function testImage(width: number, height: number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = (x * 7 + y) & 0xff;
      rgba[i + 1] = (y * 5) & 0xff;
      rgba[i + 2] = ((x ^ y) * 13) & 0xff;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

describe("encodeRgbPixels", () => {
  it("writes a 24-bit PNG with no alpha channel, as Google Play requires", async () => {
    const png = await encodeRgbPixels(testImage(8, 8), 8, 8);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const meta = await sharp(png).metadata();
    expect(meta).toMatchObject({ format: "png", width: 8, height: 8, channels: 3, hasAlpha: false });
  });

  it("round-trips every pixel through an independent decoder", async () => {
    const width = 97;
    const height = 41;
    const rgba = testImage(width, height);
    const png = await encodeRgbPixels(rgba, width, height);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width, height, channels: 3 });
    const expected = new Uint8Array(width * height * 3);
    for (let s = 0, d = 0; s < rgba.length; s += 4, d += 3) {
      expected[d] = rgba[s];
      expected[d + 1] = rgba[s + 1];
      expected[d + 2] = rgba[s + 2];
    }
    expect(Buffer.compare(data, Buffer.from(expected))).toBe(0);
  });

  it("drops alpha rather than premultiplying it", async () => {
    const rgba = new Uint8ClampedArray([200, 100, 50, 0, 10, 20, 30, 128]);
    const { data } = await sharp(await encodeRgbPixels(rgba, 2, 1)).raw().toBuffer({ resolveWithObject: true });
    expect([...data]).toEqual([200, 100, 50, 10, 20, 30]);
  });
});
