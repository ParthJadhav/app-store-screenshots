# Editor end-to-end verification

The product under test is this Next.js editor template. `promo/` demo applications are outside this suite. Every scaffold copies the config, tests, fixtures, harnesses and its own GitHub Actions workflow.

## Run it

Requires Node.js >=22.12, Bun 1.3.9 and installed Google Chrome. App runtime itself supports Node >=20.9. Tester Army is pinned to `e2e@0.26.1`, `@e2e-dev/web@0.17.2`, `playwright@1.66.0`. No `agent.*` steps or model credentials are used in this deterministic suite.

```bash
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run test:unit
bun run build
bun run test:e2e:list
bun run test:e2e
SCREENSHOTS_E2E_PRODUCTION=1 bun run test:e2e
npx playwright install webkit firefox   # once
bun run test:browsers
```

`bun run lint` (ESLint, zero warnings allowed) and `bun run test:unit` (Vitest tests in `tests/unit/` for placement and snapping, deck operations, re-reading images changed on disk, locales and language removal, device sizes, project validation, export plans and bundle names, element duplicate/copy/paste, the editor appearance, the phone sheet's stops, JSON comparison and the 24-bit PNG encoder) need no browser and finish in seconds.

`bun run test:e2e` runs 58 tests. These include 55 direct Tester Army tests (27 in `tests/editor.e2e.ts`, 12 for Style Lab, Scene Playground and the magnifier in `tests/scene-style-lab.e2e.ts`, 16 for iPhone Duo, tablet orientation, App Store creatives and the issue 41 export regression in `tests/targets.e2e.ts`), plus three tests that run the browser/export, UI and API regression groups. Nested loops cover every advertised device size, layout, orientation, theme and built-in font. Counts refer to test/group definitions, not every loop iteration.

For one direct regression:

```bash
E2E_TELEMETRY_DISABLED=1 npx e2e run tests/editor.e2e.ts --grep 'watchos opens'
```

For the existing harnesses against a server you have already started in a **disposable** project:

```bash
bun run test:regression http://localhost:4312
BUG_BASH_FILTER='connected overlays' node tests/harness/bug-bash.cjs http://localhost:4312
```

These manual commands write the supplied server's disk project and uploads; the normal Tester Army command creates that disposable server automatically.

`bun run test:browsers` runs `tests/harness/cross-browser.cjs` in Playwright's **WebKit** and **Firefox** against its own disposable server on port 4313 (`tests/harness/with-server.cjs` starts and stops it). Per engine it checks three things: typing in the inspector and on the canvas is saved; a deck export holds every PNG at its exact size with the screenshot and an overlay actually drawn; and a single-screen export is named and sized correctly. An engine that isn't installed prints `SKIP`; with `REQUIRE_BROWSERS=1`, as in CI, it fails instead. `BROWSERS=webkit` limits the run to one engine. Use `BROWSERS=chrome` for installed Google Chrome. Both harnesses use `afterSave(page, matches, action)` to observe a new project POST matching the edit and confirm that it succeeded. Pass a predicate specific to the edited field. A fixed pause can read an older write while the edit is still queued.

To exercise cold dev compilation after API-only traffic, start `node e2e-army/server.cjs 4312` from this template in one terminal, then run `node scripts/api-bug-bash.cjs http://localhost:4312` from the repository root in another. The server makes a disposable copy; stop it with Ctrl-C afterward. The equivalent standalone-scaffold command is `node tests/harness/api-bug-bash.cjs http://localhost:4312`. Run this before a browser requests the page so it covers the native ESM Tailwind config-loading regression.

## Isolation and artifacts

The runner starts `e2e-army/server.cjs` on port 4312. It makes a unique system temporary directory containing the app, symlinks only `node_modules`, then starts Next with that directory as cwd. `/api/project`, image uploads, font uploads and runtime asset routes therefore read/write the disposable copy. Teardown removes the copy. The server also puts a capture at `/screenshots/e2e/recaptured.png` before Next starts, because `next start` only serves public files present at startup, and writes the copy's path to `.e2e/workspace-<port>` so a test can overwrite that file. An already occupied port causes a startup failure: the config never silently reuses a live editor. Run suites sequentially because API and export harnesses mutate their isolated server project. Tests restore the API project after mutations too.

The browser provider uses Playwright's `channel: 'chrome'` to launch installed **Google Chrome**, then leases its CDP endpoint through the published `BrowserProvider` contract. No Chromium fallback. `SCREENSHOTS_E2E_HEADED=1` opens visible Chrome. Dev mode uses `next dev --webpack`; Turbopack refuses dependency symlinks outside the temporary copy. Production mode copies `.next` from the built template and runs `next start`.

The default `.e2e/` output contains:

- `report.json`: selected tests, status, steps, errors, counts and artifact links.
- `summary.md` and `junit.xml`: readable and CI summaries.
- `artifacts/`: real exported ZIP downloads, failure screenshots and retained failure traces.
- `logs/app.log`, `logs/{api-bug-bash,ui-bug-bash,bug-bash}.log`: application and individual regression group output.
- `evidence/red/report.json`: the initial failing native run proving the undo regression. Only its report and summary were retained; its original screenshots/traces were superseded by later runs.

CI runs typecheck, lint and unit tests together. WebKit and Firefox share a separate job. In each Chrome mode, three jobs start isolated servers in parallel. The UI and browser/export harnesses take the longest, so each gets its own job. The remaining tests, including the API harness and any new untagged tests, run together.

To reproduce one Chrome job, use one of these commands. Set `SCREENSHOTS_E2E_PRODUCTION=1` after building to exercise production. Without a filter, `bun run test:e2e` still runs all three groups sequentially.

```bash
bun run test:e2e --exclude-tag ui-bug-bash,bug-bash
bun run test:e2e --tag ui-bug-bash
bun run test:e2e --tag bug-bash
```

Each Chrome job uploads its own report and artifacts on success or failure. In scaffolded projects, passing jobs omit exported downloads (`results/**/downloads/`). The skill repository uploads them on every run. A newer push to the same branch cancels the run in progress. Dependencies install with the frozen Bun lockfile.

## Flow matrix

| Product flow | Verification |
| --- | --- |
| iOS, Mac, Android tabs and last selected device | Direct tab round-trip verifies device and preserved copy; UI harness verifies all combinations. |
| iPhone, iPad, iPhone Duo (4 decks), Apple TV, Watch, CarPlay, Mac, Android phone, 7-inch/10-inch tablets, feature graphic, App Store creatives (3 decks) | Eighteen direct deck tests edit/create/undo on each device; browser harness exports every device at every advertised size and checks screenshot pixels. |
| iPhone Duo orientations and displays | Direct test switches outer portrait → landscape → inner landscape → inner portrait → outer, edits copy, checks each deck keeps its own copy and a hand-placed rotated transform, the saved device/orientation, and reload. UI harness iterates every layout on both Duo displays in both orientations. |
| Tablet orientation beside other devices | Direct test turns a tablet to landscape, opens iPhone and returns, reloads, exports all devices with iPhone open and checks the tablet PNG is 1920×1200, then checks an open Duo landscape deck leaves a portrait tablet portrait. |
| iPhone Duo and creative export sizes | Seven direct ZIP tests check exact 1398×2034, 2034×1398, 2007×2853, 2853×2007, 5244×2950, 3840×1646, 3840×2560 and 1920×1280 PNGs, file paths, PNG color type 2 and no alpha. |
| Legacy project upgrade | Direct v2 project with a hand-placed caption saves as v3 with the existing deck unchanged and every new deck present. |
| Creative guides | Direct test finds the safe-area guide and both placement previews on the editable canvas only, never in the export canvas. |
| Issue 41: cleared copy in exports | Direct test confirms the editable canvas shows the `LABEL` / `Headline goes here` hints, then exports a cleared screen and a zero-width-space screen and requires them to be pixel-identical. Against the unfixed CSS it failed with 14,379 differing bytes; it passes with the fix. |
| Portrait/landscape and every layout | UI harness iterates devices/layouts and both supported tablet orientations, checks editing/persistence. |
| Screen create, select, duplicate, delete, empty state, reorder | Direct CRUD and keyboard reorder assertions; UI harness pointer/keyboard ordering, selected copy, final-slide deletion/undo and usable empty states. |
| Undo/redo, cross-deck editing, shortcuts | Direct regression proves rapid copy edit + Add screen preserves copy after Undo on all 18 decks; harness checks typing, menu arrows, cross-deck history, returning to the edited screen on Undo and Redo after navigating away, and selecting a restored screen after deletion. |
| Inspector/canvas label, headline/tagline, copy ideas | Direct editable headline formula, locale edits and deck editing; harness checks dragging by the letters and undoing a move, click placement, double-click word selection, focused range replacement, touch editing, inline clearing/retyping, plain paste, fallback behavior and caption appearance. |
| Text/image elements, size, transforms, layering | UI harness adds/selects/deletes text and image elements; actual pointer drag/resize; rotation, fit, fade, stacking and undo; draft-size Escape cancels. |
| Element duplicate, copy, cut and paste | UI harness, with the real system clipboard: the **Duplicate** button and ⌘D copy the selected image (own id, same rotation, stepped aside, on top) without duplicating the screen; ⌘C then ⌘V on another screen pastes it there and leaves the original; ⌘X removes it as one undoable step; pasting on another device scales it; pasting inside a text field adds no element. On a connected canvas, the duplicate of an image that rests on the next screen lands one step beside it rather than back on its own screen. |
| Canvas panning | Space-drag and middle mouse pan over a headline without an edit. Window blur releases the hand. Space still types and activates focused controls. |
| Canvas controls: zoom, nudge, snapping, stepped rotation | UI harness nudges with arrow keys (and Shift), drops next to the centre line with and without Alt, checks alignment to other layers before and after a drop in isolated and connected canvases, undoes the move, Shift-rotates to a 15° step, checks that screen alignment on an adjacent screen undoes once per move, and Ctrl+wheel zooms around the pointer without saving or adding an undo step. Unit tests cover the geometry. |
| Layout/background/text contrast/theme/font menus | UI harness explores layouts, secondary screenshot preservation, custom backgrounds and draft hex, typography reset; iterates built-in themes/fonts and preserves content; browser harness verifies feature-graphic contrast. |
| Screenshot picker/upload, secondary screenshots, icons | Actual PNG/JPEG round trips, inspector picker, feature graphic icon PNG composition, reloading uploaded assets; invalid files retain previous selection; race/clear latest upload wins. Screens panel imports cover file order, mixed valid and corrupt images, drop, cancel, device switching and single-step Undo/Redo. |
| Capture overwritten on disk under the same name | Direct tests overwrite a served PNG while the editor is open: one exports without a reload or focus event and checks every PNG has the new pixels and none of the old, the other dispatches `focus` and checks the canvas. Unit tests cover skipped paths, unchanged files, unreadable files and reads that finish out of order. |
| Font import, errors and overlapping imports | Valid real WOFF2 upload/browser decode/reload/export; invalid/truncated containers rejected; latest response wins; font-load timeout unlocks controls. |
| Locale and RTL | Direct EN/DE/AR editing and computed Arabic direction; browser harness checks inline locale clearing/fallback and independent Hebrew/Latin direction. ZIP tests assert per-locale names/counts. |
| Translation review | UI harness opens both entry points, checks fallback languages and counts, edits a headline and an overlay, reuses source text, undoes one field and switches languages. At 320px it checks that **Next missing** reaches the last feature graphic tagline and wraps to the first. |
| Adding and removing languages | UI harness adds a language from **More → Languages…** (a typed `pt-br` is stored as `pt-BR` and opened), refuses `fr/ca` and a duplicate with a message, removes a language and checks that copy which existed only there moved to the remaining language while other copy was dropped, that the last language can't be removed, that the toolbar language menu disappears with one language, and that Undo restores all of it. Unit tests cover the same rules. |
| Autosave, reload, local cache, retry, concurrent revision conflict | Direct real disk edit/reload/cache; browser harness serialized slow saves, a browser whose `localStorage` refuses every write still saves to the file without a failure message or a leave warning, queued revision advance, invalid project load, failed-save retry, beforeunload warning; two real tabs conflict, then resolve with Load disk version (undoable) and Keep mine; an idle tab follows an external write without writing back, unsaved edits are never replaced, canvas text that still has focus shows the file's change and the next keystroke builds on it, and a conflict with nothing unsaved follows the file; opening an older file writes it once and opening it again writes nothing and leaves its revision alone; API harness checks the revision hint against the project ETag. |
| Find a screen | Chrome jumps to screen 32 by number, searches translated copy and fallback overlay text across edited decks, and verifies each device keeps its selection without creating an undo step. A 320px touch test dismisses with Escape and taps a filtered result. Connected thumbnail checks require one backdrop per visible thumbnail. |
| Long decks | Browser harness: a 12-screen deck draws every thumbnail; a 40-screen deck keeps all 40 rows but draws at most 24 thumbnails, draws a far row once it is selected and scrolled to, and still reorders it from the keyboard. |
| Connected/isolated crops and off-canvas transforms | Direct mode toggle/undo/redo; browser harness decodes exported PNG pixels across a boundary in both modes and compares out-of-bounds composition. |
| Export scopes | Browser harness exports the second Watch screen alone (six PNGs, all `02-…`, zip named `…-screen-02-…`), every device in use (the three decks in the project and none of the untouched starter decks, each PNG at its folder's size), and a single-size Android screen as one bare 1080×1920 PNG. On an isolated canvas, a screen exports alone although another screen's capture is missing, while that other screen is still refused. Unit tests cover the plan, counts, names and which images a scope needs. |
| Export ZIP/files/count/dimensions/RGB and screenshot composition | The browser harness opens a 24-PNG Watch ZIP and validates filenames, EN/DE, advertised dimensions, PNG color type 2 and nonuniform pixels. It also checks every device’s file dimensions and the rendered screenshots, overlays and icons. |
| Export lock, progress, failure and fallback | The editor locks until download or cancellation. Tests cancel a stalled image load and cancel PNG encoding at 320px wide, then release the old worker replies during a retry and verify only the new ZIP downloads. Other checks cover missing, corrupt or stalled assets, font errors, inline fallback when a worker fails and error handling for overlapping encodes. Two checks hide the page and hold back its animation frames during an export: the ZIP still downloads with every PNG, and hidden time doesn't count towards the 8-second drawing limit. Unit tests check the same waits, and cancelling, on a simulated page. |
| Narrow viewport, touch, keyboard access | Direct keyboard reordering and browser checks at 390px. UI harness 320–1440px screenshots/layout, touch actions without hover, keyboard canvas image focus and Fit active screen recentering; real touch events on a 390px touch screen prove a swipe on an unselected element leaves it alone, a tap on copy edits it, tap-then-drag moves the selection with finger-sized handles, and a two-finger pinch zooms the canvas, not the page. On a 390 × 844 phone the inspector is a bottom sheet: the page does not scroll, the controls scroll inside the sheet, a tap, the arrow keys and a drag move it between its three stops, put away it takes its controls out of the tab order, and a wider or shorter window goes back to the side panel or the scrolling page. On a touch screen a tap just outside a 20px reset button, or at the edge of a slider's 40px strip, still lands; with a mouse neither is enlarged. |
| API inputs, origin, limits, asset serving and migration | The API harness checks invalid projects without mutating disk, stale writes, corrupt images and fonts, exact JSON type and origin, the unused `/_next/image` resizer answering with no image, request byte limits including chunked upload, concurrent atomic uploads, runtime filename/traversal rejection and legacy migration. Root repository reads the live skill migration; standalone scaffold uses the bundled recipe fixture. |
| Scene Playground | Direct backdrop/flow/decoration/tilt/case edits render on every screen, persist, undo/redo as one step and reset to the classic scene; ZIP test decodes a tilted, glowing, spotlit export at exact size; a flowing spotlight deck is checked for equal brightness on every exported screen. |
| Style Lab looks, locks, saved looks, comparison | Direct four-look listing, Apply as one undo step keeping copy and layouts restorable, Colors/Layout locks across Shuffle, all-locked disables Shuffle, per-screen headline sizes survive a look, the Apply toast's Undo refuses to revert a later edit, saved looks survive reload/apply/remove, turning on Colors after saving a look offers the changed look as a new one that saves and unsaves without touching the first, comparison PNG download is a real tall PNG. |
| Magnifier | Direct add, keyboard focus, zoom, shape, remove; ZIP export with a magnifier; partial callouts accepted by the API and completed; malformed scene/savedLooks/callout rejected; out-of-range values clamped on load. |
| Reset and cancel reset | Harness reset-all (now **More → Reset screens…**) preserves app/theme/locales, editor confirmation allows cancellation; structural reset has separate undo boundary. |
| Editor appearance | UI harness: **Dark** adds the `dark` class and changes the panel colour, the choice is stored and already applied when the body first exists on reload, **Match system** follows an emulated dark system, **Light** turns it off. |
| Recovery screen | UI harness breaks the next draw, sees the recovery screen with the error text, restores drawing and reopens the editor from its button. |
| Names for assistive technology and pointer targets | UI harness finds each canvas text field by role and name (`Headline, screen 3`), both side panels by label, a 24px hit area on the 12px reorder handle, and identical positions for every inspector control with a mouse and with a finger while each slider's strip grows from 24px to at least 40px. |
| Phone tools | UI harness on a 390 × 844 touch screen: the Scene panel docks under a canvas that stays at least 200px tall, a backdrop choice applies with it open, a tap on the canvas doesn't close it and its Close button does; Style Lab shows all of a five-screen deck in each row, or scrolls to its end and marks the row as scrollable. |

## Bugs fixed and evidence

1. **Rapid structural actions erased preceding copy during undo.** Type a headline, immediately Add screen, then Undo. All ten direct deck regressions failed with original headline `First` instead of edited copy. The save/history hook previously coalesced every change within the typing window. Add, duplicate, delete, reorder and reset now start an independent history step and close the current coalescing group. Subsequent typing still coalesces. The retained initial red report contains the exact expected/observed values; the final suite verifies the repaired behavior on all ten devices.
2. **Default screen selection jumped after keyboard reordering.** Initial rendering derived the selected slide from index zero but left its ID unset. Moving that initially selected slide changed the inspector to the new first slide. Hydration now pins the actual screen ID; reordering preserves its selection. A direct keyboard regression exposed this case, which the existing harness missed because it explicitly clicked a screen first.
3. **Template framework dependency predates the September 30 security release.** Updated Next from 16.3.6 to 16.3.8 and regenerated the Bun lock. The [official release](https://github.com/vercel/next.js/releases/tag/v16.3.8) lists the repaired advisories. `bun audit --json` returned `{}` before and after; that result alone is not a security clearance. Build, types and dev/production editor tests validate compatibility; these UI tests do not prove absence of every security vulnerability.
4. **Cold dev page compilation crashed after API-only traffic.** An independent Luna follow-up exposed `ReferenceError: require is not defined` at `tailwind.config.ts:65` when the root API harness first fetched the page for its bundled font, after six API groups had passed. The same exact isolated invocation reproduced the failure and terminated Next. Replacing the animation plugin's CommonJS `require` with a static ESM import passed all nine root API groups on a fresh dev server. Both cold-start logs are retained in `.e2e/evidence/root-dev-{red,green}/`; typecheck, build and complete dev/production suites were rerun after the fix.

Harness integration also corrected trailing-slash URLs from `app.baseUrl`: `//api/upload` redirected the streaming request and Node fetch could not replay its body. All harness entry points now normalize the supplied URL. The test locator/artifact mistakes found during authoring were corrected without weakening product expectations.

## Honest limits

- Apple's iPhone Duo bezels are not in the repository (licence) and were not used: bezel measurement and the real-bezel render/export path were verified with a synthetic bezel PNG of known geometry, not Apple's files.
- Universal creative header/search crops are centred estimates, not Apple's published crop. The art safe areas come from Apple's templates.

- Chrome on a local desktop and emulated touch/viewport sizes are verified. Playwright's WebKit and Firefox builds get a three-check smoke test (typing, deck export, single-screen export), not the full suite, and Playwright's WebKit is not Safari itself. Real iOS/Android hardware and installed macOS system fonts on other operating systems are not covered.
- This is flow/regression coverage, not a complete accessibility audit, visual pixel-baseline suite, load test, or exhaustive security scan. Keyboard actions and responsive overflow are exercised; screen readers, every contrast combination and every tab sequence are not exhaustively judged.
- Export exposes a busy/progress state and error recovery. The product has no export-cancel control; no cancellation test is presented as covered. Reset dialog cancellation is a separate flow.
- Font coverage uses valid bundled WOFF2 and corrupt containers. It does not enumerate every licensed TTF/OTF/WOFF binary or font family.
- The suite never submits to App Store Connect or Google Play. It validates the editor's declared export contract; hosted store acceptance is not verified.
- Existing harnesses retain fixed short waits from the previous regression work. New direct Tester Army flows use readiness assertions/responses/download events. All selected tests must pass; there are no skip declarations disguising untested areas.

## Recorded execution

Validated locally on 2026-10-03 with Node 24.15.0, Bun 1.3.9 and Google Chrome 154.0.8037.97.

| Check | Result | Evidence |
| --- | --- | --- |
| Frozen install | Passed, no lock changes | `bun install --frozen-lockfile` |
| TypeScript and production build | Passed (Next 16.3.8) | `bun run typecheck`, `bun run build` |
| Final dev Tester Army suite after ESM fix | 26/26 passed, zero skips/retries, 263.30s | `.e2e/evidence/dev-esm/report.json` |
| Shipped groups within final dev suite | 35 browser/export +12 UI +9 API passed | `.e2e/evidence/dev-esm/logs/` |
| Default-selection regression repeat | 3/3 uncached repeats passed | `.e2e/evidence/selection-green/report.json` |
| Final production Tester Army suite after ESM fix | 26/26 passed, zero skips/retries, 191.81s | `.e2e/evidence/production-esm/report.json` |
| Shipped groups within final production suite | 35 browser/export +12 UI +9 API passed | `.e2e/evidence/production-esm/logs/` |
| Cold root dev API before ESM fix | Failed after 6 groups; Next crashed at config require | `.e2e/evidence/root-dev-red/{harness,server}.log` |
| Cold root dev API after ESM fix | 9/9 groups passed, including live migration | `.e2e/evidence/root-dev-green/{harness,server}.log` |

The initial native red run recorded the undo bug on all ten devices. A later direct keyboard regression exposed the separate default-selection bug; its failing screenshot/trace and report are preserved in `.e2e/evidence/selection-red/`. Final dev and production artifacts, including ZIP output and screenshots at 320, 390, 820, 1024 and 1440 pixels, were retained in `.e2e/evidence/{dev-esm,production-esm}/artifacts/`. Earlier passing implementation runs remain in `.e2e/evidence/{dev,production}/`.

Before the ESM fix, independent Luna verification passed both 26-test suites and a separate production root API run (9/9), inspected real Watch ZIPs and narrow-screen output, checked occupied-port refusal, workspace cleanup and canonical-file preservation. Its additional cold root dev invocation then exposed the config bug; the final implementation reruns above include the fix. The independent report is at `/Users/parthjadhav/research/e2e-rollout-2026-10-03/screenshots-luna.md`, with its untouched evidence under `/tmp/app-store-screenshots-rollout-verification-20261003/`.

The independent Luna follow-up passed the repaired cold root dev API sequence (9/9), a fresh dev suite (26/26 plus all 56 groups, zero failures/skips/flakes/retries/model use and all cleanups complete), typecheck and build. It verified the built animation plugin CSS, reviewed the retained final production 26/26 report, and validated a copied standalone scaffold with a webpack build plus all nine API groups using its bundled migration fixture. Production was not repeated during this follow-up; it was independently run before the config fix and fully rerun by the implementation afterward. No additional findings remained. The follow-up report is `/Users/parthjadhav/research/e2e-rollout-2026-10-03/screenshots-luna-followup.md`; cold-dev logs are under `/tmp/screenshots-luna-followup-20261003-root-dev/`. Both independent loops confirmed Chrome use, freed port 4312, workspace cleanup and unchanged canonical project/assets.

The canonical `app-store-screenshots.json` and source `public/` assets remained unchanged, and the original untracked `promo/` directory was preserved. No commits, pushes, PRs, store uploads or external feedback were created.

### iPhone Duo, App Store creatives and issue 41 (2026-10-07)

Validated locally with installed Google Chrome and Playwright WebKit.

| Check | Result |
| --- | --- |
| `bun run typecheck`, `bun run build` | Passed |
| Dev Tester Army suite | 54/55 passed; all 56 harness groups (35 browser/export, 12 UI, 9 API) passed |
| Production Tester Army suite | 54/55 passed; all 56 harness groups passed |
| The one failure in both | `keyboard screen reorder…`: the ArrowDown press doesn't move the item within the timeout when it runs after the rest of `editor.e2e.ts`. It also fails on unmodified `main` (`editor.e2e.ts` alone: 22/23) and passes when run by itself (2/2). It predates this change and is still open. |
| `tests/targets.e2e.ts` | 11/11 passed (12/12 after the Duo design pass below). The issue 41 test failed against the old `[contenteditable]:empty::before` rule (14,379 differing bytes) and passes with the fix. |
| Manual exports (Chrome, dev and production servers) | All four Duo sizes and 5244×2950: exact dimensions, color type 2, no alpha. Guides absent from PNGs. Mismatched capture letterboxed and named in the warning. |
| Repeated exports, en/de/ar | `creative-universal` (12 PNGs) and `duo-inner-landscape` (18 PNGs), three times in Chrome and twice in WebKit, all exact, opaque and with every locale folder; about 6 s and 5 s per export, with no slowdown across runs. |
| Synthetic bezel in `public/frames/` | `/api/frames` measured the cutout exactly (51, 63, 1398×2034, radius 150). Portrait and turned-landscape frames rendered and exported correctly. |

Apple's iPhone Duo bezel pack was downloaded but not opened. Opening it requires accepting Apple's licence, and that licence forbids redistribution. The real-bezel path was therefore verified only with a synthetic bezel. Apple's creative templates (universal, header, search) were downloaded from developer.apple.com and their "Art Safe Area" layers measured. No commits, pushes, uploads or external contact were made.

### iPhone Duo design pass (7 October 2026)

This pass added Duo-specific placements, the **Folded + open** pair and new starter decks (see `../iphone-duo.md`), plus one test: `duo folded + open pairs the other display and never reuses the front capture`.

| Check | Result |
| --- | --- |
| `typecheck`, `build` | Passed |
| Dev Tester Army suite | 56/56 passed, including the keyboard reorder test that failed in the earlier run; all 56 harness groups passed. The UI harness now selects **Folded + open** on Duo decks. |
| Manual exports | All four Duo decks, with every layout and with a designed example deck, exported from realistic synthetic captures at exact sizes. Folded + open drew each display in its own frame, and export reported no letterbox or placeholder warnings when both captures matched. |

### Apple bezels (7 October 2026)

The editor now draws iPhone, iPad, Apple Watch, Apple TV, Mac, App Store creatives and iPhone Duo under Apple's own bezels when they are in `public/frames/` (see the template README, Real bezels). The bezels are now bundled in `public/frames/`, so the test server copies them and every suite run covers the shipped frames. With them in place, Scene Playground steps first took longer than the 500 ms undo-grouping window. The cause: `DeviceDepth` changed its element tree when shadow, glow or tilt toggled, remounting every frame and re-decoding its bezel. The wrapper is now always the same shape, and the undo test passes with the bezels in place.

| Check | Result |
| --- | --- |
| Dev Tester Army suite | 56/56 passed; all 56 harness groups passed |
| Manual exports with all nine bezels | iPhone, iPad, Watch, TV, Mac, universal creative and all four Duo decks exported at every listed size, color type 2 and no alpha, with no warnings |

### Real iPhone Duo captures (7 October 2026)

Apple's Food Truck sample app was built with Xcode 27.1 RC and captured on the iPhone Duo simulator (iOS 27.1) with `../scripts/capture-iphone-duo.sh` in every pose: closed, closed and turned, open, Book, and open and turned. Every capture came out at the exact App Store size. The captures were then exported through the editor under Apple's bezels: all four Duo decks, opaque RGB, no warnings.

Two fixes came out of this:

- **Bezel cutouts are now measured per corner** (`radii` in `/api/frames`) and the capture is clipped to that shape. The Duo's outer display is square on its hinge side and rounded on the other, so a single radius let the capture poke past the bezel's body.
- **Turned poses are captured with the phone turned left.** That orientation matches Apple's landscape bezel, which has the camera top left.

### Duo capture checks and bezel measurement (9 October 2026)

Fixes from the review of PR #44.

- **Duo captures are matched within 0.5 %.** The two displays differ by 2.35 %, and the earlier 3 % tolerance let an outer capture pass as inner, so it was cropped without a warning. Other devices keep 3 %, which covers every Apple Watch size: they differ from the Ultra's screen by up to 2.6 %.
- **Inline (data URI) captures are decoded on load,** so their size is known after a reload.
- **Bezels are measured with a scanline flood fill over the alpha channel only.** All nine bundled bezels now measure in 250 ms instead of 2,065 ms (Node 24), with peak memory at 258 MB instead of 561 MB. The results are identical.

| Check | Result |
| --- | --- |
| New tests: an outer-display capture on the inner deck is flagged, served and inline | Both fail on the old code. The inline test still fails with only the tolerance fixed. Both pass with the fixes. |
| Dev Tester Army suite | 58/58 passed; all 56 harness groups passed |

### Tailwind 4, zod, the phone sheet and long decks (13 December 2026)

Dependency moves (Tailwind 4, sonner 2, lucide 1, dnd-kit sortable 10, zod for project validation), then: memoised toolbar menus, thumbnails and Style Lab previews; thumbnails drawn only near view in decks longer than 16 screens; the inspector as a bottom sheet on phones; finger-sized hit areas on touch screens; no write when opening a project that is already up to date; a tab icon, which ends the favicon 404 on first load.

| Check | Result |
| --- | --- |
| Tailwind 3 → 4, computed style and box of every element in 15 editor states | No box or layout difference. Remaining differences are equivalent (`outline-style`, `translate` for `transform`) or the new palette's blue and green. |
| Exports before and after, all 18 decks | Default deck: 20 of 20 PNGs byte-identical. Other decks differ from the old build by no more than the old build differs from itself between runs (a few pixels, one channel step). |
| Project validation, 57 characterisation cases written against the old validator | All pass on the zod schemas with the same messages. Client JavaScript grew by about 19 kB gzipped. |
| Desktop and tablet screenshots before and after the phone sheet | 0.000–0.001 % of pixels differ in 11 states. |
| Typing and a slider, 10 screens, dev build, 4× CPU throttle, against the build before this pass | Long task per keystroke about 110–130 ms → 70–75 ms; per slider step about 120–135 ms → 67–72 ms. |
| Opening the editor | An older file is written once; opening again sends no write and leaves the file's revision unchanged. No failed requests on load. |
| 40-screen deck | 11 of 40 thumbnails drawn at 1600 × 1000; all 40 rows present and reorderable. |
| Unit tests | 130/130 |
| Dev Tester Army suite | 60/60 passed; all 71 harness groups passed (39 browser/export, 22 UI, ten API) |
| Production Tester Army suite | 60/60 passed; all 71 harness groups passed |
| Review follow-up: focused canvas text after a change on disk (a 40th browser group) | Fails on the code before the fix (the canvas kept `Typed here` while the project held `From disk`); passes with it. All 72 harness groups passed afterwards. |

Tried and not adopted: snapdom in place of html-to-image (about three times faster over 30 slides, but 25 of them came out visibly different, with larger text and displaced background glows, and the library is 17 times the size); valibot (it reports a missing key against the parent object, which would have changed error messages); the full zod build (about 93 kB gzipped against 19 kB for `zod/mini`).

The phone sheet and touch hit areas were checked in Chrome's touch and viewport emulation only, not on a real phone.

### Languages, export scopes, element copy and paste, dark editor (14 December 2026)

Next 16.5.1, sharp 0.35.6, ESLint 10, TypeScript 6.0 and current Tester Army and Playwright releases; `/_next/image` switched off. In the editor: languages added and removed from the toolbar; export of one screen or of every device in use; duplicate, copy, cut and paste for text and image elements; a light, dark or system editor appearance; a recovery screen when drawing fails; the Scene panel as a sheet on phones; Style Lab rows that fit a phone; names for canvas text and side panels; 24px hit areas; no text under 12px. A full or blocked `localStorage` is no longer reported as a failed save. `inspector.tsx` and `slide-canvas.tsx` are split into smaller files, and the harness scripts are formatted one statement per line.

| Check | Result |
| --- | --- |
| `bun audit` | No vulnerabilities found (before: advisories against Next 16.3.8 and sharp 0.35.4) |
| Typecheck, lint, unit tests, production build | Passed; 168/168 unit tests |
| Production Tester Army suite | 60/60 passed; all 83 harness groups passed (42 browser/export, 30 UI, 11 API) |
| Dev Tester Army suite | 60/60 passed; all 83 harness groups passed |
| WebKit 27.2 and Firefox 162.0 (`bun run test:browsers`) | 6/6 passed |
| New checks against the old behaviour | The blocked-`localStorage` check fails with the old error path restored (a Retry save button appears). The image-optimiser check fails with the optimiser on (`/_next/image` answers 200 with an image). The slider-position check fails with the previous slider CSS (controls under each slider sit 24px lower on a touch screen). The other new checks cover features that did not exist. |
| Side panels with a mouse, before and after the hit-area and text-size changes | Every control in the same place and at the same size, except slider boxes: 24px tall instead of 16px, with the track drawn where it was. |
| Toolbar width | One row at 320, 390, 1366, 1440, 1536, 1600 and 1920px. It wraps at 1280px, as it did before. |
| Review follow-up: starter decks saved in an earlier session | Starter screens get new ids every session, so a saved and reopened project counted every starter deck as in use and "All devices" exported all 18. The new unit test fails on that code and passes with ids left out of the comparison. |
| Review follow-up: duplicating an overlay that rests on a neighbouring screen | The copy was clamped to its own screen instead of the connected strip. Duplicate and paste now use the bounds the canvas itself clamps to; covered by a unit test and a 31st UI group. |
| Review follow-up: Indonesian copy | Leaving every `id` key out of the starter comparison also hid Indonesian (`id`) copy. Only the identifier fields are left out now; the unit test fails on the earlier commit. |
| Review follow-up: one screen beside a broken one | A single-screen export on an isolated canvas was refused when any other screen had a missing image. It now checks only the screens that can reach it (all of them on a connected canvas). A 43rd browser group and three unit tests. |
| Review follow-up: appearance with blocked storage | The choice changed the page but not the menu's checked row or the toasts, and was lost when the system appearance changed. It is now held in memory when it can't be stored; the blocked-storage group checks the menu and a system change. 173/173 unit tests. |

Three things this run turned up:

- **Sliders moved the layout on touch screens.** The finger-sized strip added in the previous pass pushed everything below each slider down by 24px on a coarse pointer, because the spacing utility overrode the negative margin meant to cancel it. The slider is now a block that reserves the same space for every pointer.
- **"All devices" first exported every starter deck.** Each project carries a starter deck for every device, so the bundle was mostly demo screens. It now holds the open device and the decks that differ from their starter.
- **The long-deck check read the thumbnails a frame early.** The selected row draws immediately, and the rows scrolled out of view are released when the browser next reports intersections. Against the production build the check sometimes sampled in between; it now waits for both.

The newer Tester Army returns each download's `absolutePath` and fails a test on an unanswered leave-page prompt. The ZIP tests read that path, and the disk autosave test waits for the editor to show the save before reloading.

Not adopted: TypeScript 7 (`typescript-eslint` and `eslint-config-next` accept versions below 6.1).

Checked only in Chrome's emulation, not on hardware: the phone Scene sheet, Style Lab on a phone, touch hit areas. The dark appearance was checked by eye at 320, 390 and 1440px and by the harness for the class and panel colour; it has no pixel baseline. The WebKit and Firefox check is three flows per engine, and Playwright's WebKit is not Safari.
