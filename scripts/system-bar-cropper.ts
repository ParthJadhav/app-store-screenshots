// scripts/system-bar-cropper.ts
import sharp from "sharp";
import * as fs from "fs";
import * as path from "path";

export interface SystemBarInsets {
  top: number;
  bottom: number;
}

/**
 * Detect Android status bar and navigation bar insets from UI XML dump or screen dimensions.
 */
export function detectAndroidInsets(
  imageHeight: number,
  xmlPath?: string
): SystemBarInsets {
  // Attempt 1: Parse from UI hierarchy XML if available
  if (xmlPath && fs.existsSync(xmlPath)) {
    try {
      const xmlContent = fs.readFileSync(xmlPath, "utf-8");

      // Check if root content view starts below status bar
      // e.g. resource-id="android:id/content" ... or child bounds="[0,98][1080,...]"
      const contentMatch = xmlContent.match(/bounds="\[0,(\d+)\]\[\d+,(\d+)\]"/);
      if (contentMatch) {
        const topInset = parseInt(contentMatch[1], 10);
        const bottomOffset = parseInt(contentMatch[2], 10);
        const bottomInset = imageHeight > bottomOffset ? imageHeight - bottomOffset : 0;

        if (topInset > 24 && topInset < 250) {
          return {
            top: topInset,
            bottom: bottomInset > 24 && bottomInset < 250 ? bottomInset : Math.round(imageHeight * 0.046)
          };
        }
      }

      // Check for explicit system bar bounds in XML
      const statusBarMatch = xmlContent.match(/package="com\.android\.systemui"[^>]*bounds="\[0,0\]\[\d+,(\d+)\]"/);
      const navBarMatch = xmlContent.match(/package="com\.android\.systemui"[^>]*bounds="\[0,(\d+)\]\[\d+,(\d+)\]"/);

      const top = statusBarMatch ? parseInt(statusBarMatch[1], 10) : 0;
      let bottom = 0;
      if (navBarMatch) {
        const navTop = parseInt(navBarMatch[1], 10);
        const navBottom = parseInt(navBarMatch[2], 10);
        bottom = navBottom - navTop;
      }

      if (top > 24) {
        return {
          top,
          bottom: bottom > 24 ? bottom : Math.round(imageHeight * 0.046)
        };
      }
    } catch {}
  }

  // Fallback heuristic based on standard Android aspect ratios
  // Status bar is typically ~4.0% to 4.5% of height (e.g. 98-108px on 2400)
  // Navigation bar is typically ~4.5% to 5.0% of height (e.g. 108-120px on 2400)
  return {
    top: Math.round(imageHeight * 0.042),
    bottom: Math.round(imageHeight * 0.048)
  };
}

/**
 * Crops an Android screenshot to remove the Android status bar and navigation bar,
 * leaving pure clean app content ready for Apple App Store / iPhone frames.
 */
export async function cropAndroidForIos(
  inputPath: string,
  outputPath: string,
  insets?: Partial<SystemBarInsets>
): Promise<{ width: number; height: number }> {
  const metadata = await sharp(inputPath).metadata();
  const width = metadata.width || 1080;
  const height = metadata.height || 2400;

  const topCrop = insets?.top ?? Math.round(height * 0.042);
  const bottomCrop = insets?.bottom ?? Math.round(height * 0.048);
  const contentHeight = Math.max(100, height - topCrop - bottomCrop);

  // Extract clean app safe area
  await sharp(inputPath)
    .extract({
      left: 0,
      top: topCrop,
      width,
      height: contentHeight
    })
    .png({ quality: 100 })
    .toFile(outputPath);

  return { width, height: contentHeight };
}

/**
 * Crops an iOS screenshot to remove the iOS Dynamic Island / notch and home indicator,
 * leaving pure clean app content ready for Google Play / Android frames.
 */
export async function cropIosForAndroid(
  inputPath: string,
  outputPath: string,
  insets?: Partial<SystemBarInsets>
): Promise<{ width: number; height: number }> {
  const metadata = await sharp(inputPath).metadata();
  const width = metadata.width || 1179;
  const height = metadata.height || 2556;

  // iOS Dynamic Island / notch is ~5.5% of height; Home bar is ~3.8%
  const topCrop = insets?.top ?? Math.round(height * 0.055);
  const bottomCrop = insets?.bottom ?? Math.round(height * 0.038);
  const contentHeight = Math.max(100, height - topCrop - bottomCrop);

  await sharp(inputPath)
    .extract({
      left: 0,
      top: topCrop,
      width,
      height: contentHeight
    })
    .png({ quality: 100 })
    .toFile(outputPath);

  return { width, height: contentHeight };
}

/**
 * Dual processor: takes any raw screenshot, and generates both a store-compliant iOS variant
 * and a store-compliant Android variant.
 */
export async function processScreenshotCrossPlatform(
  rawImagePath: string,
  iosOutputPath: string,
  androidOutputPath: string,
  sourcePlatform: "android" | "ios" = "android",
  xmlPath?: string
): Promise<{ iosPath: string; androidPath: string }> {
  const metadata = await sharp(rawImagePath).metadata();
  const height = metadata.height || 2400;

  if (sourcePlatform === "android") {
    // 1. Android target uses original screenshot
    fs.copyFileSync(rawImagePath, androidOutputPath);

    // 2. iOS target gets sanitized crop (no Android status bar, no Android navigation bar)
    const insets = detectAndroidInsets(height, xmlPath);
    await cropAndroidForIos(rawImagePath, iosOutputPath, insets);
  } else {
    // 1. iOS target uses original screenshot
    fs.copyFileSync(rawImagePath, iosOutputPath);

    // 2. Android target gets sanitized crop (no Dynamic Island, no home indicator)
    await cropIosForAndroid(rawImagePath, androidOutputPath);
  }

  return { iosPath: iosOutputPath, androidPath: androidOutputPath };
}

