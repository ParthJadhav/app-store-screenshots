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
  layoutVariant: "device-center" | "device-tilt-left" | "device-tilt-right" | "device-overlap" | "callout-focus";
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

  // Helper to generate a slide object with platform-targeted screenshot
  const createSlideObject = (s: SlideConfig, idx: number, platform: "ios" | "android") => {
    let layout: "hero" | "device-bottom" | "device-top" | "two-devices" | "no-device" = "device-bottom";
    let rot = 0;
    let devX = 145;
    let devY = 920;

    if (s.layoutVariant === "device-tilt-right") {
      layout = "device-bottom";
      rot = 12;
      devX = -250;
    } else if (s.layoutVariant === "device-tilt-left") {
      layout = "two-devices";
      rot = -12;
      devX = 450;
    } else if (s.layoutVariant === "device-center") {
      layout = "hero";
      rot = 0;
      devX = 145;
    } else if (s.layoutVariant === "callout-focus") {
      layout = "device-bottom";
      rot = 0;
      devX = 145;
    } else if (s.layoutVariant === "device-overlap") {
      layout = "two-devices";
      rot = 6;
      devX = 200;
    }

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
      label: { en: s.topLabel.toUpperCase() },
      headline: { en: s.headline },
      screenshot: screenshotPath,
      transforms: {
        device: {
          x: devX,
          y: devY,
          width: 950,
          height: 1950,
          rotation: rot,
          zIndex: 3
        },
        caption: {
          x: 100,
          y: 90,
          width: 1090,
          height: 700,
          rotation: 0,
          zIndex: 4
        }
      }
    };

    if (s.callout) {
      slideObj.callout = {
        focusX: s.callout.focusX > 1 ? s.callout.focusX / 100 : s.callout.focusX,
        focusY: s.callout.focusY > 1 ? s.callout.focusY / 100 : s.callout.focusY,
        zoom: s.callout.zoom || 1.8,
        shape: "circle"
      };
      slideObj.transforms.callout = {
        x: 680,
        y: 1150,
        width: 320,
        height: 320,
        rotation: 0,
        zIndex: 10
      };
    }

    return slideObj;
  };

  const templateSlidesIos = slides.map((s, idx) => createSlideObject(s, idx, "ios"));
  const templateSlidesAndroid = slides.map((s, idx) => createSlideObject(s, idx, "android"));

  const projectState = {
    schemaVersion: 2,
    appName: appName || "Finance App",
    themeId: stylePreset || "clean-light",
    connectedCanvas: true,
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
      "android-10": templateSlidesAndroid
    },
    meta: {
      appName: appName || "Finance App",
      appId: appId || "default-app",
      lastModified: new Date().toISOString(),
      stylePreset: stylePreset || "clean-light"
    },
    globalStyles: {
      fontFamily: "Inter",
      backgroundColor: "#F8FAFC",
      primaryColor: accentColor || "#0F172A",
      accentColor: accentColor || "#3B82F6",
      deviceFrame: "iphone-16-pro",
      showAppIcon: true,
      appIconPath: "/mockup.png"
    },
    slides: slides.map((s, idx) => ({
      id: `slide_${idx + 1}`,
      index: idx,
      screenshot: `/screenshots/${s.screenshotFileName}`,
      typography: {
        topLabel: s.topLabel,
        headline: s.headline,
        subtext: s.subtext
      },
      composition: {
        layout: s.layoutVariant,
        tiltAngle: s.layoutVariant === "device-tilt-left" ? -14 : s.layoutVariant === "device-tilt-right" ? 14 : 0,
        scale: s.layoutVariant === "callout-focus" ? 1.05 : 0.92,
        offsetY: 40,
        spanNextSlide: s.layoutVariant.includes("tilt"),
        calloutBadge: s.callout ? {
          enabled: true,
          label: s.callout.title,
          sublabel: s.callout.description,
          targetX: s.callout.focusX,
          targetY: s.callout.focusY,
          zoomFactor: s.callout.zoom
        } : null
      }
    }))
  };

  fs.writeFileSync(templatePath, JSON.stringify(projectState, null, 2), "utf-8");
  console.log(`[State Generator] Successfully generated connected state in ${templatePath}`);
}
