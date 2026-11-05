// template/src/app/api/auto-theme/route.ts
import { promises as fs } from "node:fs";
import * as fsSync from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";

export const dynamic = "force-dynamic";

function rgbToHsv(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;
  if (d !== 0) {
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, v };
}

export async function POST() {
  try {
    const screenshotsDir = path.join(process.cwd(), "public", "screenshots");

    if (!fsSync.existsSync(screenshotsDir)) {
      return NextResponse.json({ ok: false, error: "Screenshots directory not found" }, { status: 404 });
    }

    const files = (await fs.readdir(screenshotsDir))
      .filter((f) => /^slide-\d+\.png$/.test(f))
      .slice(0, 8);

    if (files.length === 0) {
      return NextResponse.json({
        ok: true,
        themeId: "clean-light",
        themeName: "Clean Light",
        dominantBrand: "#4F46E5",
      });
    }

    const hueBuckets = {
      green: 0,
      blue: 0,
      purple: 0,
      red: 0,
      orange: 0,
      teal: 0,
    };

    const colorMap = new Map<string, number>();

    for (const file of files) {
      try {
        const filePath = path.join(screenshotsDir, file);
        const { data, info } = await sharp(filePath)
          .resize(120, 120, { fit: "inside" })
          .raw()
          .toBuffer({ resolveWithObject: true });

        for (let i = 0; i < data.length; i += info.channels) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const { h, s, v } = rgbToHsv(r, g, b);

          // Focus on chromatic UI brand colors (buttons, icons, badges, tabs)
          // Exclude near-black, near-white, and washed-out muddy grays/table backgrounds
          if (v > 0.25 && v < 0.96 && s > 0.32) {
            const weight = s * s * v;

            if (h >= 70 && h <= 165) {
              hueBuckets.green += weight;
            } else if (h > 165 && h <= 195) {
              hueBuckets.teal += weight;
            } else if (h > 195 && h <= 255) {
              hueBuckets.blue += weight;
            } else if (h > 255 && h <= 315) {
              hueBuckets.purple += weight;
            } else if (h > 315 || h <= 15) {
              hueBuckets.red += weight;
            } else if (h > 15 && h < 55 && v > 0.55) {
              hueBuckets.orange += weight;
            }

            const qr = Math.round(r / 16) * 16;
            const qg = Math.round(g / 16) * 16;
            const qb = Math.round(b / 16) * 16;
            const hex = "#" + ((1 << 24) + (qr << 16) + (qg << 8) + qb).toString(16).slice(1);
            colorMap.set(hex, (colorMap.get(hex) || 0) + weight);
          }
        }
      } catch {}
    }

    const sortedColors = Array.from(colorMap.entries()).sort((a, b) => b[1] - a[1]);
    const dominantBrand = sortedColors.length > 0 ? sortedColors[0][0] : "#10B981";

    // Determine winning hue category
    const entries = Object.entries(hueBuckets).sort((a, b) => b[1] - a[1]);
    const topHue = entries[0][1] > 2.0 ? entries[0][0] : "none";

    let chosenThemeId = "clean-light";
    let chosenThemeName = "Clean Light";

    if (topHue === "green" || topHue === "teal") {
      chosenThemeId = "emerald-sanctuary";
      chosenThemeName = "Emerald Sanctuary";
    } else if (topHue === "blue") {
      chosenThemeId = "ocean-fresh";
      chosenThemeName = "Ocean Fresh";
    } else if (topHue === "orange") {
      chosenThemeId = "warm-editorial";
      chosenThemeName = "Warm Editorial";
    } else if (topHue === "purple") {
      chosenThemeId = "dark-bold";
      chosenThemeName = "Dark Bold";
    } else if (topHue === "red") {
      chosenThemeId = "magazine-cover-editorial";
      chosenThemeName = "Magazine Cover";
    }

    // IMPORTANT: DO NOT write to app-store-screenshots.json on disk here!
    // Direct disk writes invalidate the client React state's revision ETag and cause
    // "POST /api/project 412 Precondition Failed" errors on autosave.
    // Returning the theme here allows React to update its state cleanly and persist it
    // with the synchronized revision ETag.
    return NextResponse.json({
      ok: true,
      themeId: chosenThemeId,
      themeName: chosenThemeName,
      dominantBrand,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
  }
}
