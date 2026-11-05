// scripts/interactive-prompt.ts
import * as readline from "readline/promises";
import { stdin as input, stdout as output } from "process";
import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

export interface PipelineConfig {
  app: {
    platform: string;
    appId: string;
    auth: {
      hasAuth: boolean;
      credentials?: {
        email?: string;
        password?: string;
      };
      hints?: string;
    };
  };
  captureMode: "auto-lifecycle" | "manual" | "guided" | "custom";
  captureGoals: Array<{
    target: string;
    instruction: string;
  }>;
  marketing: {
    appName: string;
    shortDescription: string;
    longDescription?: string;
    themePreset: string;
    accentColor: string;
  };
}

export function detectActivePackage(adbCmd: string): string | null {
  try {
    const out = execSync(`${adbCmd} shell "dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'"`, {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "ignore"]
    });
    const match = out.match(/u0\s+([a-zA-Z0-9_\.]+)\//);
    if (
      match &&
      match[1] &&
      !match[1].startsWith("com.android.launcher") &&
      !match[1].startsWith("com.google.android.apps.nexuslauncher") &&
      !match[1].startsWith("com.sec.android.app.launcher")
    ) {
      return match[1];
    }
  } catch {}
  return null;
}

function formatDefaultAppName(packageId: string): string {
  if (!packageId) return "My App";
  const parts = packageId.split(".").filter(p => p !== "com" && p !== "app" && p !== "android" && p !== "org" && p !== "io");
  const words = (parts.length > 0 ? parts : packageId.split(".")).join(" ");
  return words
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .split(" ")
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ") || "My App";
}

export async function promptPipelineConfig(
  adbCmd: string,
  existingConfig?: PipelineConfig
): Promise<{ config: PipelineConfig; projectDir: string }> {
  const rl = readline.createInterface({ input, output });

  console.log("\n==========================================================");
  console.log("🚀 Autonomous Mobile Pipeline — Dynamic Project Setup");
  console.log("==========================================================");

  // 1. Auto-detect active app from connected phone
  const detectedPackage = detectActivePackage(adbCmd);
  const fallbackAppId = detectedPackage || existingConfig?.app?.appId || "";

  if (detectedPackage) {
    console.log(`📱 Live Device Active App Detected: ${detectedPackage}`);
  }

  // 2. Check if an existing project folder exists
  let targetAppId = fallbackAppId;
  let projectDir = targetAppId ? path.resolve(process.cwd(), "projects", targetAppId) : "";
  let projectConfigPath = projectDir ? path.join(projectDir, "pipeline.config.json") : "";
  let savedConfig: PipelineConfig | null = null;

  if (projectConfigPath && fs.existsSync(projectConfigPath)) {
    try {
      savedConfig = JSON.parse(fs.readFileSync(projectConfigPath, "utf-8"));
    } catch {}
  }

  // If existing project found, ask whether to auto-reuse or reconfigure
  if (savedConfig && targetAppId) {
    console.log(`\n📁 Existing Project Detected: projects/${targetAppId}/`);
    console.log(`   • App Display Name : ${savedConfig.marketing?.appName || targetAppId}`);
    console.log(`   • Saved Login Email: ${savedConfig.app?.auth?.credentials?.email || "None"}`);
    console.log(`   • Capture Mode     : ${savedConfig.captureMode} (${savedConfig.captureGoals?.length || 4} screens)`);
    console.log("\nWould you like to:");
    console.log("   1) [Auto-Detect & Reuse] Run immediately using saved project settings (Default)");
    console.log("   2) [Review / Modify] Adjust credentials, app name, or capture mode");
    console.log("   3) [New Project] Create a new project folder for a different app");

    const choiceAnswer = await rl.question("\nSelect option (1, 2, or 3) [1]: ");
    const choice = choiceAnswer.trim() || "1";

    if (choice === "1") {
      rl.close();
      console.log(`\n✓ Auto-loaded existing project configuration for [${targetAppId}]`);
      const pScreenshots = path.join(projectDir, "screenshots");
      if (!fs.existsSync(pScreenshots)) fs.mkdirSync(pScreenshots, { recursive: true });
      return { config: savedConfig, projectDir };
    }

    if (choice === "3") {
      const newAppAnswer = await rl.question("\nEnter new Target Android Package ID: ");
      targetAppId = newAppAnswer.trim();
      projectDir = path.resolve(process.cwd(), "projects", targetAppId || "my-app");
      savedConfig = null;
    }
  }

  if (!savedConfig) {
    const promptText = targetAppId
      ? `\n[1/5] Target Android Package ID [${targetAppId}]: `
      : `\n[1/5] Target Android Package ID (e.g. com.example.app): `;
    const appIdAnswer = await rl.question(promptText);
    targetAppId = appIdAnswer.trim() || targetAppId;
    while (!targetAppId) {
      const retry = await rl.question(`   Target Android Package ID cannot be empty. Please enter Package ID: `);
      targetAppId = retry.trim();
    }
    projectDir = path.resolve(process.cwd(), "projects", targetAppId);
  }

  const activeSaved = savedConfig || (existingConfig?.app?.appId === targetAppId ? existingConfig : null);
  const defaultAppName = activeSaved?.marketing?.appName || formatDefaultAppName(targetAppId);

  // 3. Authentication
  const savedHasAuth = activeSaved?.app?.auth?.hasAuth ?? false;
  const authPromptLabel = savedHasAuth ? "(Y/n) [Y]" : "(y/N) [N]";
  const hasAuthAnswer = await rl.question(`\n[2/5] Does this app require automated login? ${authPromptLabel}: `);
  const hasAuth = hasAuthAnswer.trim()
    ? hasAuthAnswer.trim().toLowerCase() === "y"
    : savedHasAuth;

  let credentials: { email?: string; password?: string } | undefined;
  if (hasAuth) {
    const savedEmail = activeSaved?.app?.auth?.credentials?.email || "";
    const emailPrompt = savedEmail ? `      • Email or Username [${savedEmail}]: ` : `      • Email or Username: `;
    const emailAnswer = await rl.question(emailPrompt);
    const email = emailAnswer.trim() || savedEmail;

    const savedPass = activeSaved?.app?.auth?.credentials?.password || "";
    const passPrompt = savedPass ? `      • Password [Saved]: ` : `      • Password: `;
    const passAnswer = await rl.question(passPrompt);
    const password = passAnswer.trim() || savedPass;

    credentials = { email, password };
  }

  // 4. Screen Capture Strategy
  console.log(`\n[3/5] Choose Screen Capture Mode:`);
  console.log(`      1) Full Auto Lifecycle (Launch -> Auto-Login if needed -> Home -> Dynamic Navigation)`);
  console.log(`      2) Manual Operator Mode (Browse app on your phone freely, press [+] to snap screens)`);
  console.log(`      3) Interactive Guided (Auto-login, then pause & capture each screen on command)`);
  console.log(`      4) Custom Screen List (Specify custom screen names)`);
  const modeAnswer = await rl.question(`      Select option (1, 2, 3, or 4) [1]: `);
  const selectedMode = modeAnswer.trim();

  let captureMode: PipelineConfig["captureMode"] = "auto-lifecycle";
  let captureGoals: PipelineConfig["captureGoals"] = [];

  if (selectedMode === "2") {
    captureMode = "manual";
    captureGoals = [];
  } else if (selectedMode === "3") {
    captureMode = "guided";
    captureGoals = [
      { target: "Splash Screen", instruction: "Initial launch screen" },
      ...(hasAuth ? [{ target: "Login Screen", instruction: "Authentication interface" }] : []),
      { target: "Home Screen", instruction: "Main overview screen" }
    ];
  } else if (selectedMode === "4") {
    const customList = await rl.question(`      Enter screen names (comma-separated): `);
    const names = customList.split(",").map(s => s.trim()).filter(Boolean);
    captureGoals = names.length > 0
      ? names.map(n => ({ target: n, instruction: `Capture ${n}` }))
      : [{ target: "Home Screen", instruction: "Main overview" }];
  } else {
    captureMode = "auto-lifecycle";
    captureGoals = [
      { target: "Splash Screen", instruction: "Fresh launch splash" },
      ...(hasAuth ? [{ target: "Login Screen", instruction: "Sign-in credentials page" }] : []),
      { target: "Dashboard", instruction: "Primary operational overview" },
      { target: "Navigation View", instruction: "Dynamic navigation tab" }
    ];
  }

  // 5. App Name & Description
  const appNameAnswer = await rl.question(`\n[4/5] App Display Name for Screenshots [${defaultAppName}]: `);
  const appName = appNameAnswer.trim() || defaultAppName;

  const defaultShortDesc = activeSaved?.marketing?.shortDescription || "Fast, intuitive, and modern mobile experience.";
  const descAnswer = await rl.question(`[5/5] Short Marketing Description / Tagline [${defaultShortDesc}]: `);
  const shortDescription = descAnswer.trim() || defaultShortDesc;

  rl.close();

  const config: PipelineConfig = {
    app: {
      platform: "android",
      appId: targetAppId,
      auth: {
        hasAuth,
        credentials,
        hints: "Auto-fill, validate fields, minimize keyboard, tap Login, and confirm transition to Dashboard."
      }
    },
    captureMode,
    captureGoals,
    marketing: {
      appName,
      shortDescription,
      themePreset: activeSaved?.marketing?.themePreset || "clean-light",
      accentColor: activeSaved?.marketing?.accentColor || "#1E3A8A"
    }
  };

  // Create isolated project folder: projects/<appId>/screenshots
  const projectScreenshotsDir = path.join(projectDir, "screenshots");
  if (!fs.existsSync(projectScreenshotsDir)) {
    fs.mkdirSync(projectScreenshotsDir, { recursive: true });
  }

  // Clear existing screenshots in this project directory for a fresh run
  const existingFiles = fs.readdirSync(projectScreenshotsDir).filter(f => /^slide-\d+\.png$/.test(f));
  for (const f of existingFiles) {
    try { fs.unlinkSync(path.join(projectScreenshotsDir, f)); } catch {}
  }

  // Save project config inside projects/<appId>/pipeline.config.json AND root
  fs.writeFileSync(path.join(projectDir, "pipeline.config.json"), JSON.stringify(config, null, 2), "utf-8");
  fs.writeFileSync(path.resolve(process.cwd(), "pipeline.config.json"), JSON.stringify(config, null, 2), "utf-8");
  console.log(`\n✓ Project folder initialized: projects/${targetAppId}/`);

  return { config, projectDir };
}
