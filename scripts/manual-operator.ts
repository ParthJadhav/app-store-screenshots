// scripts/manual-operator.ts
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline/promises";
import { stdin as input, stdout as output } from "process";
import { processScreenshotCrossPlatform } from "./system-bar-cropper.js";
import { generateVisionMarketingCopy } from "./vision-copywriter.js";
import { buildAppStoreScreenshotsJson } from "./generate-project-state.js";
import { applyAutoThemeToProject } from "./auto-theme-detector.js";
import { detectActivePackage, formatDefaultAppName } from "./interactive-prompt.js";

function parseArgs(): { configPath: string; projectDir?: string; captureOnly: boolean } {
  const args = process.argv.slice(2);
  let configPath = path.resolve(process.cwd(), "pipeline.config.json");
  let projectDir: string | undefined;
  let captureOnly = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--config" && args[i + 1]) {
      configPath = path.resolve(process.cwd(), args[i + 1]);
    }
    if (args[i] === "--projectDir" && args[i + 1]) {
      projectDir = path.resolve(process.cwd(), args[i + 1]);
    }
    if (args[i] === "--captureOnly") {
      captureOnly = true;
    }
  }
  return { configPath, projectDir, captureOnly };
}

function getAdbPath(): string {
  try {
    execSync("adb version", { stdio: "ignore" });
    return "adb";
  } catch {}

  const candidates = [
    path.join(process.env.LOCALAPPDATA || "", "Android/Sdk/platform-tools/adb.exe"),
    path.join(process.env.ANDROID_HOME || "", "platform-tools/adb.exe"),
    path.join(process.env.ANDROID_SDK_ROOT || "", "platform-tools/adb.exe"),
    path.join(process.env.HOME || "", "Library/Android/sdk/platform-tools/adb"),
    path.join(process.env.HOME || "", "Android/Sdk/platform-tools/adb")
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return `"${candidate}"`;
    }
  }

  return "adb";
}

function checkLiveDevices(adbCmd: string): { hasDevice: boolean; deviceName?: string } {
  try {
    const adbOutput = execSync(`${adbCmd} devices`, { encoding: "utf-8", stdio: ["pipe", "pipe", "ignore"] });
    const lines = adbOutput.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("List of devices"));
    const active = lines.find(l => l.endsWith("device"));
    if (active) {
      return { hasDevice: true, deviceName: active.split(/\s+/)[0] };
    }
  } catch {}
  return { hasDevice: false };
}

async function runManualOperator() {
  const { configPath, projectDir: argProjectDir, captureOnly } = parseArgs();
  const adbCmd = getAdbPath();
  const { hasDevice, deviceName } = checkLiveDevices(adbCmd);

  if (!hasDevice) {
    console.error("\n❌ [No Device Connected] Please connect an Android phone with USB debugging or start an emulator.");
    process.exit(1);
  }

  let config: any = {};
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    } catch {}
  }

  const detectedPkg = detectActivePackage(adbCmd);
  const appId = config?.app?.appId || detectedPkg || "my-app";
  const appName = config?.marketing?.appName || (detectedPkg ? formatDefaultAppName(detectedPkg) : "App");

  if (!config.marketing) {
    config.marketing = {
      appName,
      shortDescription: "Fast, intuitive, and modern mobile experience.",
      themePreset: "clean-light",
      accentColor: "#4F46E5"
    };
  }
  if (!config.app) {
    config.app = { appId, platform: "android" };
  }

  const projectDir = argProjectDir || path.resolve(process.cwd(), "projects", appId);
  const projectScreenshotsDir = path.join(projectDir, "screenshots");
  const templateScreenshotsDir = path.resolve(process.cwd(), "template/public/screenshots");

  if (!fs.existsSync(projectScreenshotsDir)) fs.mkdirSync(projectScreenshotsDir, { recursive: true });
  if (!fs.existsSync(templateScreenshotsDir)) fs.mkdirSync(templateScreenshotsDir, { recursive: true });

  // Calculate starting index based on existing files or start fresh
  const existingFiles = fs.readdirSync(projectScreenshotsDir).filter(f => /^slide-\d+\.png$/.test(f));
  let slideIndex = 1;

  console.log("\n==========================================================");
  console.log("🎮 MANUAL OPERATOR MODE — LIVE SCREEN SNAPPER");
  console.log("==========================================================");
  console.log(`📱 Connected Device : ${deviceName}`);
  console.log(`📦 Target Project    : ${appId} (${appName})`);
  console.log(`📁 Save Directory   : ${projectScreenshotsDir}`);
  console.log("----------------------------------------------------------");
  console.log("👉 Instructions:");
  console.log("   • Navigate to any screen on your phone or emulator.");
  console.log("   • Press [+] or [Enter] in this terminal to SNAP the screen.");
  console.log("   • When finished, type [done] (or [d]) to generate copy & launch editor.");
  console.log("   • Type [q] to quit without saving.");
  console.log("==========================================================\n");

  const rl = readline.createInterface({ input, output });

  // Ask whether to overwrite/start fresh or append
  if (existingFiles.length > 0) {
    const choice = await rl.question(`Found ${existingFiles.length} existing screenshot(s). Start [fresh] or [append]? [fresh]: `);
    if (choice.trim().toLowerCase() === "append") {
      slideIndex = existingFiles.length + 1;
      console.log(`✓ Continuing from Slide ${slideIndex}...\n`);
    } else {
      console.log(`✓ Starting fresh from Slide 1...\n`);
    }
  }

  const capturedSlides: string[] = [];

  while (true) {
    const cmd = await rl.question(`[Screen ${slideIndex}] Press (+) or [Enter] to Snap (or type 'done'): `);
    const trimmed = cmd.trim().toLowerCase();

    if (trimmed === "done" || trimmed === "d") {
      break;
    }

    if (trimmed === "q" || trimmed === "quit" || trimmed === "exit") {
      console.log("\nManual operator cancelled.");
      rl.close();
      process.exit(0);
    }

    // Capture screen
    console.log(`   📸 Snapping screen from device ${deviceName}...`);
    const fileName = `slide-${slideIndex}.png`;
    const projectDest = path.join(projectScreenshotsDir, fileName);
    const templateDest = path.join(templateScreenshotsDir, fileName);

    try {
      execSync(`${adbCmd} shell screencap -p /sdcard/manual_snap.png`, { stdio: "ignore" });
      execSync(`${adbCmd} pull /sdcard/manual_snap.png "${projectDest}"`, { stdio: "ignore" });
      try { execSync(`${adbCmd} shell rm -f /sdcard/manual_snap.png`, { stdio: "ignore" }); } catch {}

      if (fs.existsSync(projectDest) && fs.statSync(projectDest).size > 1000) {
        fs.copyFileSync(projectDest, templateDest);

        // Auto-sanitize for iOS and Android
        const projectIosDest = path.join(projectScreenshotsDir, `slide-${slideIndex}-ios.png`);
        const projectAndroidDest = path.join(projectScreenshotsDir, `slide-${slideIndex}-android.png`);
        const templateIosDest = path.join(templateScreenshotsDir, `slide-${slideIndex}-ios.png`);
        const templateAndroidDest = path.join(templateScreenshotsDir, `slide-${slideIndex}-android.png`);

        await processScreenshotCrossPlatform(projectDest, projectIosDest, projectAndroidDest, "android");
        if (fs.existsSync(projectIosDest)) fs.copyFileSync(projectIosDest, templateIosDest);
        if (fs.existsSync(projectAndroidDest)) fs.copyFileSync(projectAndroidDest, templateAndroidDest);

        capturedSlides.push(fileName);
        console.log(`   ✓ [Captured slide-${slideIndex}.png]`);
        console.log(`     • Clean iOS variant generated (status/nav bars removed)`);
        console.log(`     • Native Android variant saved`);
        console.log(`   👉 Total captured: ${capturedSlides.length} screen(s).\n`);
        slideIndex++;
      } else {
        console.error("   ❌ Capture failed. Ensure your screen is unlocked.");
      }
    } catch (err: any) {
      console.error("   ❌ Error during screencap:", err?.message || err);
    }
  }

  rl.close();

  if (capturedSlides.length === 0) {
    console.log("\nNo new screenshots were captured. Exiting.");
    process.exit(0);
  }

  if (captureOnly) {
    console.log(`\n✓ Manual Capture finished. Saved ${capturedSlides.length} screen(s). Handing back to pipeline...`);
    return;
  }

  console.log(`\n==========================================================`);
  console.log(`✨ Captured ${capturedSlides.length} Screens! Generating Connected Copy...`);
  console.log(`==========================================================\n`);

  const generatedSlides = await generateVisionMarketingCopy(capturedSlides, projectScreenshotsDir, config);

  console.log("\n=== Building app-store-screenshots.json ===");
  buildAppStoreScreenshotsJson(
    appName,
    config?.marketing?.themePreset || "clean-light",
    config?.marketing?.accentColor || "#EA580C",
    generatedSlides,
    appId
  );

  // Auto-detect & apply AI color palette and matching theme
  try {
    await applyAutoThemeToProject(projectDir, path.resolve(process.cwd(), "template"));
  } catch {}

  // Sync to project folder
  try {
    const templateJsonPath = path.resolve(process.cwd(), "template/app-store-screenshots.json");
    const projectJsonPath = path.join(projectDir, "app-store-screenshots.json");
    if (fs.existsSync(templateJsonPath)) {
      fs.copyFileSync(templateJsonPath, projectJsonPath);
    }
  } catch {}

  console.log("\n🎉 Manual Capture Complete! Booting Next.js editor at http://localhost:3000 ...");
  try {
    execSync(`npm run editor:dev`, { stdio: "inherit" });
  } catch {}
}

runManualOperator().catch(console.error);
