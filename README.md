# App Store & Google Play Screenshots Generator

A skill for AI coding agents that scaffolds a production-ready Next.js editor for App Store and Google Play marketing screenshots. It gives you a connected canvas, real device frames, inspector controls, persistent project state, and one-click export bundles at store-ready sizes.

See samples and install steps on the [App Store Screenshots page](https://www.parthjadhav.com/products/app-store-screenshots). Already have screenshots? [Check their sizes](https://www.parthjadhav.com/products/app-store-screenshots/sizes) against App Store Connect's requirements.

This is a skill for Claude Code, Codex, Cursor and other coding agents. Install it:

```bash
npx skills add ParthJadhav/app-store-screenshots
```

Then paste this into your agent:

```text
Build App Store and Google Play screenshots for my app.
```

<p align="center">
  <a href="https://www.skills.sh/parthjadhav/app-store-screenshots/app-store-screenshots"><img src="assets/badges/skills-installs.svg" alt="14.1K installs on skills.sh" width="24%" /></a>
  <a href="https://trendshift.io/repositories/22880#achievements"><img src="assets/badges/github-trending.svg" alt="GitHub Trending #12 in TypeScript on June 16, 2026" width="24%" /></a>
  <a href="https://trendshift.io/repositories/22880#achievements"><img src="assets/badges/trendshift-daily.svg" alt="Trendshift #10 Repository of the Day across all languages on March 10, 2026" width="24%" /></a>
  <a href="https://www.producthunt.com/products/app-store-screenshots"><img src="assets/badges/product-hunt.svg" alt="Product Hunt #8 Day Rank on October 28, 2026" width="24%" /></a>
</p>

![Current connected-canvas editor showing a Bloom screenshot deck](example.png)

Example screenshots generated with this skill were accepted for [Bloom Coffee Shelf Recipe on the App Store](https://apps.apple.com/us/app/bloom-coffee-shelf-recipe/id6759914524).

## What It Does

- Builds a full screenshot editor instead of a static one-off page
- Turns raw app captures into ad-style slides with big readable copy
- Lets phones, captions, and decorative elements span adjacent screenshots on one connected canvas
- Keeps older projects safe with isolated-screen export mode until you opt into connected crops
- Saves every deck to `app-store-screenshots.json`, so the project is git-trackable and resumable
- Uploads picked screenshots into `public/screenshots/uploaded/<hash>.png`
- Supports iPhone, iPhone Duo (outer and inner displays, portrait and landscape), iPad, Apple Vision Pro, Apple TV, Apple Watch, CarPlay, Mac, Android phone, Android tablet, Android foldable, and Play Store feature graphic decks
- Makes App Store creative assets for the product page header and search results (one universal 5244 x 2950 asset, or separate header and search assets)
- Exports exact PNG bundles for all required App Store, Mac App Store, and Google Play sizes
- Supports locales, RTL-aware copy/layout guidance, reusable themes, and in-place project migration
- Ships 18 named visual styles with deep specs and a headline copy library

## Current Editor UI

- **Device controls** – Add a device or a second display in the inspector. Remove it beside the screenshot picker or select it on the canvas and press Delete. Undo restores the layer. Use ⌘/Ctrl + Delete to remove a whole screen.
- **Connected canvas** - view the whole screenshot strip at once, drag elements across screen boundaries, then export each screen as a precise crop.
- **Isolated mode** - preserve legacy decks where offscreen elements should not leak into neighboring exports.
- **Find a screen** — press ⌘K or Ctrl+K to search across devices by text, layout or screen number. Each deck remembers your last screen until you reload.
- **Fit all screens** — use the columns button beside the zoom controls to review the entire strip. Select a screen and click **Fit active screen** to return to detail.
- **Canvas controls** - drag text to move it or click to edit it, zoom with Ctrl/⌘ + scroll or a pinch, pan with Space + drag or the middle mouse button, nudge the selection with the arrow keys, align layers to nearby edges and centres while dragging (Alt places freely), and hold Shift to rotate in 15° steps. On touch screens, tap to select, then drag or resize with finger-sized handles.
- **Screen sidebar** - add, select, and drag-to-reorder screens with live thumbnails; long decks only draw the thumbnails near view.
- **Inspector** - edit layout, labels, headlines, screenshots, element stacking, and transforms from the right panel. A **Copy ideas** menu next to the headline drops in a proven formula to rewrite. On a phone it docks under the canvas as a bottom sheet.
- **Theme picker** - switch palette presets from the toolbar, including one preset per named style.
- **Style Lab** - see four complete looks for your deck side by side (palette, type, layout rhythm and scene), keep the parts you like with Colors/Type/Layout/Scene locks, shuffle or remix the rest, save favourites, apply one as a single undoable edit, and export a comparison image.
- **Scene Playground** - restyle every screen at once: backdrops (gradient, solid, aurora, spotlight, grid, dots, ruled) that can flow across the whole strip, decorations, device shadow, glow and 3D tilt, and headline weight, case and alignment.
- **Magnifier** - add a loupe to any screen that zooms into one detail of its screenshot; aim it on a thumbnail, set the zoom and shape, and drag it anywhere.
- **Platform switcher** - iOS, Mac, and Android tabs keep every deck side by side while sharing the same editor workflow.
- **Device selector** - iPhone, iPad, iPhone Duo outer and inner, Apple Vision Pro, Apple TV, Apple Watch, CarPlay, and App Store creative assets under iOS; Android phone, Android tablets, Android foldables, and the feature graphic under Android. The Mac tab is a single 16:10 Mac deck.
- **Autosave** - writes to disk through `/api/project`, mirrors to `localStorage`, and detects newer disk revisions before overwriting work from another tab or agent. An idle editor reloads when the project file changes on disk, so agent edits appear live; if you have unsaved work you choose which version to keep. Failed saves can be retried; unsaved edits trigger a warning before leaving.
- **Export bundle** - downloads a zip organized by platform, device, resolution, and locale. The arrow beside it exports just the selected screen, or every device you've worked on in one zip. Track progress by device, language and screen, or cancel to resume editing.
- **Languages** - add and remove the project's languages under **More → Languages…**; each language has its own copy and export folder.
- **Elements** - duplicate a text or image element, or copy and paste it between screens and devices with ⌘C / ⌘V.
- **Light and dark editor** - the editor follows the system appearance, or stays light or dark (**More** menu). Screenshots are unaffected.

Tip: when capturing source iPhone screenshots, the 6.1-inch simulator is usually the easiest starting point because it reduces manual image adjustment inside the frames.

## Install

### Using npx skills

```bash
npx skills add ParthJadhav/app-store-screenshots
```

Install globally:

```bash
npx skills add ParthJadhav/app-store-screenshots -g
```

Install for a specific agent:

```bash
npx skills add ParthJadhav/app-store-screenshots -a claude-code
```

This works with Claude Code, Cursor, Windsurf, OpenCode, Codex, and other agents supported by [`skills`](https://github.com/vercel-labs/skills).

### Manual install

If you followed the earlier instructions, which cloned straight into `~/.claude/skills/app-store-screenshots`, delete that folder first. Otherwise `ln -s` silently puts the link inside it.

```bash
git clone https://github.com/ParthJadhav/app-store-screenshots ~/app-store-screenshots
mkdir -p ~/.claude/skills
ln -s ~/app-store-screenshots/skills/app-store-screenshots ~/.claude/skills/app-store-screenshots
```

Keep the clone, because the link points into it. To update, run `git -C ~/app-store-screenshots pull`.

Where symlinks aren't available, copy `~/app-store-screenshots/skills/app-store-screenshots` to `~/.claude/skills/app-store-screenshots` instead, and copy it again after each update.

## Usage

Once installed, ask your coding agent for store screenshots:

```text
Build App Store and Google Play screenshots for my app.
```

The skill guides the agent to ask for your app context, source screenshots, platforms, locales, visual direction, and slide count before generating the editor project.

If your app is live and you don’t have the icon handy, the skill can offer an optional [easybrandkit](https://github.com/MakersMCP/easybrandkit) lookup. With your permission it reads the public listing and site for an icon, colors and font suggestions. Review the results before using them. You still supply original app screenshots.

## Updating

Come back to the same project for each release or new language. The skill skips the setup questions and continues with your existing decks.

1. **Update the skill.** Run `npx skills update app-store-screenshots`, or follow [Manual install](#manual-install) if you cloned it.
2. **Update your project.** Open it and ask your agent to continue with your screenshots. If the skill has a newer editor, it asks before updating.

An update backs up the project first and keeps your decks, screenshots and custom themes. Changes you made by hand to the editor's code are replaced; you can copy them back from the backup.

## Example Prompts

```text
Build App Store screenshots for my habit tracker.
The app helps people stay consistent with simple daily routines.
I want 6 slides, clean minimal style, warm neutrals, and a calm premium feel.
```

```text
Generate App Store screenshots for my personal finance app.
The main strengths are fast expense capture, clear monthly trends, and shared budgets.
I want a sharp modern style with high contrast and 7 slides.
```

```text
Build Mac App Store screenshots for my menu-bar utility.
The app lives in the menu bar and finds files on this Mac instantly.
I want 5 slides, a dark Mac window frame, and a calm desktop feel.
```

```text
Build App Store screenshots for my language learning app.
I need English, German, and Arabic screenshot sets.
Use two reusable themes: clean-light and dark-bold.
Make sure Arabic slides feel RTL-native, not just translated.
```

## Better Prompt Tips

- Say what the app does in one sentence
- List the top 3-5 features in priority order
- Mention the platforms and devices you need
- Describe the visual style you want
- Say how many slides you want
- Mention required locales or RTL languages
- Provide source screenshot paths, app icon, and style references when available

## What Gets Scaffolded

If starting from an empty folder, the skill creates a Next.js project like this. In a folder that already has files, such as your app's repo, it goes into an `app-store-screenshots/` subfolder and your own files stay as they are.

```text
project/
├── public/
│   ├── mockup.png
│   ├── app-icon.png
│   ├── frames/                 # Apple's device bezels (bundled)
│   └── screenshots/
│       ├── apple/
│       │   ├── iphone/{locale}/01.png
│       │   ├── ipad/{locale}/01.png
│       │   ├── tvos/{locale}/01.png
│       │   ├── watchos/{locale}/01.png
│       │   ├── carplay/{locale}/01.png
│       │   └── mac/{locale}/01.png
│       └── android/
│           ├── phone/{locale}/01.png
│           ├── tablet-7/portrait/{locale}/01.png
│           ├── tablet-10/landscape/{locale}/01.png
│           └── feature-graphic/{locale}/01.png
├── app-store-screenshots.json
├── src/app/
│   ├── layout.tsx
│   └── page.tsx
├── src/components/editor/
│   ├── screenshot-editor.tsx
│   ├── toolbar.tsx
│   ├── sidebar.tsx
│   ├── inspector.tsx
│   ├── preview-stage.tsx
│   ├── slide-canvas.tsx
│   ├── screenshot-picker.tsx
│   └── device-frames.tsx
└── src/lib/
    ├── constants.ts
    ├── defaults.ts
    ├── storage.ts
    ├── image-cache.ts
    ├── export-render.ts
    └── types.ts
```

The template README inside `skills/app-store-screenshots/template/README.md` documents the editor internals in more detail.

## Editor Workflow

1. Capture real app screenshots from a simulator, emulator, or device.
2. Ask your agent to scaffold or migrate the screenshot project.
3. Run the dev server and open the editor.
4. Use the sidebar to organize screens and the inspector to edit copy, layouts, screenshots, and elements.
5. Choose Connected or Isolated mode depending on whether elements should cross screen boundaries.
6. Open **Style Lab** to compare complete looks, or **Scene** to tune backdrop, depth and headline style by hand.
7. Click **Export bundle** to download store-ready PNGs.

Uploaded files are saved under `public/screenshots/uploaded/`, and the canonical deck state is saved in `app-store-screenshots.json`. Commit both to make the deck reproducible after a fresh clone.

## Export Sizes

### Apple App Store

| Device | Resolution |
|--------|------------|
| iPhone 6.9" | 1320 x 2868 |
| iPhone 6.5" | 1284 x 2778 |
| iPhone 6.3" | 1206 x 2622 |
| iPhone 6.1" | 1125 x 2436 |
| iPad 13" | 2064 x 2752 |
| iPad Pro 12.9" | 2048 x 2732 |
| Apple TV | 3840 x 2160, 1920 x 1080 |
| Apple Watch Ultra | 422 x 514, 410 x 502 |
| Apple Watch Series 10 | 416 x 496 |
| Apple Watch Series 7 | 396 x 484 |
| Apple Watch Series 4 | 368 x 448 |
| Apple Watch Series 3 | 312 x 390 |
| CarPlay (iPhone slot, landscape) | 2868 x 1320, 2778 x 1284, 2622 x 1206, 2436 x 1125 |
| iPhone Duo outer display | 1398 x 2034 portrait, 2034 x 1398 landscape |
| iPhone Duo inner display | 2007 x 2853 portrait, 2853 x 2007 landscape |

App Store Connect has no CarPlay screenshot slot: CarPlay shots are uploaded into the iPhone slot, so the CarPlay deck exports landscape iPhone sizes with a head-unit frame.

Each iPhone Duo display and orientation has its own deck, so portrait and landscape keep independent compositions. Landscape decks make the device the hero under a one-line headline, and **Folded + open** pairs the closed phone with the opened one. [`iphone-duo.md`](skills/app-store-screenshots/iphone-duo.md) has the design research and the rules the skill follows: the displays, what real Duo captures look like, and what the first published sets do. Use real captures from each display: a capture from another display is letterboxed, never cropped or stretched, and the editor says so. Apple's product bezels from [Apple Design Resources](https://developer.apple.com/design/resources/) ship in the template's `public/frames/`, so iPhone, iPad, Apple Watch, Apple TV, Mac and iPhone Duo are drawn in Apple's own frames. The editor measures each frame's screen cutout. Swap a file for another finish from Apple's pack. Apple licenses the bezels for mock-ups of apps for Apple platforms only. See the [template README](skills/app-store-screenshots/template/README.md#iphone-duo) for the file names.

### App Store creative assets

| Asset | Resolution |
|-------|------------|
| Universal (header + search results) | 5244 x 2950 |
| Product page header | 3840 x 1646 |
| Search results (3:2) | 3840 x 2560, 1920 x 1280 |

Creative assets use the deck's theme, font, scene and editable copy, with layouts kept inside the art safe area measured from Apple's templates. The editor shows non-exporting safe-area guides and, for the universal asset, estimated header and search crops with live previews. Check final placement in App Store Connect's Preview tool.

### Apple Vision Pro

Choose **iOS → Apple Vision Pro** for a [3840 × 2160 spatial capture](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/). The editor presents the view without a hardware bezel.

### Mac App Store

| Device | Resolution |
|--------|------------|
| Mac (16:10) | 2880 x 1800, 2560 x 1600, 1440 x 900, 1280 x 800 |

Mac has its own **Mac** tab because App Store Connect lists macOS as a separate platform from the iOS app. Its bundle exports to `macos/mac/<WxH>/<locale>/`, next to `ios/...` and `android/...`. The Mac window frame has a 16:10 content area, so a full-screen 16:10 capture fills it without cropping.

### Google Play Store

| Device | Resolution |
|--------|------------|
| Phone portrait | 1080 x 1920 |
| 7" tablet portrait | 1200 x 1920 |
| 7" tablet landscape | 1920 x 1200 |
| 10" tablet portrait | 1600 x 2560 |
| 10" tablet landscape | 2560 x 1600 |
| Foldable outer portrait | 1600 x 2560 |
| Foldable 4:3 inner landscape | 2880 x 2160 |
| Foldable 1:1 inner | 2160 x 2160 |
| Feature graphic | 1024 x 500 |

Screenshots are designed at the largest size for each device and scaled down for smaller exports. Every export waits until each screenshot has actually painted (Safari/WebKit decodes them asynchronously) and warns instead of silently writing a blank device. Android, iPad, Apple Vision Pro, Apple TV, Apple Watch, CarPlay and Mac frames are CSS-rendered, iPhone uses the included `mockup.png` bezel, and Apple devices use Apple's bundled bezels. Every PNG is opaque 24-bit RGB with no alpha channel.

## Project State

- `app-store-screenshots.json` is the source of truth for app name, active platform, active device, locales, theme, connected-canvas mode, scene, saved Style Lab looks, slides, screenshot paths, magnifiers, and transforms.
- Runtime uploads are written to `public/screenshots/uploaded/<hash>.png`.
- The editor reads `localStorage` first for fast paint, then reconciles with the project file.
- Older project files are migrated to schema v2 on load while keeping legacy decks isolated unless connected mode was already enabled.
- Custom themes live in `src/lib/constants.ts`; unknown theme ids fall back to `clean-light`.

## Styles and Copy

The skill ships 18 named visual styles. Each one has a deep spec in `skills/app-store-screenshots/style-prompts/` covering palette, typography, headline emphasis, layout rhythm, decoration density, cross-screen moments, and copy voice. Browse rendered samples and copy-paste prompts in the [style gallery](https://www.parthjadhav.com/products/app-store-screenshots/styles).

| Style | Good for |
|-------|----------|
| Hand-Drawn Editorial Tasks | Productivity, tasks, notes with designer taste |
| Retro Rubberhose Mascot | Cozy habit and wellness apps with a mascot |
| Moody Curated Dating | Members-only dating, dinner clubs, premium lifestyle |
| Paper Sticker Skeuomorphic | Student organizers, notes, hobby apps |
| Dreamy Pastel Couples | Couples, long-distance, pet companions |
| Glossy 3D K-Beauty Creator | Creator economy, fan communities, beauty |
| Liquid Glass Aurora | Premium iOS-native utilities, AI assistants |
| Swiss Grid Bold | Finance, dev tools, analytics, B2B |
| Neon Athletic Night | Fitness, running, strength, recovery |
| Magazine Cover Editorial | Food, recipes, reading, travel, coffee |
| Candy Pop Social | Social, friends, events, gen-Z consumer |
| Soft Clay Wellness | Meditation, sleep, journaling, health |
| Midnight Glow Pro | AI, dev tools, pro productivity, power-user finance |
| Risograph Zine | Music, events, podcasts, indie creative apps |
| Bento Keynote Grid | Feature-dense productivity, health, finance, utilities |
| Toybox Primary | Kids learning, families, beginners, casual games |
| Quiet Japandi | Notes, calendars, reading, tea, minimalist utilities |
| Vintage Travel Poster | Travel, maps, outdoors, weather, road trips |

Name a style in your prompt ("use Swiss Grid Bold") and the agent applies the whole spec. Every named style also has a matching palette preset in the editor's toolbar theme picker.

For headlines, `skills/app-store-screenshots/copy-ideas.md` has formulas per slide role, ready lines for 13 app categories, eyebrow labels, a weak-to-better table, deck arcs, and localization notes. The same formulas sit in the inspector's **Copy ideas** menu next to the headline field.

## Design Standards

- Screenshots are ads, not documentation
- Each slide should sell one clear user outcome
- Headlines should pass the one-second thumbnail test
- Adjacent slides should vary layout and device placement
- Cross-screen elements should never split required text or critical UI
- Exported crops must still work as standalone screenshots

## Tech Stack

| Dependency | Purpose |
|------------|---------|
| Next.js | Dev server and app shell |
| React | Editor UI |
| TypeScript | Project and slide state safety |
| zod | Project file validation |
| Tailwind CSS 4 | Styling |
| shadcn/ui + Radix | Controls, dialogs, selects, tooltips |
| html-to-image | Exact PNG rendering |
| JSZip | Bundle downloads |
| dnd-kit | Screen reordering |
| react-rnd | Draggable and resizable canvas elements |

## Requirements

- Node.js 20.9+
- One of bun, pnpm, yarn, or npm

## Contributing

Contributions are welcome, especially around export reliability, screenshot design guidance, migrations, and cross-agent compatibility. Start with `CONTRIBUTING.md`.

## License

MIT

## Author

Created by [Parth Jadhav](https://www.parthjadhav.com/).
