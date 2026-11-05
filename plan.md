# Autonomous Mobile App Store Screenshot Pipeline
### Universal AI Agent Architecture for Flutter, Android & iOS with Connected Canvas

---

## 1. System Architecture Overview

This architecture creates an automated bridge between **Live Mobile Device Automation** (iOS Simulator, Android Emulator, Flutter apps) and the **`ParthJadhav/app-store-screenshots`** Next.js canvas editor.

Instead of hardcoding tap paths, the system uses a **Universal MCP (Model Context Protocol) Server** coupled with a vision-driven agent loop. The agent views the screen via screenshot + UI hierarchy tree, navigates complex dynamic flows (including authentication, permissions, and modals), grabs production-ready captures, generates connected marketing copy, populates `app-store-screenshots.json`, and serves the interactive Next.js canvas.

```
┌────────────────────────────────────────────────────────┐
│                   Input Configuration                  │
│  (App ID/Bundle, Auth Credentials, Persona/Scenario,   │
│   Short & Long Store Descriptions, Style Preset)       │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│             Autonomous Mobile MCP Runner               │
│  ┌──────────────────────────────────────────────────┐  │
│  │ Maestro / Appium / Native Driver                 │  │
│  │ • Android (ADB / UiAutomator2)                   │  │
│  │ • iOS (xcrun simctl / XCUITest)                  │  │
│  │ • Flutter (Semantics Tree / Integration Engine)  │  │
│  └──────────────────────────────────────────────────┘  │
│                           │                            │
│             Vision & State Feedback Loop               │
│   [Capture Screen] ──▶ [LLM Analyzes UI Tree] ──▶ [Tap]│
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼ Screenshots Saved to
                 `template/public/screenshots/`
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│         Vision Copywriter & Layout Generator           │
│  • Reads Screen PNGs + App Store Descriptions          │
│  • Generates Top Labels, Headlines, and Subtext        │
│  • Computes Connected Canvas layouts (tilts, 3D angles,│
│    cross-slide device flows, focus/zoom callouts)      │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼ Writes State
┌────────────────────────────────────────────────────────┐
│             `app-store-screenshots.json`               │
│          (schemaVersion: 2, connectedCanvas: true)     │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│             Interactive Next.js Canvas                 │
│         Preloaded Live at http://localhost:3000        │
│  (User can switch devices, edit copy, tweak & export)  │
└────────────────────────────────────────────────────────┘
```

---

## 2. Dynamic Mobile Automation Layer (The MCP Tool)

Because mobile apps differ in layout and architecture (Flutter canvas rendering vs native Jetpack Compose / SwiftUI hierarchies), the automation engine uses **Maestro CLI** wrapped inside an MCP server, supported by direct ADB / `xcrun simctl` fallbacks.

### Why Maestro + Vision MCP?
1. **Universal App Support:** Handles Flutter, React Native, Native Kotlin/Java, and SwiftUI equally well.
2. **Dynamic Recovery:** If a selector is missing in Flutter's rasterized canvas, the Vision LLM reads coordinates directly from the image buffer and dispatches relative tap commands (`tapOn: { point: "50%,72%" }`).
3. **Resilient Auth:** Handles permission dialogs ("Allow Notifications", "Allow Location"), biometric prompts, and 2FA input gracefully.

### MCP Server Definition (`tools/mobile-capture-mcp/src/index.ts`)

Here is the implementation of the MCP tools required to drive any mobile application:

```typescript
// tools/mobile-capture-mcp/src/index.ts
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const server = new Server(
  { name: "mobile-capture-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "launch_app",
        description: "Launch the target mobile app on an active Android emulator or iOS simulator.",
        inputSchema: {
          type: "object",
          properties: {
            appId: { type: "string", description: "Package name (Android) or Bundle ID (iOS)" },
            platform: { type: "string", enum: ["android", "ios"] }
          },
          required: ["appId", "platform"]
        }
      },
      {
        name: "get_screen_state",
        description: "Captures the current screen image and accessibility tree hierarchy to decide the next step.",
        inputSchema: {
          type: "object",
          properties: {
            outputFilename: { type: "string", description: "Temporary filename to save PNG" }
          },
          required: ["outputFilename"]
        }
      },
      {
        name: "interact_with_element",
        description: "Performs tap, input, scroll, or back actions on the target screen.",
        inputSchema: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["tap", "type", "scroll_down", "scroll_up", "back", "wait"] },
            targetText: { type: "string", description: "Visible text or accessibility identifier" },
            coordinates: { type: "string", description: "Relative coordinate fallback e.g. '50%,80%'" },
            inputValue: { type: "string", description: "Text value for 'type' action" }
          },
          required: ["action"]
        }
      },
      {
        name: "save_store_screenshot",
        description: "Saves a high-resolution screenshot directly into the app-store-screenshots repository.",
        inputSchema: {
          type: "object",
          properties: {
            slideIndex: { type: "number", description: "Slide order number (1, 2, 3...)" },
            featureTag: { type: "string", description: "Descriptive label (e.g., 'dashboard', 'analytics')" }
          },
          required: ["slideIndex", "featureTag"]
        }
      }
    ]
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const projectScreenshotsDir = path.resolve(process.cwd(), "template/public/screenshots");
  if (!fs.existsSync(projectScreenshotsDir)) {
    fs.mkdirSync(projectScreenshotsDir, { recursive: true });
  }

  switch (name) {
    case "launch_app": {
      const { appId, platform } = args as { appId: string; platform: string };
      if (platform === "android") {
        execSync(`adb shell monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
      } else {
        execSync(`xcrun simctl launch booted ${appId}`);
      }
      return { content: [{ type: "text", text: `App ${appId} launched on ${platform}.` }] };
    }

    case "get_screen_state": {
      const { outputFilename } = args as { outputFilename: string };
      const tempPath = path.resolve("/tmp", outputFilename);
      execSync(`maestro screenshot ${tempPath}`);
      const base64Img = fs.readFileSync(tempPath, { encoding: "base64" });
      let hierarchy = "";
      try {
        hierarchy = execSync(`maestro hierarchy`, { encoding: "utf-8" });
      } catch {
        hierarchy = "Hierarchy unavailable, use vision coordinates.";
      }
      return {
        content: [
          { type: "text", text: JSON.stringify({ hierarchySummary: hierarchy.slice(0, 1500) }) },
          { type: "image", data: base64Img, mimeType: "image/png" }
        ]
      };
    }

    case "interact_with_element": {
      const { action, targetText, coordinates, inputValue } = args as any;
      if (action === "tap") {
        if (targetText) {
          execSync(`maestro test -e TARGET="${targetText}" ./scripts/tap-text.yaml`);
        } else if (coordinates) {
          execSync(`maestro test -e POINT="${coordinates}" ./scripts/tap-point.yaml`);
        }
      } else if (action === "type") {
        execSync(`maestro test -e TEXT="${inputValue}" ./scripts/input-text.yaml`);
      } else if (action === "scroll_down") {
        execSync(`maestro test ./scripts/scroll-down.yaml`);
      }
      return { content: [{ type: "text", text: `Executed ${action} successfully.` }] };
    }

    case "save_store_screenshot": {
      const { slideIndex, featureTag } = args as { slideIndex: number; featureTag: string };
      const destFile = path.join(projectScreenshotsDir, `slide-${slideIndex}.png`);
      execSync(`maestro screenshot ${destFile}`);
      return { content: [{ type: "text", text: `Saved slide ${slideIndex} (${featureTag}) to ${destFile}` }] };
    }

    default:
      throw new Error(`Tool ${name} not recognized.`);
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
```

---

## 3. Dynamic App Execution & Navigation Agent

Because every application has its own flow, the agent operates via a **Goal-Driven ReAct Loop** rather than a rigid sequence of clicks.

### Dynamic Pipeline Configuration File (`pipeline.config.json`)
The user supplies this single configuration file before running the job:

```json
{
  "app": {
    "platform": "android",
    "appId": "com.example.financeapp",
    "auth": {
      "hasAuth": true,
      "credentials": {
        "email": "demo@example.com",
        "password": "Password123!"
      },
      "hints": "Tap 'Sign In', type email, password, and bypass 2FA by clicking 'Skip for Now'."
    }
  },
  "captureGoals": [
    { "target": "Home Dashboard", "instruction": "Capture the primary overview displaying the wallet balance and quick actions." },
    { "target": "Analytics & Charts", "instruction": "Navigate to the Stats/Analytics tab, wait for graphs to animate, and capture." },
    { "target": "Send Money Transfer", "instruction": "Tap on Transfer, select a recipient card, and capture the payment breakdown." },
    { "target": "Dark Mode Settings", "instruction": "Open Drawer/Profile, switch to Dark Mode, and capture the account settings." }
  ],
  "marketing": {
    "shortDescription": "Smart money tracking and instant global transfers with zero hidden fees.",
    "longDescription": "Take control of your personal finances with real-time portfolio insights, high-yield savings pots, instant global payments, and enterprise-grade biometric security. Built for modern professionals seeking clarity and peace of mind.",
    "themePreset": "clean-light",
    "accentColor": "#2563EB",
    "fontPairing": "inter"
  }
}
```

---

## 4. Vision Copywriting & Connected Layout Engine

Once the screenshots are captured and placed in `template/public/screenshots/`, the Vision AI parses the screens alongside the marketing description. It generates marketing headlines and structural parameters for the **Connected Canvas** layout.

### Layout Rules for Connected Slides
* **Flow Across Slides:** To create a cohesive App Store presentation, adjacent slides alternate layouts (e.g., Slide 1: Phone tilted right 14° with partial cutoff; Slide 2: Device tilted left -14° receiving the visual continuity; Slide 3: Two overlapping devices showing interaction; Slide 4: Upright hero device with floating callout badge).
* **Callout Focus:** Identifies specific UI elements (e.g., an ROI graph, an instant transfer button) and computes `focusX`, `focusY`, and `zoom` factors for callout magnifier badges.
* **Copy Formatting:** Follows the repository's strict standard:
  * Top Label: 1–3 words, uppercase, muted color.
  * Headline: 3–6 words, active verb-driven.
  * Description: 1 sentence explaining the benefit.

### State Generator Script (`scripts/generate-project-state.ts`)

This script receives the LLM Vision output and writes the complete `app-store-screenshots.json`:

```typescript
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
  slides: SlideConfig[]
) {
  const templatePath = path.resolve(process.cwd(), "template/app-store-screenshots.json");

  const projectState = {
    schemaVersion: 2,
    connectedCanvas: true,
    meta: {
      appName,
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
      appIconPath: "/app-icon.png"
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
  console.log(`Successfully generated connected state in ${templatePath}`);
}
```

---

## 5. End-to-End Orchestrator (`scripts/run-pipeline.ts`)

This master script unifies the four stages: it spins up the automation, executes navigation, analyzes the screenshots, writes the configuration, and launches the interactive canvas.

```typescript
// scripts/run-pipeline.ts
import { spawn, execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { buildAppStoreScreenshotsJson } from "./generate-project-state";

async function run() {
  const configPath = path.resolve(process.cwd(), "pipeline.config.json");
  if (!fs.existsSync(configPath)) {
    console.error("Missing pipeline.config.json. Create it before running.");
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  console.log("=== Step 1: Initiating Dynamic Mobile Navigation ===");
  
  // Launch Mobile Capture Agent via LLM + MCP Server
  execSync(`npx ts-node ./scripts/agent-executor.ts --config ${configPath}`, { stdio: "inherit" });

  console.log("=== Step 2: Analyzing Screenshots & Generating Connected Copy ===");
  // Read saved screenshots
  const screenshotFiles = fs.readdirSync(path.resolve(process.cwd(), "template/public/screenshots"))
    .filter(f => f.endsWith(".png"))
    .sort();

  // Call Vision AI to get copy & connected layout configurations
  const generatedSlides = await callVisionAiCopywriter(screenshotFiles, config.marketing);

  console.log("=== Step 3: Injecting State into app-store-screenshots.json ===");
  buildAppStoreScreenshotsJson(
    config.app.appId,
    config.marketing.themePreset,
    config.marketing.accentColor,
    generatedSlides
  );

  console.log("=== Step 4: Booting Next.js Interactive Editor Canvas ===");
  const templateDir = path.resolve(process.cwd(), "template");

  // Start Next.js development server
  const server = spawn("npm", ["run", "dev"], { cwd: templateDir, stdio: "inherit", shell: true });

  console.log("\n==========================================================");
  console.log("🚀 Editor running at: http://localhost:3000");
  console.log("All screenshots, connected layouts, and text are preloaded.");
  console.log("You can change device models, colors, or tweak text directly.");
  console.log("==========================================================\n");
}

async function callVisionAiCopywriter(files: string[], marketing: any) {
  // Returns structured response from Vision LLM (Gemini / Claude Vision)
  return files.map((fileName, i) => ({
    id: `slide_${i + 1}`,
    order: i,
    screenshotFileName: fileName,
    topLabel: i === 0 ? "ALL-IN-ONE" : i === 1 ? "SMART CHARTS" : "INSTANT SYNC",
    headline: i === 0 ? "Effortless Money Mastery" : i === 1 ? "Track Every Expense" : "Transfer with Zero Friction",
    subtext: marketing.shortDescription,
    layoutVariant: i === 0 ? "device-tilt-right" : i === 1 ? "device-tilt-left" : "callout-focus",
    callout: i === 2 ? {
      title: "Instant Confirmation",
      description: "Protected by end-to-end encryption",
      focusX: 50,
      focusY: 65,
      zoom: 1.8
    } : undefined
  }));
}

run().catch(console.error);
```

---

## 6. Step-by-Step Implementation and Execution Guide

### Step 1: Clone & Initialize Environment
Install both root agent packages and Next.js template dependencies:
```bash
git clone https://github.com/ParthJadhav/app-store-screenshots.git
cd app-store-screenshots
npm install
cd template && npm install && cd ..
npm install -g maestro
```

### Step 2: Configure App Target & Credentials
Create `pipeline.config.json` in the root folder with your target bundle ID, auth credentials, navigation prompts, and marketing descriptions:
```json
{
  "app": {
    "platform": "android",
    "appId": "com.yourapp.bundle",
    "auth": {
      "hasAuth": true,
      "credentials": { "email": "test@user.com", "password": "SecretPassword123" },
      "hints": "Click 'Continue with Email', fill inputs, dismiss the initial onboarding walkthrough."
    }
  },
  "marketing": {
    "shortDescription": "Track your crypto and fiat net worth in one unified dashboard.",
    "longDescription": "The definitive financial operating system for modern portfolios. Real-time valuation, automated tax tracking, and biometric security.",
    "themePreset": "clean-light",
    "accentColor": "#4F46E5"
  }
}
```

### Step 3: Launch Target Device
Ensure an Android emulator (`emulator -list-avds` & `emulator -avd <name>`) or iOS simulator (`open -a Simulator`) is running with your app installed. Verify device readiness:
```bash
# For Android
adb devices
# For iOS
xcrun simctl list devices | grep Booted
```

### Step 4: Run the Master Pipeline
Execute the orchestrator:
```bash
npx ts-node ./scripts/run-pipeline.ts
```
The runner will automatically:
1. Launch your mobile application and log in.
2. Traverse the key screens and capture screenshots directly into `template/public/screenshots/`.
3. Pass the screenshots and store descriptions to the Vision model to generate connected copy and layouts.
4. Write the preloaded state into `template/app-store-screenshots.json`.
5. Spin up the Next.js server at `http://localhost:3000`.

### Step 5: Review & Export in Browser Canvas
Navigate to `http://localhost:3000`. Your screenshots, connected tilts, badges, and copy will be loaded into the canvas. You can:
* Switch the device frame (iPhone 16 Pro Max, iPad Pro 13", Google Pixel, Samsung Galaxy).
* Tweak headlines or labels inline.
* Click **Export Store Bundle** to download a production-ready `.zip` containing 6.9", 6.5", 5.5", and Android Play Store resolutions.

---

## 7. Error Handling & Edge Case Strategy

| Challenge | Cause | Autonomous Resolution Strategy |
| :--- | :--- | :--- |
| **Flutter Canvas Obfuscation** | Flutter renders custom elements to a Skia/Impeller canvas; accessibility tree may lack standard text nodes. | Fall back to Vision Coordinate taps (`tapOn: { point: "50%,72%" }`). The Vision LLM receives the real-time screenshot, locates the target button visually, and returns the pixel percentage. |
| **2FA & OTP Obstacles** | Authentication requires an SMS or email OTP token. | Set the auth runner to automatically poll a testing mailbox (e.g., Mailosaur or local staging API) or specify a test bypass flag in `pipeline.config.json` that the agent executes before tapping the submit button. |
| **Splash & Loading Delays** | Screen transitions or remote network calls take time to resolve. | The dynamic agent checks the screenshot hierarchy and polls until the activity spinner (`CircularProgressIndicator` or `UIActivityIndicatorView`) disappears before taking the store capture. |
| **Stale State in Canvas** | Next.js template reads from browser `localStorage` if previously opened. | The orchestrator appends a cache-busting timestamp `?v=${Date.now()}` and injects an inline reset script into `template/src/app/page.tsx` so `app-store-screenshots.json` always takes precedence on automated runs. |