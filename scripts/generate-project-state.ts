// scripts/generate-project-state.ts
import * as fs from "fs";
import * as path from "path";

export interface SlideConfig {
  id: string;
  order: number;
  screenshotFileName: string;
  topLabel: string;
  headline: string;
  subtext: string;
  layoutVariant?: "hero" | "device-bottom" | "device-center" | "callout-focus" | string;
  callout?: {
    title: string;
    description: string;
    focusX: number;
    focusY: number;
    zoom: number;
  };
}

export function buildAppStoreScreenshotsJson(
  appName: string,
  stylePreset: string,
  accentColor: string,
  slides: SlideConfig[],
  appId?: string
) {
  const templatePath = path.resolve(process.cwd(), "template/app-store-screenshots.json");
  const publicScreenshotsDir = path.resolve(process.cwd(), "template/public/screenshots");

  // Helper to generate a clean, store-approved single-device slide object per platform
  const createSlideObject = (s: SlideConfig, idx: number, platform: "ios" | "android") => {
    const isHero = idx === 0 || (idx === slides.length - 1 && slides.length > 3);
    const layout: "hero" | "device-bottom" = isHero ? "hero" : "device-bottom";

    // Platform-specific canvas sizing:
    // iOS: 1242 x 2688 canvas -> 950 x 1950 device (76% width, 72% height)
    // Android: 1080 x 1920 canvas -> 550 x 1190 device (51% width, 62% height - leaves ample headline headroom!)
    const isAndroid = platform === "android";
    const devW = isAndroid ? 550 : 950;
    const devH = isAndroid ? 1190 : 1950;
    const devX = isAndroid ? 265 : 145; // Centered: (1080 - 550)/2 = 265, (1242 - 950)/2 = 146
    const devY = isAndroid ? (isHero ? 620 : 690) : (isHero ? 820 : 920);
    const rot = 0; // 100% upright, maximum readability

    const capX = isAndroid ? 80 : 100;
    const capY = isAndroid ? 80 : 90;
    const capW = isAndroid ? 920 : 1042;
    const capH = isAndroid ? 520 : 600;

    // Determine platform-specific sanitized screenshot
    const iosFileName = `slide-${idx + 1}-ios.png`;
    const androidFileName = `slide-${idx + 1}-android.png`;

    let screenshotPath = `/screenshots/${s.screenshotFileName}`;
    if (platform === "ios" && fs.existsSync(path.join(publicScreenshotsDir, iosFileName))) {
      screenshotPath = `/screenshots/${iosFileName}`;
    } else if (platform === "android" && fs.existsSync(path.join(publicScreenshotsDir, androidFileName))) {
      screenshotPath = `/screenshots/${androidFileName}`;
    }

    const slideObj: any = {
      id: `s_pipeline_${idx + 1}`,
      layout,
      label: { en: (s.topLabel || "FEATURE").toUpperCase() },
      headline: { en: s.headline || "Headline Goes Here" },
      screenshot: screenshotPath,
      transforms: {
        device: {
          x: devX,
          y: devY,
          width: devW,
          height: devH,
          rotation: rot,
          zIndex: 3,
        },
        caption: {
          x: capX,
          y: capY,
          width: capW,
          height: capH,
          rotation: 0,
          zIndex: 4,
        },
      },
    };

    if (s.callout) {
      slideObj.callout = {
        focusX: s.callout.focusX > 1 ? s.callout.focusX / 100 : s.callout.focusX,
        focusY: s.callout.focusY > 1 ? s.callout.focusY / 100 : s.callout.focusY,
        zoom: s.callout.zoom || 1.8,
        shape: "circle",
      };
      slideObj.transforms.callout = {
        x: isAndroid ? 480 : 680,
        y: isAndroid ? 820 : 1150,
        width: isAndroid ? 240 : 320,
        height: isAndroid ? 240 : 320,
        rotation: 0,
        zIndex: 10,
      };
    }

    return slideObj;
  };

  const templateSlidesIos = slides.map((s, idx) => createSlideObject(s, idx, "ios"));
  const templateSlidesAndroid = slides.map((s, idx) => createSlideObject(s, idx, "android"));

  const projectState = {
    schemaVersion: 3,
    appName: appName || "Mobile App",
    themeId: stylePreset || "emerald-sanctuary",
    fontId: "template-default",
    connectedCanvas: false, // Clean isolated artboards per Apple & Google guidelines
    locales: ["en"],
    locale: "en",
    device: "iphone",
    orientation: "portrait",
    appIcon: "/mockup.png",
    slidesByDevice: {
      iphone: templateSlidesIos,
      ipad: templateSlidesIos,
      android: templateSlidesAndroid,
      "android-7": templateSlidesAndroid,
      "android-10": templateSlidesAndroid,
    },
    meta: {
      appName: appName || "Mobile App",
      appId: appId || "default-app",
      lastModified: new Date().toISOString(),
      stylePreset: stylePreset || "emerald-sanctuary",
    },
    globalStyles: {
      fontFamily: "Inter",
      backgroundColor: "#FBF8F2",
      primaryColor: accentColor || "#14503C",
      accentColor: accentColor || "#10B981",
      deviceFrame: "iphone-16-pro",
      showAppIcon: true,
      appIconPath: "/mockup.png",
    },
  };

  fs.writeFileSync(templatePath, JSON.stringify(projectState, null, 2), "utf-8");
  console.log(`[State Generator] Successfully generated platform-optimized project state in ${templatePath}`);
}
