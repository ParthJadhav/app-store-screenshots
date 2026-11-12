# App Store & Google Play Screenshots Generator

A Next.js visual editor and mobile capture pipeline for creating App Store and Google Play marketing screenshots. Includes live ADB screen capture, cross-platform system-bar sanitization, multiple iPhone hardware frames, a connected 2D canvas, automated palette and copy generation, and multi-resolution ZIP bundle export.

<p align="center">
  <a href="https://www.skills.sh/parthjadhav/app-store-screenshots/app-store-screenshots"><img src="assets/badges/skills-installs.svg" alt="14.1K installs on skills.sh" width="32%" /></a>
  <a href="https://trendshift.io/repositories/22880#achievements"><img src="assets/badges/github-trending.svg" alt="GitHub Trending #12 in TypeScript on June 16, 2026" width="32%" /></a>
  <a href="https://trendshift.io/repositories/22880#achievements"><img src="assets/badges/trendshift-daily.svg" alt="Trendshift #10 Repository of the Day across all languages on March 10, 2026" width="32%" /></a>
</p>

![Current connected-canvas editor showing a Bloom screenshot deck](example.png)

Example screenshots generated with this tool were accepted for [Bloom Coffee Shelf Recipe on the App Store](https://apps.apple.com/us/app/bloom-coffee-shelf-recipe/id6759914524).

---

## Quick Start

**Requirements:** Node.js `20.9+`, `npm`, and (for live Android capture) `adb` with USB debugging enabled.

```bash
# 1. Install root pipeline and editor dependencies
npm install
npm --prefix template install

# 2. Start the visual editor at http://localhost:3000
npm run editor:dev

# Or capture directly from a connected Android device by package ID:
npm run capture:manual -- --appId com.example.app
```

---

## Modes of Usage

Choose the workflow that fits your release process. Full flags, API routes, and troubleshooting live in **[docs/USAGE_MODES.md](docs/USAGE_MODES.md)**.

| Mode | Command | Best For |
|---|---|---|
| **1. Automated Capture Pipeline** | `npm run pipeline` (`--quick` / `--no-server`) | Guided setup, UI tree navigation, capture, sanitization, copy & theme generation |
| **2. Manual Terminal Capture** | `npm run capture:manual -- --appId <pkg>` | Navigating on a real phone/emulator and snapping screens with `+` or `Enter` |
| **3. Web Visual Editor** | `npm run editor:dev` -> `http://localhost:3000` | Interactive layout, 2D drag across screens, Style Lab, Dual Devices, ZIP export |
| **4. Batch Reprocess Static PNGs** | `npx tsx scripts/reprocess-existing-slides.ts <appId>` | Converting existing captures into clean iOS/Android assets and updating decks |

### Capture & Copy Pipeline Details

- **Local UI-Metadata Copy Engine (Default):** `manual-operator.ts` and `vision-copywriter.ts` extract visible on-screen UI hierarchy text (`slide-*.meta.json` via `uiautomator`) and derive screen-specific labels and headlines offline with no external API keys required.
- **Optional Cloud Vision Copywriting:** Add `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY` in `.env` (see `.env.example`) to use external vision models instead of the offline engine.
- **Cross-Platform Sanitization (`scripts/system-bar-cropper.ts`):** Removes Android status bar icons, preserves bottom navigation tabs, extends the clean header seamlessly to Apple's `1320/2868` screen aspect (`1080×2347`) with no black letterbox padding, and composites a contrast-aware `9:41` status bar.

---

## Editor Features

- **Connected Canvas & 2D Drag** — drag devices, captions, images, and badges freely across screen boundaries with subtle magnetic snapping to screen centers and shared seams, or switch to **Isolated** mode.
- **Multiple iPhone Hardware Frames (`Auto` + 4 Styles)** — set deck-wide in the toolbar or per screen in the inspector:
  - `Auto (Smart Fit)` — inspects each screenshot's top center and selects notch-free **`Clean Pro`** whenever logos or tight headers would collide with the Dynamic Island.
  - `Clean Pro (No Notch)` — edge-to-edge dark titanium bezel with speaker slit tucked inside the frame rim.
  - `Silver Titanium (No Notch)` — brushed silver aluminum bezel with zero screen cutout.
  - `Matte Studio (No Notch)` — minimalist ceramic matte unibody bezel.
  - `Dynamic Island` — Apple's `public/frames/iphone-portrait.png` bezel.
- **Dual-Device Layouts Per Screen** — switch any slide between `1 Device` and `2 Devices` with `Front Right`, `Front Left`, `Side by Side`, and `3D Stacked` presets plus device opacity (`40%–100%`).
- **Auto Theme & App Presets** — detect a matching palette and backdrop from captured screenshots (`/api/auto-theme`) or apply 7 built-in presets (`Yuka`, `Revolut`, `Linear`, `Blinkist`, `Duolingo`, `Airbnb`, `Raycast`).
- **Style Lab & Scene Playground** — preview 4 complete looks side by side, lock Colors / Type / Layout / Scene individually, save favorites, and tune backdrop, glow, shadow, 3D tilt, headline scale, weight, and case globally.
- **Callouts, Overlays & Localization** — circular/rounded zoom loupes, PNG/JPG overlays with directional edge fades, WOFF2/WOFF/TTF/OTF font imports, multi-locale decks with RTL-aware layout, and 50-step Undo/Redo.
- **Store Export Bundle** — exports opaque 24-bit RGB PNGs bundled as a ZIP organized by `platform/device/WxH/locale/`, waiting for full image decode before writing frames.
- **Autosave & Multi-Project Sync** — persists `schemaVersion: 3` state to `template/app-store-screenshots.json` (plus `localStorage` mirror and ETag conflict protection) alongside `projects/<appId>/`.

---

## Optional Skill & MCP Integration

Conforms to the `SKILL.md` package format (`skills/app-store-screenshots/`) and includes a Model Context Protocol server (`tools/mobile-capture-mcp/`):

```bash
# Install the skill package
npx skills add ParthJadhav/app-store-screenshots

# Build and start the local capture MCP server
npm run mcp:build
npm run mcp:start
```

---

## Repository Structure

```text
.
├── docs/
│   ├── USAGE_MODES.md                 # Full CLI, API, editor, and troubleshooting guide
│   └── retrospectives/navigation.md
├── scripts/
│   ├── run-pipeline.ts                # Interactive & quick capture pipeline orchestrator
│   ├── manual-operator.ts             # Live ADB terminal snapper (+) with UI XML extraction
│   ├── agent-executor.ts              # Headless device navigation & capture runner
│   ├── system-bar-cropper.ts          # Cross-platform iOS 9:41 safe-area & Android cropper
│   ├── vision-copywriter.ts           # Offline UI XML + optional Vision API copywriter
│   ├── auto-theme-detector.ts         # Palette & scene extractor from captured screenshots
│   ├── generate-project-state.ts      # Balanced slide deck builder (schemaVersion 3)
│   ├── reprocess-existing-slides.ts   # Batch iOS/Android sanitizer for existing PNGs
│   └── kill-server.ts                 # Port-3000 process cleanup helper
├── template/                          # Next.js 16 + Tailwind + shadcn/ui visual editor
│   ├── app-store-screenshots.json     # Active deck state
│   ├── public/frames/                 # Apple Design Resources bezels
│   └── src/
│       ├── app/api/                   # /project, /frames, /capture-device, /auto-theme, /upload
│       ├── components/editor/         # Toolbar, Canvas, Device Frames, Inspector, Style Lab
│       └── lib/                       # Constants, Contrast, Export, Scene, Validation, Storage
├── tools/mobile-capture-mcp/          # MCP server for mobile navigation & capture
├── projects/<appId>/                  # Isolated per-app captures & saved decks (gitignored)
├── skills/app-store-screenshots/      # Canonical skill definition, copy formulas & style specs
├── CREDITS.md                         # Attribution, bezel license notice & open-source stack
├── CONTRIBUTING.md                    # Contributor guidelines & test workflows
└── LICENSE                            # MIT License
```

See [template/README.md](template/README.md) for editor internals and iPhone Duo documentation.

---

## Export Sizes

### Apple App Store

| Device | Resolution |
|---|---|
| iPhone 6.9" | 1320 x 2868 |
| iPhone 6.5" | 1284 x 2778 |
| iPhone 6.3" | 1206 x 2622 |
| iPhone 6.1" | 1125 x 2436 |
| iPad 13" | 2064 x 2752 |
| iPad Pro 12.9" | 2048 x 2732 |
| Apple TV | 3840 x 2160, 1920 x 1080 |
| Apple Watch Ultra | 422 x 514, 410 x 502 |
| Apple Watch Series 10 / 7 / 4 / 3 | 416 x 496, 396 x 484, 368 x 448, 312 x 390 |
| CarPlay (iPhone slot, landscape) | 2868 x 1320, 2778 x 1284, 2622 x 1206, 2436 x 1125 |
| iPhone Duo outer display | 1398 x 2034 portrait, 2034 x 1398 landscape |
| iPhone Duo inner display | 2007 x 2853 portrait, 2853 x 2007 landscape |

[`skills/app-store-screenshots/iphone-duo.md`](skills/app-store-screenshots/iphone-duo.md) documents iPhone Duo display pairings (`Folded + open`) and placement rules. Apple's product bezels in `template/public/frames/` are licensed by Apple for mock-ups of apps for Apple platforms only.

### App Store Creative Assets & Mac App Store

| Asset | Resolution |
|---|---|
| Universal (header + search results) | 5244 x 2950 |
| Product page header | 3840 x 1646 |
| Search results (3:2) | 3840 x 2560, 1920 x 1280 |
| Mac (16:10) | 2880 x 1800, 2560 x 1600, 1440 x 900, 1280 x 800 |

### Google Play Store

| Device | Resolution |
|---|---|
| Phone portrait | 1080 x 1920 |
| 7" tablet portrait / landscape | 1200 x 1920 / 1920 x 1200 |
| 10" tablet portrait / landscape | 1600 x 2560 / 2560 x 1600 |
| Feature graphic | 1024 x 500 |

---

## Styles & Copywriting

Ships with **18 named visual styles** in [`skills/app-store-screenshots/style-prompts/`](skills/app-store-screenshots/style-prompts/) and category copy formulas in [`skills/app-store-screenshots/copy-ideas.md`](skills/app-store-screenshots/copy-ideas.md) (also available inside the editor's **Copy ideas** menu).

---

## Verification & Production Checks

```bash
# Root TypeScript check
npx tsc --noEmit

# Editor TypeScript check + production build
npm --prefix template run typecheck
npm --prefix template run build

# MCP server build
npm run mcp:build
```

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

## Credits & License

- Created by **[Parth Jadhav](https://www.parthjadhav.com/)** — licensed under the **[MIT License](LICENSE)**.
- Full attributions, Apple Design Resources bezel licensing notice, and third-party open-source credits are listed in **[CREDITS.md](CREDITS.md)**.
