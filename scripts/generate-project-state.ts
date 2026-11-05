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

  // Helper to generate a clean, Apple App Store approved single-device slide object
  const createSlideObject = (s: SlideConfig, idx: number, platform: "ios" | "android") => {
    // Apple App Store Gold Standard: Hero on first & final slides, device-bottom on feature slides.
    // Strictly avoid 'two-devices' or overlapping tilt hacks that cause rejections under Guideline 2.3.3.
    const isHero = idx === 0 || (idx === slides.length - 1 && slides.length > 3);
    const layout: "hero" | "device-bottom" = isHero ? "hero" : "device-bottom";

    // Centered upright device coordinates for standard 1242 x 2688 canvas
    const devX = 145; // (1242 - 950) / 2 ~= 146
    const devY = isHero ? 820 : 920;
    const rot = 0; // 100% upright, maximum readability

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
          width: 950,
          height: 1950,
          rotation: rot,
          zIndex: 3,
        },
        caption: {
          x: 100,
          y: 90,
          width: 1042,
          height: 600,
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
        x: 680,
        y: 1150,
        width: 320,
        height: 320,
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
    connectedCanvas: false, // Clean isolated artboards per Apple App Store review guidelines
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
  console.log(`[State Generator] Successfully generated clean, Apple-compliant project state in ${templatePath}`);
}
