import { createHash } from "node:crypto";
import type { FrameFile, MeasuredFrame } from "./frame-assets";

// Measurements of the exact PNGs shipped in public/frames. A new finish,
// another model or an older scaffold automatically uses the live measurement.
const bundled: Partial<Record<FrameFile, Omit<MeasuredFrame, "src"> & { sha256: string }>> = {
  "duo-inner-landscape": {
    sha256: "bd684d4cd2b68756ca008c158b9c0cbfeeb134bf3b5e481b3d0dd02d783211f1",
    width: 3093, height: 2247, screen: { x: 120, y: 120, w: 2853, h: 2007 },
    radius: 164, radii: [164, 164, 160, 164],
  },
  "duo-inner-portrait": {
    sha256: "1c7d543f4eb14730580a0321476d3cfed7b28d5f1b4f46507e3867f70537cb5e",
    width: 2247, height: 3093, screen: { x: 120, y: 120, w: 2007, h: 2853 },
    radius: 164, radii: [164, 160, 164, 164],
  },
  "duo-outer-landscape": {
    sha256: "6b6072d9076ccd2e8c66835b1a92d8b2e72293caf4b3d18b81db868557f10eb2",
    width: 2194, height: 1574, screen: { x: 80, y: 88, w: 2034, h: 1398 },
    radius: 178, radii: [178, 178, 24, 24],
  },
  "duo-outer-portrait": {
    sha256: "f972a6062a0ca2bef2186d61366beaf746a7725a34a4bfa1dabc4410d7c0dbdf",
    width: 1574, height: 2194, screen: { x: 88, y: 80, w: 1398, h: 2034 },
    radius: 178, radii: [24, 178, 178, 24],
  },
  "ipad-portrait": {
    sha256: "0f995b4f4f48ea4f50f4da416eb18979ca4b0987a653158730a3b272901c2cc6",
    width: 2300, height: 3000, screen: { x: 118, y: 124, w: 2064, h: 2752 },
    radius: 61, radii: [61, 61, 61, 61],
  },
  "iphone-portrait": {
    sha256: "13fc8a8f0bc612f50c00d073b12aefa87bce1e4618fbdd3aa882438ae171e2be",
    width: 1470, height: 3000, screen: { x: 75, y: 66, w: 1320, h: 2868 },
    radius: 191, radii: [191, 191, 188, 191],
  },
  "mac": {
    sha256: "5c6d84b8ab1675647a5e71bd2434372ef018b2026ae6dc6185ae15ee7a80a27c",
    width: 3540, height: 2300, screen: { x: 329, y: 218, w: 2880, h: 1864 },
    radius: 34, radii: [34, 34, 0, 0],
  },
  "tv": {
    sha256: "0c2797508febf471e8ea30bc894885795955369ca88784d7a509eefa59eab169",
    width: 4300, height: 2780, screen: { x: 103, y: 119, w: 3840, h: 2160 },
    radius: 3, radii: [3, 3, 3, 3],
  },
  "watch": {
    sha256: "1607594897886fa37ff7385071ce352e272859808183cbad3bc58db3635eca08",
    width: 600, height: 960, screen: { x: 89, y: 223, w: 422, h: 514 },
    radius: 116, radii: [116, 116, 116, 116],
  },
};

export function bundledFrame(name: FrameFile, bytes: Buffer, src: string): MeasuredFrame | undefined {
  const known = bundled[name];
  if (!known) return;
  const { sha256, ...geometry } = known;
  if (createHash("sha256").update(bytes).digest("hex") === sha256) return { src, ...geometry };
}
