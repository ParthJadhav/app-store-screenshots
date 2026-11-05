// template/src/app/api/auto-theme/route.ts
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const screenshotsDir = path.join(process.cwd(), "public", "screenshots");
    const projectFilePath = path.join(process.cwd(), "app-store-screenshots.json");

    if (!fsSync.existsSync(screenshotsDir) || !fsSync.existsSync(projectFilePath)) {
      return NextResponse.json({ ok: false, error: "Project or screenshots not found" }, { status: 404 });
    }

    const files = (await fs.readdir(screenshotsDir))
      .filter((f) => /^slide-\d+\.png$/.test(f))
      .slice(0, 4);

    const colorMap = new Map<string, number>();

    for (const file of files) {
      try {
        const filePath = path.join(screenshotsDir, file);
        const { data, info } = await sharp(filePath)
          .resize(100, 100, { fit: "inside" })
          .raw()
          .toBuffer({ resolveWithObject: true });

        for (let i = 0; i < data.length; i += info.channels) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const brightness = (r * 299 + g * 587 + b * 114) / 1000;

          if (brightness > 20 && brightness < 235 && sat > 0.18) {
            const qr = Math.round(r / 16) * 16;
            const qg = Math.round(g / 16) * 16;
            const qb = Math.round(b / 16) * 16;
            const hex = "#" + ((1 << 24) + (qr << 16) + (qg << 8) + qb).toString(16).slice(1);
            colorMap.set(hex, (colorMap.get(hex) || 0) + sat * 2.5);
          }
        }
      } catch {}
    }

    const sorted = Array.from(colorMap.entries()).sort((a, b) => b[1] - a[1]);
    const dominantBrand = sorted.length > 0 ? sorted[0][0] : "#4F46E5";

    const isGreen =
      parseInt(dominantBrand.slice(3, 5), 16) > parseInt(dominantBrand.slice(1, 3), 16) &&
      parseInt(dominantBrand.slice(3, 5), 16) > parseInt(dominantBrand.slice(5, 7), 16);

    const isBlue =
      parseInt(dominantBrand.slice(5, 7), 16) > parseInt(dominantBrand.slice(1, 3), 16) &&
      parseInt(dominantBrand.slice(5, 7), 16) > parseInt(dominantBrand.slice(3, 5), 16);

    const isOrange =
      parseInt(dominantBrand.slice(1, 3), 16) > 160 &&
      parseInt(dominantBrand.slice(3, 5), 16) < 140;

    let chosenThemeId = "clean-light";
    if (isGreen) chosenThemeId = "emerald-sanctuary";
    else if (isBlue) chosenThemeId = "ocean-fresh";
    else if (isOrange) chosenThemeId = "warm-editorial";

    const state = JSON.parse(await fs.readFile(projectFilePath, "utf-8"));
    state.themeId = chosenThemeId;
    state.scene = undefined; // clear clashing purple sparkles

    await fs.writeFile(projectFilePath, JSON.stringify(state, null, 2), "utf-8");

    // Also update in projects/<appId> if it exists
    let appId = state.appName ? state.appName.toLowerCase().replace(/[^a-z0-9]/g, "-") : "my-app";
    const projectFolder = path.resolve(process.cwd(), "..", "projects", appId);
    if (fsSync.existsSync(projectFolder)) {
      const destJson = path.join(projectFolder, "app-store-screenshots.json");
      await fs.writeFile(destJson, JSON.stringify(state, null, 2), "utf-8");
    }

    return NextResponse.json({
      ok: true,
      themeId: chosenThemeId,
      dominantBrand,
      state,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
  }
}

