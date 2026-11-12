import type { Device, IphoneFrameStyle, Orientation, Platform, Scene, ScreenshotFontId, SlideLayout, Theme, ThemeId } from "./types";

// ---------- Canvas dimensions (design at largest required resolution) ----------
export const CANVAS: Record<Device, { w: number; h: number; wL?: number; hL?: number }> = {
  iphone:        { w: 1320, h: 2868 },
  ipad:          { w: 2064, h: 2752 },
  // iPhone Duo, exactly as App Store Connect lists them (checked 7 Oct 2026).
  // The displays are not scalings of each other, so each is its own canvas.
  "duo-outer":           { w: 1398, h: 2034 },
  "duo-outer-landscape": { w: 2034, h: 1398 },
  "duo-inner":           { w: 2007, h: 2853 },
  "duo-inner-landscape": { w: 2853, h: 2007 },
  // Apple TV is 16:9 landscape-only. Design at 4K; 1920x1080 is a clean 2x downscale.
  tvos:          { w: 3840, h: 2160 },
  // Apple Watch: design at the largest slot Apple accepts (Ultra 422x514) so every
  // smaller size is a downscale rather than an upscale.
  watchos:       { w: 422, h: 514 },
  // CarPlay has NO App Store screenshot slot of its own - see EXPORT_SIZES below.
  // It is submitted in an iPhone slot, which accepts landscape, so the canvas is
  // the 6.9" iPhone size turned sideways to fit a wide head unit.
  carplay:       { w: 2868, h: 1320 },
  // Mac App Store is landscape-only 16:10. Design at 2880x1800; every other Mac
  // slot is an exact 16:10 downscale.
  mac:           { w: 2880, h: 1800 },
  android:       { w: 1080, h: 1920 },
  "android-7":   { w: 1200, h: 1920, wL: 1920, hL: 1200 },
  "android-10":  { w: 1600, h: 2560, wL: 2560, hL: 1600 },
  "feature-graphic": { w: 1024, h: 500 },
  // App Store creative assets, the size of Apple's own templates.
  "creative-universal": { w: 5244, h: 2950 },
  "creative-header":    { w: 3840, h: 1646 },
  "creative-search":    { w: 3840, h: 2560 },
};

// ---------- Export sizes per device ----------
export type ExportSize = { label: string; w: number; h: number };

export const EXPORT_SIZES: Record<Device, ExportSize[]> = {
  iphone: [
    { label: '6.9"', w: 1320, h: 2868 },
    { label: '6.5"', w: 1284, h: 2778 },
    { label: '6.3"', w: 1206, h: 2622 },
    { label: '6.1"', w: 1125, h: 2436 },
  ],
  ipad: [
    { label: '13" iPad',       w: 2064, h: 2752 },
    { label: '12.9" iPad Pro', w: 2048, h: 2732 },
  ],
  // App Store Connect lists exactly one size per Duo display and orientation.
  "duo-outer":           [{ label: "Outer portrait",  w: 1398, h: 2034 }],
  "duo-outer-landscape": [{ label: "Outer landscape", w: 2034, h: 1398 }],
  "duo-inner":           [{ label: "Inner portrait",  w: 2007, h: 2853 }],
  "duo-inner-landscape": [{ label: "Inner landscape", w: 2853, h: 2007 }],
  // App Store Connect display type APP_APPLE_TV. Verified 18 Aug 2026 via
  // `asc screenshots sizes --all`; these are the only accepted dimensions.
  tvos: [
    { label: "4K (3840 x 2160)", w: 3840, h: 2160 },
    { label: "HD (1920 x 1080)", w: 1920, h: 1080 },
  ],
  // Apple Watch display types, all verified the same way:
  //   APP_WATCH_ULTRA 410x502 + 422x514 | SERIES_10 416x496
  //   SERIES_7 396x484 | SERIES_4 368x448 | SERIES_3 312x390
  watchos: [
    { label: "Ultra (422 x 514)",    w: 422, h: 514 },
    { label: "Ultra (410 x 502)",    w: 410, h: 502 },
    { label: "Series 10 (416x496)",  w: 416, h: 496 },
    { label: "Series 7 (396 x 484)", w: 396, h: 484 },
    { label: "Series 4 (368 x 448)", w: 368, h: 448 },
    { label: "Series 3 (312 x 390)", w: 312, h: 390 },
  ],
  // 🚨 CarPlay has NO display type in App Store Connect - confirmed against its own
  // metadata, not documentation: `asc screenshots sizes --all` lists APPLE_TV,
  // VISION_PRO, DESKTOP, IPAD*, IPHONE*, WATCH* and nothing for CarPlay. A CarPlay
  // app ships inside its iPhone app, so a CarPlay shot is submitted in an iPhone
  // slot. These are therefore the iPhone sizes on purpose, in landscape (every
  // iPhone slot accepts both orientations).
  carplay: [
    { label: '6.9" landscape', w: 2868, h: 1320 },
    { label: '6.5" landscape', w: 2778, h: 1284 },
    { label: '6.3" landscape', w: 2622, h: 1206 },
    { label: '6.1" landscape', w: 2436, h: 1125 },
  ],
  // App Store Connect display type APP_DESKTOP (Mac App Store). These four
  // 16:10 sizes are the only accepted dimensions.
  mac: [
    { label: "2880 x 1800", w: 2880, h: 1800 },
    { label: "2560 x 1600", w: 2560, h: 1600 },
    { label: "1440 x 900",  w: 1440, h: 900 },
    { label: "1280 x 800",  w: 1280, h: 800 },
  ],
  android:       [{ label: "Phone",          w: 1080, h: 1920 }],
  "android-7":   [{ label: '7" Portrait',    w: 1200, h: 1920 }],
  "android-10":  [{ label: '10" Portrait',   w: 1600, h: 2560 }],
  "feature-graphic": [{ label: "Feature Graphic", w: 1024, h: 500 }],
  // One universal asset covers both the product page header and search results.
  "creative-universal": [{ label: "Universal", w: 5244, h: 2950 }],
  "creative-header":    [{ label: "Header", w: 3840, h: 1646 }],
  // Search results take any 3:2 size from 1920x1280 to 3840x2560.
  "creative-search": [
    { label: "Search (3840 x 2560)", w: 3840, h: 2560 },
    { label: "Search (1920 x 1280)", w: 1920, h: 1280 },
  ],
};

// Landscape sizes (tablets only)
export const EXPORT_SIZES_LANDSCAPE: Partial<Record<Device, ExportSize[]>> = {
  "android-7":  [{ label: '7" Landscape',  w: 1920, h: 1200 }],
  "android-10": [{ label: '10" Landscape', w: 2560, h: 1600 }],
};

// Targets whose two orientations are separate decks (and separate devices),
// so portrait and landscape keep independent compositions.
export const ORIENTATION_PAIRS: Partial<Record<Device, Record<Orientation, Device>>> = {
  "duo-outer":           { portrait: "duo-outer", landscape: "duo-outer-landscape" },
  "duo-outer-landscape": { portrait: "duo-outer", landscape: "duo-outer-landscape" },
  "duo-inner":           { portrait: "duo-inner", landscape: "duo-inner-landscape" },
  "duo-inner-landscape": { portrait: "duo-inner", landscape: "duo-inner-landscape" },
};

export function supportsLandscape(device: Device): boolean {
  return device in EXPORT_SIZES_LANDSCAPE || device in ORIENTATION_PAIRS;
}

/** The device holding `device`'s deck in `orientation`; itself when orientation is just a canvas flip. */
export function deviceForOrientation(device: Device, orientation: Orientation): Device {
  return ORIENTATION_PAIRS[device]?.[orientation] ?? device;
}

/** Orientation a paired device is fixed to; otherwise the project's orientation. */
export function orientationOf(device: Device, orientation: Orientation): Orientation {
  const pair = ORIENTATION_PAIRS[device];
  if (!pair) return orientation;
  return pair.landscape === device ? "landscape" : "portrait";
}

export type CreativeDevice = "creative-universal" | "creative-header" | "creative-search";

export function isCreative(device: Device): device is CreativeDevice {
  return device.startsWith("creative-");
}

type Box = { x: number; y: number; w: number; h: number };

// "Art Safe Area" layer of Apple's static creative asset templates, measured in
// canvas pixels from the Photoshop files linked on developer.apple.com/app-store/
// asset-best-practices (downloaded 7 Oct 2026). Keep focal art and copy inside.
// `crops` preview how the universal asset may be trimmed in each placement.
// Apple does not publish that crop, so these are centred cover crops at each
// placement's own aspect: guides only, never applied to the export.
export const CREATIVE_SPECS: Record<CreativeDevice, { safe: Box; crops: { label: string; aspect: number }[] }> = {
  "creative-universal": {
    safe: { x: 1921, y: 660, w: 1402, h: 962 },
    crops: [
      { label: "Header crop", aspect: 3840 / 1646 },
      { label: "Search crop", aspect: 3 / 2 },
    ],
  },
  "creative-header": { safe: { x: 1097, y: 493, w: 1646, h: 661 }, crops: [] },
  "creative-search": { safe: { x: 836, y: 765, w: 2168, h: 1030 }, crops: [] },
};

/** Centred cover crop of a `cW`×`cH` canvas at `aspect` (w/h). */
export function centredCrop(cW: number, cH: number, aspect: number): Box {
  const w = Math.min(cW, cH * aspect);
  const h = w / aspect;
  return { x: (cW - w) / 2, y: (cH - h) / 2, w, h };
}

export function getExportSizes(device: Device, orientation: Orientation): ExportSize[] {
  if (orientation === "landscape") {
    return EXPORT_SIZES_LANDSCAPE[device] || EXPORT_SIZES[device];
  }
  return EXPORT_SIZES[device];
}

// ---------- Frame aspect ratios ----------
export const MK_RATIO    = 1022 / 2082; // iPhone PNG mockup
export const ANDROID_PHONE_RATIO = 9 / 19.5; // Android modern phone aspect ratio
export const TAB_P_RATIO = 0.667;        // tablet portrait
export const TAB_L_RATIO = 1.5;          // tablet landscape
export const IPAD_RATIO  = 0.770;        // iPad
export const TV_RATIO    = 16 / 9;       // Apple TV - landscape only
export const WATCH_RATIO = 422 / 514;    // Apple Watch Ultra, the largest accepted slot
// CarPlay head units vary by vehicle and Apple ships five presets in CarPlay
// Simulator.app/Contents/Resources/VehicleConfigs: Minimum 748x456, Standard 800x480,
// Widescreen 1920x720, Portrait 900x1200, Standard Video Playback 1920x1080.
// "Standard" is the default here; change this constant to target another.
export const CARPLAY_RATIO = 800 / 480;
// Mac window: a 16:10 content area under a title bar MAC_TITLE_BAR x the content
// height tall, so a 16:10 capture (the Mac App Store's own aspect) fills the
// window without being cropped.
export const MAC_TITLE_BAR = 0.045;
export const MAC_RATIO = 16 / (10 * (1 + MAC_TITLE_BAR));

// iPhone Duo capture aspects (screen w/h), from the exact sizes above.
export const DUO_OUTER_SCREEN = 1398 / 2034;
export const DUO_INNER_SCREEN = 2007 / 2853;

// iPhone mockup screen overlay (pre-measured)
export const PHONE_SCREEN = {
  L: (52 / 1022) * 100,
  T: (46 / 2082) * 100,
  W: (918 / 1022) * 100,
  H: (1990 / 2082) * 100,
  RX: (126 / 918) * 100,
  RY: (126 / 1990) * 100,
};

// ---------- Width formula helpers ----------
export function phoneW(cW: number, cH: number, clamp = 0.84) {
  return Math.min(clamp, 0.72 * (cH / cW) * MK_RATIO);
}
export function phoneWSmall(cW: number, cH: number) {
  return phoneW(cW, cH, 0.66);
}
export function androidPhoneW(cW: number, cH: number, clamp = 0.84) {
  // Balanced 72% width: fills the horizontal space cleanly while preserving safe headline headroom
  return Math.min(clamp, 0.72);
}
export function androidPhoneWSmall(cW: number, cH: number) {
  return Math.min(0.64, 0.58);
}

export function tabletPW(cW: number, cH: number, clamp = 0.80) {
  return Math.min(clamp, 0.72 * (cH / cW) * TAB_P_RATIO);
}
export function tabletLW(cW: number, cH: number, clamp = 0.62) {
  return Math.min(clamp, 0.75 * (cH / cW) * TAB_L_RATIO);
}
export function ipadW(cW: number, cH: number, clamp = 0.75) {
  return Math.min(clamp, 0.72 * (cH / cW) * IPAD_RATIO);
}
// Clamped low so a 16:9 device clears the 0.28-height caption block on a 16:9 canvas.
export function tvW(cW: number, cH: number, clamp = 0.58) {
  return Math.min(clamp, 0.72 * (cH / cW) * TV_RATIO);
}
export function watchW(cW: number, cH: number, clamp = 0.52) {
  return Math.min(clamp, 0.72 * (cH / cW) * WATCH_RATIO);
}
// Height-bound on the wide canvas: the head unit must clear the caption block.
export function carPlayW(cW: number, cH: number, clamp = 0.86) {
  return Math.min(clamp, 0.58 * (cH / cW) * CARPLAY_RATIO);
}
// Width that makes a frame of `aspect` take `heightFrac` of the canvas height.
export function frameFitW(aspect: number, heightFrac: number, clamp: number) {
  return (cW: number, cH: number) => Math.min(clamp, heightFrac * (cH / cW) * aspect);
}
// Contained like the TV: height-bound so the window clears the caption block
// above or below it on the 16:10 canvas.
export function macW(cW: number, cH: number, clamp = 0.86) {
  return Math.min(clamp, 0.58 * (cH / cW) * MAC_RATIO);
}

// ---------- Themes ----------
export const DEFAULT_THEME_ID: ThemeId = "clean-light";

export const DEFAULT_SCREENSHOT_FONT_ID: ScreenshotFontId = "template-default";

// Family used for a font imported through the toolbar. The matching @font-face
// is injected into <head> by the editor (see screenshot-editor.tsx), so it sits
// in document.styleSheets where html-to-image can embed it into exports.
export const IMPORTED_FONT_FAMILY = "ImportedScreenshotFont";

export const SCREENSHOT_FONTS: Record<ScreenshotFontId, { name: string; family: string }> = {
  // Inherit the editor's Inter (next/font in app/layout.tsx), which is what the
  // canvas rendered before fonts were selectable, so existing decks don't shift.
  "template-default": { name: "Inter (default)", family: "inherit" },
  "system-sans": {
    name: "System Sans",
    family: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  "template-serif": { name: "Georgia", family: "Georgia, 'Times New Roman', serif" },
  // Named system fonts ship with macOS; elsewhere they fall back to the listed
  // alternatives, so export on the machine whose fonts you designed with.
  "avenir-next": { name: "Avenir Next", family: '"Avenir Next", Avenir, sans-serif' },
  "helvetica-neue": { name: "Helvetica Neue", family: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  "futura": { name: "Futura", family: "Futura, 'Trebuchet MS', sans-serif" },
  "baskerville": { name: "Baskerville", family: "Baskerville, 'Baskerville Old Face', Georgia, serif" },
  "palatino": { name: "Palatino", family: "Palatino, 'Palatino Linotype', 'Book Antiqua', serif" },
  "optima": { name: "Optima", family: "Optima, Candara, 'Segoe UI', sans-serif" },
  "american-typewriter": { name: "American Typewriter", family: '"American Typewriter", "Courier New", serif' },
  // Only offered once a font has been imported; the name shown comes from the file.
  "self-hosted": { name: "Imported font", family: `"${IMPORTED_FONT_FAMILY}", sans-serif` },
};

export const THEMES: Record<string, Theme> = {
  "app-yuka": {
    id: "app-yuka",
    name: "Yuka (Organic Scanner)",
    bg: "#FBF9F4",
    bgAlt: "#14503C",
    fg: "#1F2937",
    fgAlt: "#FBF9F4",
    accent: "#10B981",
    accentAlt: "#D97706",
    muted: "#4B5563",
  },
  "app-revolut": {
    id: "app-revolut",
    name: "Revolut (Neo-Fintech)",
    bg: "#08090E",
    bgAlt: "#00D632",
    fg: "#F9FAFB",
    fgAlt: "#08090E",
    accent: "#00D632",
    accentAlt: "#3B82F6",
    muted: "#9CA3AF",
  },
  "app-linear": {
    id: "app-linear",
    name: "Linear (Swiss Modernist)",
    bg: "#F5F5F3",
    bgAlt: "#0E0E10",
    fg: "#0E0E10",
    fgAlt: "#F5F5F3",
    accent: "#5E6AD2",
    accentAlt: "#FF5722",
    muted: "#6B7280",
  },
  "app-blinkist": {
    id: "app-blinkist",
    name: "Blinkist (Warm Editorial)",
    bg: "#F8EFE4",
    bgAlt: "#2C1E18",
    fg: "#2C1E18",
    fgAlt: "#F8EFE4",
    accent: "#E67E22",
    accentAlt: "#227093",
    muted: "#7A6458",
  },
  "app-duolingo": {
    id: "app-duolingo",
    name: "Duolingo (Playful Pop)",
    bg: "#F0FDF4",
    bgAlt: "#58CC02",
    fg: "#1E293B",
    fgAlt: "#FFFFFF",
    accent: "#58CC02",
    accentAlt: "#FFC800",
    muted: "#64748B",
  },
  "app-airbnb": {
    id: "app-airbnb",
    name: "Airbnb (Clean Minimal)",
    bg: "#FAFAFA",
    bgAlt: "#222222",
    fg: "#222222",
    fgAlt: "#FAFAFA",
    accent: "#FF385C",
    accentAlt: "#008489",
    muted: "#717171",
  },
  "app-raycast": {
    id: "app-raycast",
    name: "Raycast (Cyber Obsidian)",
    bg: "#0B0C10",
    bgAlt: "#FF6363",
    fg: "#F0F2F5",
    fgAlt: "#0B0C10",
    accent: "#FF6363",
    accentAlt: "#6C5CE7",
    muted: "#8892B0",
  },
  "emerald-sanctuary": {
    id: "emerald-sanctuary",
    name: "Emerald Sanctuary",
    bg: "#FBF8F2",
    bgAlt: "#14503C",
    fg: "#11261D",
    fgAlt: "#FBF8F2",
    accent: "#14503C",
    accentAlt: "#C5A880",
    muted: "#556B60",
  },
  "clean-light": {
    id: "clean-light",
    name: "Clean Light",
    bg: "#F6F1EA",
    bgAlt: "#171717",
    fg: "#171717",
    fgAlt: "#F6F1EA",
    accent: "#5B7CFA",
    muted: "#6B7280",
  },
  "dark-bold": {
    id: "dark-bold",
    name: "Dark Bold",
    bg: "#0B1020",
    bgAlt: "#F8FAFC",
    fg: "#F8FAFC",
    fgAlt: "#0B1020",
    accent: "#8B5CF6",
    muted: "#94A3B8",
  },
  "warm-editorial": {
    id: "warm-editorial",
    name: "Warm Editorial",
    bg: "#F7E8DA",
    bgAlt: "#2B1D17",
    fg: "#2B1D17",
    fgAlt: "#F7E8DA",
    accent: "#D97706",
    muted: "#7C5A47",
  },
  "ocean-fresh": {
    id: "ocean-fresh",
    name: "Ocean Fresh",
    bg: "#E0F2FE",
    bgAlt: "#0C4A6E",
    fg: "#0C4A6E",
    fgAlt: "#E0F2FE",
    accent: "#0284C7",
    muted: "#475569",
  },
  "bloom-roast": {
    id: "bloom-roast",
    name: "Bloom Roast",
    bg: "#F2ECE2",
    bgAlt: "#24352F",
    fg: "#1D2420",
    fgAlt: "#FFF7EA",
    accent: "#B8794A",
    muted: "#65736B",
  },
  // Named style presets. Flat palettes for the basic renderer; the deep spec in
  // style-prompts/<id>.md still drives fonts, backgrounds, and decoration.
  "hand-drawn-editorial-tasks": {
    id: "hand-drawn-editorial-tasks",
    name: "Hand-Drawn Editorial",
    bg: "#F5EFDF",
    bgAlt: "#1B2336",
    fg: "#1B2336",
    fgAlt: "#F5EFDF",
    accent: "#B53A24",
    accentAlt: "#F26A50",
    muted: "#5A6275",
  },
  "retro-rubberhose-mascot": {
    id: "retro-rubberhose-mascot",
    name: "Retro Rubberhose",
    bg: "#F4E6CC",
    bgAlt: "#5C3A1E",
    fg: "#2A2118",
    fgAlt: "#F4E6CC",
    accent: "#B23A2A",
    accentAlt: "#F2BB46",
    muted: "#6E5236",
  },
  "moody-curated-dating": {
    id: "moody-curated-dating",
    name: "Moody Curated",
    bg: "#1F1C1A",
    bgAlt: "#F4EBDD",
    fg: "#F4EBDD",
    fgAlt: "#1F1C1A",
    accent: "#E8B97A",
    accentAlt: "#7A4F2A",
    muted: "#B8AFA2",
  },
  "paper-sticker-skeuomorphic": {
    id: "paper-sticker-skeuomorphic",
    name: "Paper Sticker",
    bg: "#F8F0E2",
    bgAlt: "#8FBE7C",
    fg: "#1F2A44",
    fgAlt: "#1F2A44",
    accent: "#2B6CB0",
    accentAlt: "#1E3F7A",
    muted: "#6B6457",
  },
  "dreamy-pastel-couples": {
    id: "dreamy-pastel-couples",
    name: "Dreamy Pastel",
    bg: "#F5E0F0",
    bgAlt: "#1B2240",
    fg: "#1B2240",
    fgAlt: "#F5E0F0",
    accent: "#5B3FC8",
    accentAlt: "#C9B6F2",
    muted: "#5E5A7A",
  },
  "glossy-3d-kbeauty-creator": {
    id: "glossy-3d-kbeauty-creator",
    name: "Glossy 3D K-Beauty",
    bg: "#3B266B",
    bgAlt: "#F4EEFB",
    fg: "#FFFFFF",
    fgAlt: "#3B266B",
    accent: "#FBE254",
    accentAlt: "#7B3FD0",
    muted: "#C9B8E8",
  },
  "liquid-glass-aurora": {
    id: "liquid-glass-aurora",
    name: "Liquid Glass Aurora",
    bg: "#F4F1FB",
    bgAlt: "#1B1730",
    fg: "#16131F",
    fgAlt: "#F4F1FB",
    accent: "#4A2FC0",
    accentAlt: "#B9A8FF",
    muted: "#4A4660",
  },
  "swiss-grid-bold": {
    id: "swiss-grid-bold",
    name: "Swiss Grid Bold",
    bg: "#F2F1EC",
    bgAlt: "#0E0E0C",
    fg: "#0E0E0C",
    fgAlt: "#F2F1EC",
    accent: "#C23B00",
    accentAlt: "#FF4F00",
    muted: "#5E5D57",
  },
  "neon-athletic-night": {
    id: "neon-athletic-night",
    name: "Neon Athletic Night",
    bg: "#0A0B0D",
    bgAlt: "#D4FF3A",
    fg: "#F4F5F0",
    fgAlt: "#0A0B0D",
    accent: "#D4FF3A",
    accentAlt: "#0A0B0D",
    muted: "#A3A8AF",
  },
  "magazine-cover-editorial": {
    id: "magazine-cover-editorial",
    name: "Magazine Cover",
    bg: "#F1EBE1",
    bgAlt: "#7A2320",
    fg: "#1A1714",
    fgAlt: "#F6EFE3",
    accent: "#7A2320",
    accentAlt: "#F1D9C9",
    muted: "#4A423A",
  },
  "candy-pop-social": {
    id: "candy-pop-social",
    name: "Candy Pop Social",
    bg: "#C6F135",
    bgAlt: "#2B44F0",
    fg: "#16121F",
    fgAlt: "#FFFFFF",
    accent: "#2B44F0",
    accentAlt: "#FFE23D",
    muted: "#4A3F5C",
  },
  "soft-clay-wellness": {
    id: "soft-clay-wellness",
    name: "Soft Clay Wellness",
    bg: "#EFE7DA",
    bgAlt: "#3A2B3A",
    fg: "#3A2E27",
    fgAlt: "#F3EBDD",
    accent: "#9A4B31",
    accentAlt: "#E6A585",
    muted: "#6E5A4C",
  },
  "midnight-glow-pro": {
    id: "midnight-glow-pro",
    name: "Midnight Glow Pro",
    bg: "#07080B",
    bgAlt: "#F4F5F8",
    fg: "#F4F5F8",
    fgAlt: "#0B0C12",
    accent: "#B3AFFF",
    accentAlt: "#3B38C8",
    muted: "#B4B9C6",
  },
  "risograph-zine": {
    id: "risograph-zine",
    name: "Risograph Zine",
    bg: "#F4F0E6",
    bgAlt: "#321871",
    fg: "#3255A4",
    fgAlt: "#F4F0E6",
    accent: "#C8006A",
    accentAlt: "#FF8FD0",
    muted: "#5E4E7A",
  },
  "bento-keynote-grid": {
    id: "bento-keynote-grid",
    name: "Bento Keynote",
    bg: "#F5F5F7",
    bgAlt: "#1D1D1F",
    fg: "#1D1D1F",
    fgAlt: "#F5F5F7",
    accent: "#B4441C",
    accentAlt: "#FF9F6B",
    muted: "#5E5E63",
  },
  "toybox-primary": {
    id: "toybox-primary",
    name: "Toybox Primary",
    bg: "#FFF6E6",
    bgAlt: "#3FA9F5",
    fg: "#1F1A4D",
    fgAlt: "#1F1A4D",
    accent: "#6236D9",
    accentAlt: "#1F1A4D",
    muted: "#5B5480",
  },
  "quiet-japandi": {
    id: "quiet-japandi",
    name: "Quiet Japandi",
    bg: "#F3F0EA",
    bgAlt: "#1E1D1B",
    fg: "#1E1D1B",
    fgAlt: "#F3F0EA",
    accent: "#C8321E",
    accentAlt: "#E8836F",
    muted: "#4E4B46",
  },
  "vintage-travel-poster": {
    id: "vintage-travel-poster",
    name: "Vintage Travel Poster",
    bg: "#4B2E4F",
    bgAlt: "#F1E4C8",
    fg: "#F1E4C8",
    fgAlt: "#1C1A17",
    accent: "#E8B04A",
    accentAlt: "#A8401C",
    muted: "#D8C6A6",
  },
};

export function themeById(themeId: string | undefined): Theme {
  return THEMES[themeId || ""] || THEMES[DEFAULT_THEME_ID];
}

export function hasTheme(themeId: string | undefined): boolean {
  return !!themeId && !!THEMES[themeId];
}

export const STORAGE_KEY = "app-store-screenshots:project:v1";
// v3 adds the iPhone Duo and App Store creative decks. Older editors reject
// a v3 project instead of loading decks they cannot render.
export const PROJECT_SCHEMA_VERSION = 3;

// Toolbar platform tabs, in menu order. The platform is also the top-level
// export folder (ios/…, macos/…, android/…). Mac gets its own tab because App
// Store Connect lists macOS as a separate platform with its own screenshot set.
export const PLATFORM_DEVICES: Record<Platform, Device[]> = {
  ios: [
    "iphone", "ipad",
    "duo-outer", "duo-outer-landscape", "duo-inner", "duo-inner-landscape",
    "tvos", "watchos", "carplay",
    "creative-universal", "creative-header", "creative-search",
  ],
  macos: ["mac"],
  android: ["android", "android-7", "android-10", "feature-graphic"],
};

export const DEVICE_LABEL: Record<Device, string> = {
  iphone: "iPhone",
  ipad: "iPad",
  "duo-outer": "iPhone Duo outer",
  "duo-outer-landscape": "iPhone Duo outer (landscape)",
  "duo-inner": "iPhone Duo inner",
  "duo-inner-landscape": "iPhone Duo inner (landscape)",
  tvos: "Apple TV",
  watchos: "Apple Watch",
  carplay: "CarPlay (iPhone slot)",
  mac: "Mac",
  android: "Android Phone",
  "android-7": 'Android 7" Tablet',
  "android-10": 'Android 10" Tablet',
  "feature-graphic": "Feature Graphic",
  "creative-universal": "Creative: universal",
  "creative-header": "Creative: header",
  "creative-search": "Creative: search",
};

// Friendly labels for slide layouts (used in dropdowns)
export const LAYOUT_LABEL: Record<SlideLayout, string> = {
  hero: "Hero",
  "device-bottom": "Device bottom",
  "device-top": "Device top",
  "two-devices": "Two devices",
  "no-device": "No device",
  "split-landscape": "Split (landscape)",
  "feature-graphic": "Feature graphic",
};

// Short description shown under each layout name
export const LAYOUT_HINT: Record<SlideLayout, string> = {
  hero: "Headline above, device at bottom",
  "device-bottom": "Headline top, device anchored below",
  "device-top": "Flipped — device on top",
  "two-devices": "Layered back + front phones",
  "no-device": "Big standalone headline",
  "split-landscape": "Caption left, device right",
  "feature-graphic": "1024×500 Play Store banner",
};

// On iPhone Duo the second device is the same phone in its other state.
const DUO_PAIR_LABEL = "Folded + open";
const DUO_PAIR_HINT = "The same phone closed and opened, side by side";

/** Layout name for a device's deck. */
export function layoutLabel(layout: SlideLayout, device: Device): string {
  return layout === "two-devices" && device.startsWith("duo-") ? DUO_PAIR_LABEL : LAYOUT_LABEL[layout];
}

/** Layout description for a device's deck. */
export function layoutHint(layout: SlideLayout, device: Device): string {
  return layout === "two-devices" && device.startsWith("duo-") ? DUO_PAIR_HINT : LAYOUT_HINT[layout];
}

export type TopAppPreset = {
  id: string;
  name: string;
  tagline: string;
  themeId: string;
  fontId: ScreenshotFontId;
  scene: Scene;
};

export const TOP_APP_PRESETS: TopAppPreset[] = [
  {
    id: "app-yuka",
    name: "Yuka · Organic Health Scanner",
    tagline: "Warm stone, deep pine, emerald status badge, Swiss grid",
    themeId: "app-yuka",
    fontId: "helvetica-neue",
    scene: {
      backdrop: "grid",
      span: false,
      decoration: "rings",
      shadow: 28,
      glow: 0,
      tilt: 0,
      headlineWeight: 800,
      headlineScale: 0.95,
      headlineCase: "as-typed",
      captionAlign: "left",
    },
  },
  {
    id: "app-revolut",
    name: "Revolut · Neo-Fintech & Crypto",
    tagline: "Obsidian dark mode, neon green aura, high-contrast bold",
    themeId: "app-revolut",
    fontId: "system-sans",
    scene: {
      backdrop: "spotlight",
      span: false,
      decoration: "none",
      shadow: 65,
      glow: 40,
      tilt: 0,
      headlineWeight: 800,
      headlineScale: 0.95,
      headlineCase: "upper",
      captionAlign: "center",
    },
  },
  {
    id: "app-linear",
    name: "Linear · Swiss Modernist",
    tagline: "Mathematical precision, Linear indigo, crisp grid",
    themeId: "app-linear",
    fontId: "helvetica-neue",
    scene: {
      backdrop: "grid",
      span: false,
      decoration: "none",
      shadow: 32,
      glow: 0,
      tilt: 0,
      headlineWeight: 800,
      headlineScale: 0.92,
      headlineCase: "as-typed",
      captionAlign: "left",
    },
  },
  {
    id: "app-blinkist",
    name: "Blinkist · Warm Editorial Books",
    tagline: "Warm oat milk canvas, rich espresso, serif typography",
    themeId: "app-blinkist",
    fontId: "baskerville",
    scene: {
      backdrop: "gradient",
      span: false,
      decoration: "blobs",
      shadow: 30,
      glow: 0,
      tilt: 0,
      headlineWeight: 700,
      headlineScale: 1.05,
      headlineCase: "as-typed",
      captionAlign: "left",
    },
  },
  {
    id: "app-duolingo",
    name: "Duolingo · Playful Pop Learning",
    tagline: "Gamified lime, sparkles, bold rounded type, playful tilt",
    themeId: "app-duolingo",
    fontId: "futura",
    scene: {
      backdrop: "dots",
      span: true,
      decoration: "sparkles",
      shadow: 45,
      glow: 20,
      tilt: 6,
      headlineWeight: 900,
      headlineScale: 1.1,
      headlineCase: "as-typed",
      captionAlign: "center",
    },
  },
  {
    id: "app-airbnb",
    name: "Airbnb · Clean Minimal Luxury",
    tagline: "Gallery porcelain, iconic coral, elegant centered sans",
    themeId: "app-airbnb",
    fontId: "helvetica-neue",
    scene: {
      backdrop: "solid",
      span: false,
      decoration: "none",
      shadow: 30,
      glow: 0,
      tilt: 0,
      headlineWeight: 700,
      headlineScale: 0.98,
      headlineCase: "as-typed",
      captionAlign: "center",
    },
  },
  {
    id: "app-raycast",
    name: "Raycast · Cyber Obsidian",
    tagline: "Titanium dark mode, flame accent, spotlight glow",
    themeId: "app-raycast",
    fontId: "helvetica-neue",
    scene: {
      backdrop: "spotlight",
      span: false,
      decoration: "rings",
      shadow: 60,
      glow: 35,
      tilt: 0,
      headlineWeight: 700,
      headlineScale: 0.92,
      headlineCase: "as-typed",
      captionAlign: "left",
    },
  },
];

export const IPHONE_FRAMES: { id: IphoneFrameStyle; name: string; description: string }[] = [
  { id: "auto", name: "✨ Auto (Smart per SS)", description: "Avoids Dynamic Island whenever a screenshot has top-center logos or icons" },
  { id: "minimal-clean", name: "Clean Pro (No Notch)", description: "Edge-to-edge midnight titanium bezel, zero screen notch" },
  { id: "sleek-silver", name: "Silver Titanium (No Notch)", description: "Brushed natural silver bezel, zero screen notch" },
  { id: "clay-matte", name: "Matte Studio (No Notch)", description: "Minimalist matte unibody bezel, zero screen notch" },
  { id: "dynamic-island", name: "Dynamic Island", description: "Apple iPhone Pro bezel with Dynamic Island cutout" },
];
