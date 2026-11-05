// scripts/auto-theme-detector.ts
import sharp from "sharp";
import * as fs from "fs";
import * as path from "path";

export interface ExtractedPalette {
  brandColor: string;
  accentColor: string;
  bgColor: string;
  bgAltColor: string;
  fgColor: string;
  mutedColor: string;
  themeId: string;
  themeName: string;
}

/**
 * Automatically analyzes app screenshots to extract dominant brand colors,
 * high-contrast foregrounds, and harmonized background colors.
 */
export async function detectAppPalette(screenshotsDir: string): Promise<ExtractedPalette> {
  const files = fs
    .readdirSync(screenshotsDir)
    .filter((f) => /^slide-\d+\.png$/.test(f))
    .slice(0, 4);

  if (files.length === 0) {
    // Default fallback
    return {
      brandColor: "#14503C",
      accentColor: "#C5A880",
      bgColor: "#FBF8F2",
      bgAltColor: "#14503C",
      fgColor: "#11261D",
      mutedColor: "#556B60",
      themeId: "emerald-sanctuary",
      themeName: "Emerald Sanctuary",
    };
  }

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

        // Focus on brand colors: ignore pure whites, pure blacks, and desaturated grays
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
  let dominantBrand = sorted.length > 0 ? sorted[0][0] : "#14503C";

  // Check green tones (Adhkar/Islamic/Finance/Health)
  const isGreen =
    parseInt(dominantBrand.slice(3, 5), 16) > parseInt(dominantBrand.slice(1, 3), 16) &&
    parseInt(dominantBrand.slice(3, 5), 16) > parseInt(dominantBrand.slice(5, 7), 16);

  // Check blue tones
  const isBlue =
    parseInt(dominantBrand.slice(5, 7), 16) > parseInt(dominantBrand.slice(1, 3), 16) &&
    parseInt(dominantBrand.slice(5, 7), 16) > parseInt(dominantBrand.slice(3, 5), 16);

  // Check warm/orange tones
  const isOrange =
    parseInt(dominantBrand.slice(1, 3), 16) > 160 &&
    parseInt(dominantBrand.slice(3, 5), 16) < 140;

  if (isGreen) {
    return {
      brandColor: "#14503C",
      accentColor: "#C5A880",
      bgColor: "#FBF8F2",
      bgAltColor: "#14503C",
      fgColor: "#11261D",
      mutedColor: "#556B60",
      themeId: "emerald-sanctuary",
      themeName: "Emerald Sanctuary",
    };
  }

  if (isBlue) {
    return {
      brandColor: "#0284C7",
      accentColor: "#F59E0B",
      bgColor: "#F0F9FF",
      bgAltColor: "#0369A1",
      fgColor: "#0C4A6E",
      mutedColor: "#475569",
      themeId: "ocean-fresh",
      themeName: "Ocean Fresh",
    };
  }

  if (isOrange) {
    return {
      brandColor: "#EA580C",
      accentColor: "#F59E0B",
      bgColor: "#FFF7ED",
      bgAltColor: "#C2410C",
      fgColor: "#431407",
      mutedColor: "#78350F",
      themeId: "warm-editorial",
      themeName: "Warm Editorial",
    };
  }

  // Default clean elegant palette based on detected brand
  return {
    brandColor: dominantBrand,
    accentColor: dominantBrand,
    bgColor: "#F8FAFC",
    bgAltColor: dominantBrand,
    fgColor: "#0F172A",
    mutedColor: "#64748B",
    themeId: "clean-light",
    themeName: "Clean Light",
  };
}

/**
 * Automatically applies the AI-detected color scheme and theme to the active project state.
 */
export async function applyAutoThemeToProject(projectDir: string, templateDir: string) {
  const screenshotsDir = path.join(projectDir, "screenshots");
  const palette = await detectAppPalette(screenshotsDir);

  console.log(`\n🎨 AI Palette Extractor: Detected Brand Tone -> ${palette.themeName} (${palette.brandColor})`);

  // Update app-store-screenshots.json in template and project
  const templateJsonPath = path.join(templateDir, "app-store-screenshots.json");
  const projectJsonPath = path.join(projectDir, "app-store-screenshots.json");

  for (const jsonPath of [templateJsonPath, projectJsonPath]) {
    if (fs.existsSync(jsonPath)) {
      try {
        const state = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
        state.themeId = palette.themeId;
        // Remove clashing scene backgrounds (e.g. toybox sparkles)
        state.scene = undefined;

        fs.writeFileSync(jsonPath, JSON.stringify(state, null, 2), "utf-8");
      } catch {}
    }
  }

  return palette;
}

