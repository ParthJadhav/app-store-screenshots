// Run against a disposable copy: this exercises uploads and /api/project.
// PLAYWRIGHT_MODULE=/path/to/playwright node scripts/bug-bash.cjs http://localhost:3098
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = (process.argv[2] || 'http://localhost:3098').replace(/\/$/, '');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slide = (id, extra = {}) => ({
  id,
  layout: 'no-device',
  label: { en: 'LABEL' },
  headline: { en: id },
  screenshot: '',
  ...extra,
});
const fixture = (extra = {}) => ({
  schemaVersion: 2,
  appName: 'Bug bash',
  themeId: 'clean-light',
  connectedCanvas: true,
  locales: ['en'],
  locale: 'en',
  device: 'watchos',
  orientation: 'portrait',
  slidesByDevice: {
    watchos: [slide('first'), slide('second')],
    android: [slide('android')],
    iphone: [slide('iphone')],
  },
  ...extra,
});
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  async function open(state = fixture(), save) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    let latest = structuredClone(state);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/project', async (route) => {
      if (route.request().method() === 'POST') {
        const data = route.request().postDataJSON();
        if (save) await save(data);
        latest = data;
      }
      await route.fulfill({ json: { ok: true, state: latest } });
    });
    await page.goto(baseURL);
    await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
    return { page, latest: () => latest };
  }
  let passed = 0;
  const selected = require('./check-shard.cjs')(process.env.BUG_BASH_SHARD);
  async function check(name, run) {
    if (!selected()) return;
    if (process.env.BUG_BASH_FILTER && !name.includes(process.env.BUG_BASH_FILTER)) return;
    await run();
    passed++;
    console.log('PASS', name);
  }
  try {
    await check('menu arrows do not navigate slides', async () => {
      const { page } = await open();
      await page.getByRole('combobox', { name: 'Theme', exact: true }).click();
      await page.keyboard.press('ArrowDown');
      assert.match(await page.locator('main').innerText(), /Screen 1/);
      await page.keyboard.press('Escape');
      await page.close();
    });
    await check('duplicate selects copy; undo and redo preserve edits', async () => {
      const { page } = await open();
      await page.getByRole('button', { name: 'Duplicate screen 1', exact: true }).click();
      assert.match(await page.locator('main').innerText(), /Screen 2/);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      assert.equal(await page.getByRole('button', { name: /^Delete screen/ }).count(), 2);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      assert.equal(await page.getByRole('button', { name: /^Delete screen/ }).count(), 3);
      await page.close();
    });
    await check('rapid edits on different decks have separate undo steps', async () => {
      const { page } = await open();
      await page.locator('textarea').first().fill('watch changed');
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      await page.locator('textarea').first().fill('android changed');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      assert.equal(await page.locator('textarea').first().inputValue(), 'android');
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      assert.equal(await page.locator('textarea').first().inputValue(), 'first');
      await page.close();
    });
    await check('editing does not reset a manually panned canvas', async () => {
      const { page } = await open();
      const scroller = page.locator('main .overflow-auto');
      await scroller.evaluate((el) => el.scrollTo({ left: 300, behavior: 'instant' }));
      const before = await scroller.evaluate((el) => el.scrollLeft);
      assert.ok(before > 0);
      await page.locator('textarea').first().fill('edited while panned');
      await pause(400);
      assert.equal(await scroller.evaluate((el) => el.scrollLeft), before);
      await page.close();
    });
    await check('slow autosaves never overlap or overwrite newer state', async () => {
      let active = 0,
        maxActive = 0;
      const completed = [];
      const { page, latest } = await open(fixture(), async (data) => {
        maxActive = Math.max(maxActive, ++active);
        await pause(data.appName === 'older' ? 1800 : 50);
        completed.push(data.appName);
        active--;
      });
      await pause(800);
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('older');
      await pause(800);
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('newer');
      await pause(2600);
      assert.equal(maxActive, 1);
      assert.equal(latest().appName, 'newer');
      assert.equal(completed.at(-1), 'newer');
      await page.close();
    });
    await check('export locks immediately and through completion, PNG dimensions/locales are correct', async () => {
      const { page } = await open(fixture({ locales: ['en', 'de'] }));
      let downloadCount = 0;
      page.on('download', () => downloadCount++);
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      assert.equal(await page.locator('main').evaluate((el) => !!el.closest('[inert]')), true);
      assert.equal(await page.getByRole('textbox', { name: 'App name', exact: true }).isDisabled(), true);
      const download = await downloaded;
      const file = await download.path();
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(await fs.readFile(file));
      const pngs = Object.values(zip.files).filter((f) => f.name.endsWith('.png'));
      assert.equal(pngs.length, 24);
      for (const png of pngs) {
        const bytes = await png.async('nodebuffer');
        const [, w, h] = png.name.match(/\/(\d+)x(\d+)\//);
        assert.equal(bytes.readUInt32BE(16), Number(w));
        assert.equal(bytes.readUInt32BE(20), Number(h));
        assert.equal(bytes[25], 2, 'stores need opaque 24-bit RGB PNGs, not RGBA');
      }
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      assert.equal(await page.locator('[inert]').count(), 0);
      assert.equal(downloadCount, 1);
      await page.close();
    });
    await check('shared copy reuses PNGs while translations get their own pixels and folders', async () => {
      const { page } = await open(fixture({
        locales: ['en', 'de', 'fr'],
        slidesByDevice: { watchos: [slide('one', { headline: { en: 'Morning', de: 'Abend' } })] },
      }));
      await page.evaluate(() => {
        const post = Worker.prototype.postMessage;
        window.encodes = 0;
        Worker.prototype.postMessage = function (data, ...args) {
          if (data?.pixels) window.encodes++;
          return post.call(this, data, ...args);
        };
      });
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await require('jszip').loadAsync(await fs.readFile(await (await downloaded).path()), { checkCRC32: true });
      assert.equal(zip.file(/\.png$/).length, 18);
      assert.equal(await page.evaluate(() => window.encodes), 12);
      const read = (locale) => zip.file(`ios/watchos/422x514/${locale}/01-no-device.png`).async('nodebuffer');
      assert.deepEqual(await read('fr'), await read('en'));
      assert.notDeepEqual(await read('de'), await read('en'));
      await page.close();
    });
    await check('cancel export during encoding, then retry without a stale download', async () => {
      const { page } = await open(fixture({ locales: ['en', 'de'] }));
      const start = page.getByRole('button', { name: 'Export bundle', exact: true });
      const cancel = page.getByRole('button', { name: 'Cancel export', exact: true });
      let downloads = 0;
      page.on('download', () => downloads++);
      // Hold the PNG jobs until after cancellation. Let the real workers
      // deliver their replies during the next run, with the same page open.
      await page.evaluate(() => {
        const post = Worker.prototype.postMessage;
        const pending = [];
        Worker.prototype.postMessage = function (data, ...args) {
          if (!data?.pixels) return post.call(this, data, ...args);
          pending.push(() => post.call(this, data, ...args));
        };
        window.releasePngs = () => {
          Worker.prototype.postMessage = post;
          for (const send of pending) send();
          return pending.length;
        };
      });
      await start.click();
      const status = page.getByRole('status').filter({ hasText: 'Apple Watch · EN · Screen 2' });
      await status.waitFor();
      assert.match(await status.innerText(), /2 \/ 2/); // Same copy and captures in both languages.
      await page.setViewportSize({ width: 320, height: 720 });
      await cancel.click();
      await page.getByText('Export cancelled', { exact: true }).waitFor();
      assert.equal(await page.locator('[inert]').count(), 0);
      assert.equal(downloads, 0);
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('Retry');
      const downloaded = page.waitForEvent('download');
      await start.click();
      assert.ok(await page.evaluate(() => window.releasePngs()) >= 6);
      const file = await downloaded;
      assert.match(file.suggestedFilename(), /^retry-ios-watchos-/);
      const zip = await require('jszip').loadAsync(await fs.readFile(await file.path()));
      assert.equal(zip.file(/\.png$/).length, 24);
      await start.waitFor();
      assert.equal(downloads, 1);
      assert.equal(await page.getByText('Export failed', { exact: true }).count(), 0);
      await page.close();
    });
    await check('cancel export while preparing a stalled image', async () => {
      const { page } = await open(fixture({
        slidesByDevice: { watchos: [slide('one', { layout: 'hero', screenshot: '/missing-capture.png' })] },
      }));
      // Keep the retry pending for the lifetime of this page.
      await page.route('**/missing-capture.png', () => {});
      const retry = page.waitForRequest('**/missing-capture.png');
      const start = page.getByRole('button', { name: 'Export bundle', exact: true });
      await start.click();
      await retry;
      await page.getByText('Preparing export…', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Cancel export' }).click();
      await start.waitFor({ timeout: 2000 });
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.close();
    });
    await check('incomplete export blocks an empty device before rendering', async () => {
      const { page } = await open(fixture({
        slidesByDevice: { watchos: [slide('missing', { layout: 'hero' })] },
      }));
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.match(await page.locator('body').innerText(), /Add missing screenshots to 1 screen/);
      assert.equal(downloads, 0);
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.close();
    });
    await check('incomplete export guard allows a black Android screen with visible edge controls', async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="2400"><rect width="1080" height="2400" fill="black"/><rect y="120" width="1080" height="240" fill="lime"/></svg>';
      const screenshot = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
      const { page } = await open(fixture({
        device: 'android',
        connectedCanvas: false,
        slidesByDevice: { android: [slide('dark', { layout: 'hero', screenshot })] },
      }));
      const complete = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await require('jszip').loadAsync(await fs.readFile(await (await complete).path()));
      const file = Object.keys(zip.files).find((path) => path.endsWith('01-hero.png'));
      const pixels = await require('sharp')(await zip.file(file).async('nodebuffer')).removeAlpha().raw().toBuffer();
      let green = 0;
      for (let i = 0; i < pixels.length; i += 3) {
        if (pixels[i] < 10 && pixels[i + 1] > 245 && pixels[i + 2] < 10) green++;
      }
      assert.ok(green > 100, 'edge controls are visible in the exported PNG');
      await page.close();
    });
    await check('incomplete export guard allows an iPhone screen filling the entire crop', async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="2868"><rect width="100%" height="100%" fill="lime"/></svg>';
      const screenshot = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
      const { page } = await open(fixture({
        device: 'iphone',
        connectedCanvas: false,
        slidesByDevice: { iphone: [slide('closeup', {
          layout: 'hero', screenshot, label: { en: '' }, headline: { en: '' },
          transforms: { device: { x: -362, y: -648, width: 2044, height: 4164 } },
        })] },
      }));
      const outcome = Promise.race([
        page.waitForEvent('download'),
        page.getByText('Export failed', { exact: true }).waitFor().then(() => null),
      ]);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const download = await outcome;
      assert.ok(download, 'an entirely cropped-out bezel must not block the visible screen');
      const zip = await require('jszip').loadAsync(await fs.readFile(await download.path()));
      const png = await zip.file('ios/iphone/1320x2868/en/01-hero.png').async('nodebuffer');
      const pixels = await require('sharp')(png).resize(8, 8).removeAlpha().raw().toBuffer();
      for (let i = 0; i < pixels.length; i += 3) {
        assert.ok(pixels[i] < 10 && pixels[i + 1] > 245 && pixels[i + 2] < 10, 'the screen covers the crop');
      }
      await page.close();
    });
    await check('a tilted phone or a magnifier on the screen next door does not block the export', async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="2868"><rect width="100%" height="100%" fill="lime"/></svg>';
      const screenshot = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
      const layouts = {
        tilted: { transforms: { device: { x: 158, y: 900, width: 1004, height: 2052, rotation: 12 } } },
        magnified: { callout: { focusX: 0.5, focusY: 0.32, zoom: 2, shape: 'circle' } },
      };
      const { page } = await open(fixture({
        device: 'iphone',
        slidesByDevice: { iphone: Object.entries(layouts).flatMap(([id, extra]) => [
          slide(id, { layout: 'hero', screenshot, ...extra }),
          slide(`${id}-next`),
        ]) },
      }));
      const outcome = Promise.race([
        page.waitForEvent('download'),
        page.getByText('Export failed', { exact: true }).waitFor().then(() => null),
      ]);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const download = await outcome;
      assert.ok(download, 'an image whose empty corner reaches the next screen must not block it');
      const zip = await require('jszip').loadAsync(await fs.readFile(await download.path()));
      for (const name of ['01-hero', '03-hero']) {
        const png = await zip.file(`ios/iphone/1320x2868/en/${name}.png`).async('nodebuffer');
        const { data } = await require('sharp')(png).resize(66, 143).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        let green = 0;
        for (let i = 0; i < data.length; i += 3) if (data[i] < 10 && data[i + 1] > 245 && data[i + 2] < 10) green++;
        assert.ok(green > 1000, `${name}: the screenshot is drawn (${green} pixels)`);
      }
      await page.close();
    });
    const checkPaintedBezel = async (enlarged) => {
      const sharp = require('sharp');
      const png = async (svg) => 'data:image/png;base64,' + (await sharp(Buffer.from(svg)).png().toBuffer()).toString('base64');
      const bezel = await png('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="280"><mask id="cut"><rect width="240" height="280" fill="white"/><rect x="20" y="20" width="200" height="240" rx="60" fill="black"/></mask><rect width="240" height="280" fill="red" mask="url(#cut)"/></svg>');
      const screenshot = await png('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240"><rect width="200" height="240" fill="lime"/></svg>');
      const { page } = await open(fixture({
        connectedCanvas: false,
        slidesByDevice: { watchos: [slide('watch', {
          layout: 'device-bottom', screenshot,
          // The device covers the slide, but the left bezel is still in view.
          transforms: enlarged ? { device: { x: -4, y: -93, width: 600, height: 700 } } : undefined,
        })] },
      }));
      const watch = { src: bezel, width: 240, height: 280, screen: { x: 20, y: 20, w: 200, h: 240 }, radius: 60 };
      await page.route('**/api/frames', (route) => route.fulfill({ json: { ok: true, frames: { watch } } }));
      await page.reload();
      const start = page.getByRole('button', { name: 'Export bundle', exact: true });
      await start.waitFor();
      // Simulate failing to paint only the screenshot nested in the serialized
      // slide. The original source decodes and the rounded bezel still paints.
      await page.evaluate(({ screenshot, bezel }) => {
        const proto = HTMLImageElement.prototype;
        const src = Object.getOwnPropertyDescriptor(proto, 'src');
        const prefix = 'data:image/svg+xml;charset=utf-8,';
        window.missingScreen = false;
        window.restoreImage = () => Object.defineProperty(proto, 'src', src);
        Object.defineProperty(proto, 'src', {
          ...src,
          set(value) {
            if (value.startsWith(prefix)) {
              const svg = decodeURIComponent(value.slice(prefix.length));
              if (svg.includes(screenshot) && svg.includes(bezel)) {
                window.missingScreen = true;
                value = prefix + encodeURIComponent(svg.replace(screenshot, 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'));
              }
            }
            src.set.call(this, value);
          },
        });
      }, { screenshot, bezel });
      let downloads = 0;
      page.on('download', () => downloads++);
      const outcome = Promise.race([
        page.waitForEvent('download').then(() => 'download'),
        page.getByText('Export failed', { exact: true }).waitFor().then(() => 'rejected'),
      ]);
      await start.click();
      const result = await outcome;
      assert.equal(await page.evaluate(() => window.missingScreen), true);
      assert.equal(result, 'rejected');
      assert.match(await page.locator('body').innerText(), /did not finish rendering/);
      assert.equal(downloads, 0);
      await page.evaluate(() => window.restoreImage());
      const retry = page.waitForEvent('download');
      await start.click();
      const zip = await require('jszip').loadAsync(await fs.readFile(await (await retry).path()));
      const pngBytes = await zip.file('ios/watchos/422x514/en/01-device-bottom.png').async('nodebuffer');
      const pixels = await sharp(pngBytes).removeAlpha().raw().toBuffer();
      let bezelPixels = 0;
      let screenPixels = 0;
      for (let i = 0; i < pixels.length; i += 3) {
        if (pixels[i] > 245 && pixels[i + 1] < 10 && pixels[i + 2] < 10) bezelPixels++;
        if (pixels[i] < 10 && pixels[i + 1] > 245 && pixels[i + 2] < 10) screenPixels++;
      }
      assert.ok(bezelPixels > 100 && screenPixels > 100, 'retry renders both the red bezel and green screen');
      await page.close();
    };
    await check('incomplete export rejects a painted bezel with an unpainted screen', () => checkPaintedBezel(false));
    await check('incomplete export rejects a cropped visible bezel with an unpainted screen', () => checkPaintedBezel(true));
    await check('incomplete export never downloads a partial bundle or reports success', async () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240"><rect width="200" height="240" fill="#f0f"/></svg>';
      const screenshot = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
      const { page } = await open(fixture({
        connectedCanvas: false,
        slidesByDevice: { watchos: [slide('fine'), slide('blank', { layout: 'hero', screenshot })] },
      }));
      let downloads = 0;
      page.on('download', () => downloads++);
      // Simulate a browser painting the same pixels with and without embedded
      // images. Opaque samples keep the images in the verification set.
      await page.evaluate(() => {
        const proto = CanvasRenderingContext2D.prototype;
        const original = proto.getImageData;
        window.restoreReadback = () => { proto.getImageData = original; };
        proto.getImageData = function (...args) {
          const image = original.apply(this, args);
          if (this.canvas.width === 12 && this.canvas.height === 12) image.data.fill(255);
          return image;
        };
      });
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.match(await page.locator('body').innerText(), /screen 2: .*did not finish rendering/);
      assert.equal(downloads, 0);
      assert.equal(await page.getByText(/^Exported /).count(), 0);
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.evaluate(() => window.restoreReadback());
      const complete = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await require('jszip').loadAsync(await fs.readFile(await (await complete).path()));
      const files = Object.keys(zip.files).filter((path) => path.endsWith('.png'));
      assert.ok(files.some((path) => path.endsWith('01-no-device.png')));
      assert.ok(files.some((path) => path.endsWith('02-hero.png')));
      assert.equal(downloads, 1);
      await page.close();
    });
    // Three Watch screens, the second with a green capture, in two languages.
    const backgroundDeck = () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="240"><rect width="200" height="240" fill="lime"/></svg>';
      const screenshot = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
      return fixture({
        connectedCanvas: false,
        locales: ['en', 'de'],
        slidesByDevice: { watchos: [slide('first'), slide('capture', { layout: 'hero', screenshot }), slide('last')] },
      });
    };
    // Playwright's pages always count as visible, so act like a background tab:
    // hidden, and with no animation frames until showTab() brings it back.
    const hideTab = (page) => page.evaluate(() => {
      const frame = window.requestAnimationFrame;
      const held = [];
      let hidden = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      window.requestAnimationFrame = (callback) => {
        if (!hidden) return frame.call(window, callback);
        held.push(callback);
        return 0;
      };
      window.showTab = () => {
        hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
        for (const callback of held.splice(0)) frame.call(window, callback);
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const checkBackgroundZip = async (page, download) => {
      const zip = await require('jszip').loadAsync(await fs.readFile(await download.path()));
      // Three screens, two languages, six Watch sizes.
      assert.equal(zip.file(/\.png$/).length, 36);
      for (const locale of ['en', 'de']) {
        const png = await zip.file(`ios/watchos/422x514/${locale}/02-hero.png`).async('nodebuffer');
        const pixels = await require('sharp')(png).removeAlpha().raw().toBuffer();
        let green = 0;
        for (let i = 0; i < pixels.length; i += 3) if (pixels[i] < 10 && pixels[i + 1] > 245 && pixels[i + 2] < 10) green++;
        assert.ok(green > 1000, `${locale}: the screenshot is drawn (${green} pixels)`);
      }
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      assert.equal(await page.locator('[inert]').count(), 0);
    };
    await check('background tab: an export finishes while the page stays hidden', async () => {
      const { page } = await open(backgroundDeck());
      let downloads = 0;
      page.on('download', () => downloads++);
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await hideTab(page);
      assert.equal(downloads, 0, 'the tab is hidden while the export is still running');
      await checkBackgroundZip(page, await downloaded);
      assert.equal(await page.evaluate(() => document.hidden), true);
      await page.close();
    });
    await check('background tab: hidden time does not use up the drawing limit', async () => {
      const { page } = await open(backgroundDeck());
      // Keep the capture looking unpainted, so its screen is still being drawn
      // when the tab is hidden and when it comes back.
      await page.evaluate(() => {
        const proto = CanvasRenderingContext2D.prototype;
        const original = proto.getImageData;
        window.reads = 0;
        window.restoreReadback = () => { proto.getImageData = original; };
        proto.getImageData = function (...args) {
          const image = original.apply(this, args);
          if (this.canvas.width === 12 && this.canvas.height === 12) {
            window.reads++;
            image.data.fill(255);
          }
          return image;
        };
      });
      const outcome = Promise.race([
        page.waitForEvent('download'),
        page.getByText('Export failed', { exact: true }).waitFor().then(() => null),
      ]);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      // Well past the baseline reads, so the drawing limit is already counting.
      await page.waitForFunction(() => window.reads > 40, null, { polling: 50 });
      await hideTab(page);
      await page.evaluate(() => {
        const now = performance.now.bind(performance);
        performance.now = () => now() + 9000;
      });
      await pause(300);
      await page.evaluate(() => window.showTab());
      await pause(300);
      await page.evaluate(() => window.restoreReadback());
      const download = await outcome;
      assert.ok(download, 'time spent in the background must not fail the screen');
      await checkBackgroundZip(page, download);
      await page.close();
    });
    await check('missing referenced image blocks export and recovers controls', async () => {
      const { page } = await open(
        fixture({
          slidesByDevice: { watchos: [slide('broken', { layout: 'hero', screenshot: '/missing-bugbash.png' })] },
        }),
      );
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.match(await page.locator('body').innerText(), /Images could not be loaded/);
      assert.equal(downloads, 0);
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.close();
    });
    await check('latest upload wins; clear cancels pending replacement', async () => {
      const { page, latest } = await open(
        fixture({ slidesByDevice: { watchos: [slide('upload', { layout: 'hero' })] } }),
      );
      const png = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 10;
        c.height = 10;
        const x = c.getContext('2d');
        x.fillStyle = 'red';
        x.fillRect(0, 0, 10, 10);
        return c.toDataURL().split(',')[1];
      });
      let count = 0;
      await page.route('**/api/upload', async (route) => {
        const n = ++count;
        await pause(n === 1 ? 1200 : 100);
        await route.fulfill({ json: { ok: true, path: `/upload-${n}.png` } });
      });
      const input = page.locator('input[type=file]').last();
      await input.setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await pause(150);
      await input.setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await pause(1800);
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '/upload-2.png');
      await input.setInputFiles({ name: 'third.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.getByRole('button', { name: 'Clear screenshot', exact: true }).click();
      await pause(850);
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '');
      await page.close();
    });
    await check('feature graphic background, contrast, and selection match inspector', async () => {
      const { page } = await open(
        fixture({
          device: 'feature-graphic',
          slidesByDevice: {
            'feature-graphic': [
              slide('banner one', { layout: 'feature-graphic' }),
              slide('banner two', { layout: 'feature-graphic' }),
            ],
          },
        }),
      );
      const inspector = page.locator('aside').last();
      await inspector.getByRole('combobox').nth(1).click();
      await page.getByRole('option', { name: 'Custom color', exact: true }).click();
      await page.getByRole('textbox', { name: 'Custom background hex color', exact: true }).fill('#FFFFFF');
      const caption = page.locator('main [contenteditable=plaintext-only]').first();
      // Inverted banners use light text; on a custom white background it must switch to readable text.
      const contrast = await caption.evaluate((el) => {
        const lum = (c) => {
          const [r, g, b] = c
            .match(/\d+/g)
            .slice(0, 3)
            .map((v) => {
              v /= 255;
              return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [a, b] = [lum(getComputedStyle(el).color), lum('rgb(255,255,255)')].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      });
      assert.ok(contrast >= 4.5, `caption contrast ${contrast.toFixed(2)} on white`);
      assert.equal(
        await caption.evaluate((el) => getComputedStyle(el.parentElement.parentElement.parentElement).backgroundColor),
        'rgb(255, 255, 255)',
      );
      await page.locator('main [contenteditable=plaintext-only]').nth(1).focus();
      assert.match(await page.locator('main').innerText(), /Screen 2/);
      assert.equal(await page.locator('textarea').first().inputValue(), 'banner two');
      await page.close();
    });
    await check('connected overlays split across PNG crops; isolated mode clips them', async () => {
      const JSZip = require('jszip');
      for (const connectedCanvas of [true, false]) {
        const { page } = await open(fixture({ connectedCanvas }));
        const src = await page.evaluate(() => {
          const c = document.createElement('canvas');
          c.width = 10;
          c.height = 10;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ff0000';
          ctx.fillRect(0, 0, 10, 10);
          return c.toDataURL();
        });
        await page.close();
        const probe = await open(
          fixture({
            connectedCanvas,
            slidesByDevice: {
              watchos: [
                slide('left', {
                  label: {},
                  headline: {},
                  imageElements: [
                    { id: 'cross', src, transform: { x: 350, y: 220, width: 144, height: 80, zIndex: 10 } },
                  ],
                }),
                slide('right', { label: {}, headline: {} }),
              ],
            },
          }),
        );
        const download = probe.page.waitForEvent('download');
        await probe.page.getByRole('button', { name: 'Export bundle', exact: true }).click();
        const file = await (await download).path();
        const zip = await JSZip.loadAsync(await fs.readFile(file));
        const image = await zip.file('ios/watchos/422x514/en/02-no-device.png').async('base64');
        const pixel = await probe.page.evaluate(async (data) => {
          const img = new Image();
          img.src = 'data:image/png;base64,' + data;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = 422;
          c.height = 514;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          return Array.from(ctx.getImageData(25, 250, 1, 1).data);
        }, image);
        assert.equal(pixel[0] === 255 && pixel[1] === 0 && pixel[2] === 0, connectedCanvas);
        await probe.page.close();
      }
    });
    const JSZip = require('jszip');
    const devices = [
      'iphone',
      'ipad',
      'duo-outer',
      'duo-outer-landscape',
      'duo-inner',
      'duo-inner-landscape',
      'tvos',
      'visionos',
      'watchos',
      'carplay',
      'mac',
      'android',
      'android-7',
      'android-10',
      'fold-outer',
      'fold-inner',
      'fold-square',
      'feature-graphic',
      'creative-universal',
      'creative-header',
      'creative-search',
    ];
    for (const device of devices) {
      await check(`every device exports real images at its advertised sizes: ${device}`, async () => {
        const bootstrap = await open();
        const src = await bootstrap.page.evaluate(() => {
          const c = document.createElement('canvas');
          c.width = 200;
          c.height = 400;
          const x = c.getContext('2d');
          x.fillStyle = '#ff00ff';
          x.fillRect(0, 0, 200, 400);
          return c.toDataURL();
        });
        await bootstrap.page.close();
        const { page } = await open(
          fixture({
            device,
            appIcon: src,
            slidesByDevice: {
              [device]: [
                slide('device', { layout: device === 'feature-graphic' ? 'feature-graphic' : 'hero', screenshot: src }),
              ],
            },
          }),
        );
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
        const file = await (await downloaded).path();
        const zip = await JSZip.loadAsync(await fs.readFile(file));
        const pngs = Object.values(zip.files).filter((f) => f.name.endsWith('.png'));
        const expected = {
          iphone: 4,
          ipad: 2,
          'duo-outer': 1,
          'duo-outer-landscape': 1,
          'duo-inner': 1,
          'duo-inner-landscape': 1,
          tvos: 2,
          visionos: 1,
          watchos: 6,
          carplay: 4,
          mac: 4,
          android: 1,
          'android-7': 1,
          'android-10': 1,
          'fold-outer': 1,
          'fold-inner': 1,
          'fold-square': 1,
          'feature-graphic': 1,
          'creative-universal': 1,
          'creative-header': 1,
          'creative-search': 2,
        };
        assert.equal(pngs.length, expected[device], device);
        assert.ok(
          Object.values(zip.files).every((file) => file.dir || file.name.endsWith('.png')),
          device,
        );
        for (const png of pngs) {
          const bytes = await png.async('nodebuffer');
          const [, w, h] = png.name.match(/\/(\d+)x(\d+)\//);
          assert.equal(bytes.readUInt32BE(16), Number(w));
          assert.equal(bytes.readUInt32BE(20), Number(h));
        }
        const pixels = await page.evaluate(
          async (data) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + data;
            await image.decode();
            const c = document.createElement('canvas');
            c.width = 50;
            c.height = 50;
            const x = c.getContext('2d');
            x.drawImage(image, 0, 0, 50, 50);
            const p = x.getImageData(0, 0, 50, 50).data;
            let n = 0;
            for (let i = 0; i < p.length; i += 4) if (p[i] > 230 && p[i + 1] < 30 && p[i + 2] > 230) n++;
            return n;
          },
          await pngs[0].async('base64'),
        );
        assert.ok(pixels > 5, `${device}: screenshot missing from rendered PNG`);
        await page.close();
      });
    }
    await check('malformed generated project does not crash or autosave over disk', async () => {
      let writes = 0;
      const { page } = await open(fixture({ locales: 'en' }), async () => {
        writes++;
      });
      await page.getByText('save failed', { exact: false }).waitFor();
      await pause(800);
      assert.equal(writes, 0);
      await page.close();
    });
    await check('project API rejects invalid data without overwriting valid state', async () => {
      const context = await browser.newContext();
      const request = context.request;
      const original = await request.get(baseURL + '/api/project');
      const payload = await original.json();
      assert.equal(original.status(), 200);
      for (const body of [null, [], {}, fixture({ device: 'bad' }), fixture({ slidesByDevice: { watchos: [null] } })]) {
        const response = await request.post(baseURL + '/api/project', {
          data: JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
        });
        assert.equal(response.status(), 400);
      }
      const after = await request.get(baseURL + '/api/project');
      assert.deepEqual((await after.json()).state, payload.state);
      const saved = await request.post(baseURL + '/api/project', { data: payload.state });
      assert.equal(saved.status(), 200);
      const roundTrip = await request.get(baseURL + '/api/project');
      assert.deepEqual((await roundTrip.json()).state, payload.state);
      await context.close();
    });
    await check('out-of-bounds elements export where the editor shows them', async () => {
      const { page } = await open(
        fixture({
          connectedCanvas: false,
          slidesByDevice: {
            watchos: [
              slide('a', {
                textElements: [
                  { id: 't1', text: { en: 'WIDE' }, transform: { x: 300, y: 10, width: 300, height: 80, zIndex: 6 } },
                ],
              }),
            ],
          },
        }),
      );
      const editorX = await page
        .locator('main .rnd-editable')
        .last()
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
      const exportX = await page
        .locator('[aria-hidden] [contenteditable=false]')
        .filter({ hasText: 'WIDE' })
        .last()
        .evaluate((el) => parseFloat(el.closest('div[style*="z-index"]').style.left));
      assert.equal(exportX, editorX);
      await page.close();
    });
    await check('clearing inline copy saves nothing and shows the fallback after blur', async () => {
      const { page, latest } = await open(
        fixture({
          locales: ['en', 'de'],
          locale: 'de',
          slidesByDevice: { watchos: [slide('a', { headline: { en: 'English', de: 'Deutsch' } })] },
        }),
      );
      const headline = page.locator('main [contenteditable=plaintext-only]').nth(1);
      await headline.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
      await page.locator('textarea').first().click();
      await pause(900);
      assert.equal(latest().slidesByDevice.watchos[0].headline.de, undefined);
      assert.equal(await headline.textContent(), 'English');
      await page.close();
    });
    await check('overlay text can be cleared and retyped in a non-default locale', async () => {
      const { page, latest } = await open(
        fixture({
          locales: ['en', 'de'],
          locale: 'de',
          slidesByDevice: {
            watchos: [
              slide('a', {
                textElements: [
                  { id: 't1', text: { en: 'Hello' }, transform: { x: 10, y: 10, width: 300, height: 80, zIndex: 6 } },
                ],
              }),
            ],
          },
        }),
      );
      await page.locator('main [contenteditable=plaintext-only]').nth(2).focus();
      const text = page.getByRole('textbox', { name: 'Overlay text', exact: true });
      assert.equal(await text.inputValue(), '');
      assert.equal(await text.getAttribute('placeholder'), 'Hello');
      await text.fill('Hallo');
      await pause(900);
      assert.deepEqual(latest().slidesByDevice.watchos[0].textElements[0].text, { en: 'Hello', de: 'Hallo' });
      await page.close();
    });
    await check('RTL copy gets its own base direction', async () => {
      const { page } = await open(
        fixture({
          locales: ['en', 'he'],
          locale: 'he',
          slidesByDevice: { watchos: [slide('a', { headline: { en: 'Hi', he: 'שלום עולם!' } })] },
        }),
      );
      const headline = page.locator('main [contenteditable=plaintext-only]').nth(1);
      assert.equal(await headline.evaluate((el) => getComputedStyle(el).direction), 'rtl');
      assert.equal(
        await page
          .locator('main [contenteditable=plaintext-only]')
          .first()
          .evaluate((el) => getComputedStyle(el).direction),
        'ltr',
      );
      // Copy that Inter cannot draw must fall through to a system font. A
      // `local()` face like next/font's "Inter Fallback" is left out of the
      // PNGs, which then break lines elsewhere than the canvas does.
      const families = await page.evaluate(() => [...document.fonts].map((face) => face.family));
      assert.ok(families.some((family) => /Inter/.test(family)), 'the editor font is loaded');
      assert.deepEqual(families.filter((family) => /Fallback/.test(family)), []);
      await page.close();
    });
    await check('generated feature-graphic decks normalise without an undo step', async () => {
      const { page, latest } = await open(
        fixture({
          device: 'feature-graphic',
          slidesByDevice: { 'feature-graphic': [slide('one', { layout: 'hero' }), slide('two', { layout: 'hero' })] },
        }),
      );
      await pause(1000);
      assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).isEnabled(), false);
      assert.deepEqual(
        latest().slidesByDevice['feature-graphic'].map((s) => s.layout),
        ['feature-graphic', 'feature-graphic'],
      );
      await page.close();
    });
    await check('feature graphic app icon can be picked and exports', async () => {
      const JSZip = require('jszip');
      const { page, latest } = await open(
        fixture({
          device: 'feature-graphic',
          slidesByDevice: { 'feature-graphic': [slide('banner', { layout: 'feature-graphic' })] },
        }),
      );
      const png = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 64;
        const x = c.getContext('2d');
        x.fillStyle = '#00ff00';
        x.fillRect(0, 0, 64, 64);
        return c.toDataURL().split(',')[1];
      });
      await page.route('**/api/upload', (route) => route.fulfill({ json: { ok: true, path: '/bugbash-icon.png' } }));
      await page
        .locator('aside')
        .last()
        .locator('input[type=file]')
        .setInputFiles({ name: 'icon.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await pause(900);
      assert.equal(latest().appIcon, '/bugbash-icon.png');
      const downloaded = page.waitForEvent('download');
      await page.route('**/bugbash-icon.png', (route) =>
        route.fulfill({ body: Buffer.from(png, 'base64'), contentType: 'image/png' }),
      );
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await JSZip.loadAsync(await fs.readFile(await (await downloaded).path()));
      const image = await Object.values(zip.files)
        .find((f) => f.name.endsWith('.png'))
        .async('base64');
      const green = await page.evaluate(async (data) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + data;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        const p = x.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < p.length; i += 4) if (p[i] < 30 && p[i + 1] > 225 && p[i + 2] < 30) n++;
        return n;
      }, image);
      assert.ok(green > 1000, 'icon missing from feature graphic export');
      await page.close();
    });
    await check('reset all devices keeps project settings and locales', async () => {
      const { page, latest } = await open(
        fixture({
          appName: 'Keep me',
          themeId: 'dark-bold',
          locales: ['en', 'de'],
          locale: 'de',
          connectedCanvas: false,
        }),
      );
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Reset screens…', exact: true }).click();
      await page.getByRole('button', { name: 'Reset all devices', exact: true }).click();
      await pause(900);
      const state = latest();
      assert.equal(state.appName, 'Keep me');
      assert.equal(state.themeId, 'dark-bold');
      assert.deepEqual(state.locales, ['en', 'de']);
      assert.equal(state.locale, 'de');
      assert.equal(state.connectedCanvas, false);
      assert.equal(state.device, 'watchos');
      assert.notEqual(state.slidesByDevice.watchos[0].id, 'first');
      await page.close();
    });
    await check('pasted rich text stays plain on the canvas', async () => {
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
      const page = await context.newPage();
      let latest = fixture();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', async (route) => {
        if (route.request().method() === 'POST') latest = route.request().postDataJSON();
        await route.fulfill({ json: { ok: true, state: latest } });
      });
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      await page.evaluate(async () =>
        navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob(['<span style="color:red;font-size:80px">Pasted</span>'], { type: 'text/html' }),
            'text/plain': new Blob(['Pasted'], { type: 'text/plain' }),
          }),
        ]),
      );
      const headline = page.locator('main [contenteditable=plaintext-only]').nth(1);
      await headline.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+V');
      await pause(900);
      assert.equal(await headline.evaluate((el) => el.children.length), 0);
      assert.equal(await headline.textContent(), 'Pasted');
      assert.equal(latest.slidesByDevice.watchos[0].headline.en, 'Pasted');
      await context.close();
    });
    await check('export finishes inline when PNG workers fail to load', async () => {
      const JSZip = require('jszip');
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      // A worker whose script never loads: it reports an error and never replies.
      await context.addInitScript(() => {
        window.Worker = class extends EventTarget {
          constructor() {
            super();
            setTimeout(() => this.onerror?.(new ErrorEvent('error', { message: 'blocked' })), 200);
          }
          postMessage(message, transfer) {
            // Transfer ownership just like a real worker, then fail to load.
            structuredClone(message, { transfer });
            if (message.pixels.byteLength === 0) window.transferred = true;
          }
          terminate() {}
        };
      });
      const page = await context.newPage();
      let latest = fixture();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', async (route) => {
        if (route.request().method() === 'POST') latest = route.request().postDataJSON();
        await route.fulfill({ json: { ok: true, state: latest } });
      });
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      const downloaded = page.waitForEvent('download', { timeout: 60000 });
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await JSZip.loadAsync(await fs.readFile(await (await downloaded).path()));
      const pngs = Object.values(zip.files).filter((f) => f.name.endsWith('.png'));
      assert.ok(await page.evaluate(() => window.transferred), 'the fallback must work after detachment');
      assert.equal(pngs.length, 12);
      const stats = await require('sharp')(await pngs[0].async('nodebuffer')).stats();
      assert.ok(stats.channels.some((channel) => channel.min < channel.max), 'fallback PNG is not blank');
      for (const png of pngs) assert.equal((await png.async('nodebuffer'))[25], 2);
      await context.close();
    });
    await check('rejected image uploads keep the previous screenshot instead of bypassing validation', async () => {
      const { page, latest } = await open(
        fixture({ slidesByDevice: { watchos: [slide('upload', { layout: 'hero', screenshot: '/previous.png' })] } }),
      );
      const png = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = c.height = 10;
        return c.toDataURL().split(',')[1];
      });
      await page.route('**/api/upload', (route) =>
        route.fulfill({ status: 400, json: { ok: false, error: 'Rejected image' } }),
      );
      await page
        .locator('input[type=file]')
        .last()
        .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.getByText('Rejected image', { exact: true }).waitFor();
      await pause(800);
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '/previous.png');
      await page.close();
    });
    await check('corrupt images and fonts are rejected before upload', async () => {
      const { page, latest } = await open(
        fixture({ slidesByDevice: { watchos: [slide('upload', { layout: 'hero' })] } }),
      );
      let uploads = 0;
      await page.route('**/api/upload*', (route) => {
        uploads++;
        return route.fulfill({ status: 400, json: { ok: false } });
      });
      await page
        .locator('input[type=file]')
        .last()
        .setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') });
      await page.getByText('Image is corrupt or exceeds 64 megapixels', { exact: true }).waitFor();
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'broken.woff2', mimeType: 'font/woff2', buffer: Buffer.from('wOF2') });
      await page.getByText('Font import failed', { exact: true }).waitFor();
      assert.equal(uploads, 0);
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '');
      assert.equal(await page.getByRole('button', { name: 'Export bundle', exact: true }).isEnabled(), true);
      await page.close();
    });
    await check('HTTP 200 with corrupt image bytes blocks export', async () => {
      const { page } = await open(
        fixture({ slidesByDevice: { watchos: [slide('corrupt', { layout: 'hero', screenshot: '/corrupt.png' })] } }),
      );
      await page.route('**/corrupt.png', (route) => route.fulfill({ contentType: 'image/png', body: 'not an image' }));
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.equal(downloads, 0);
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.close();
    });
    await check('failed saves can be retried without another edit; dirty edits warn before leaving', async () => {
      const { page } = await open();
      await pause(800);
      let failing = true,
        writes = 0,
        latest;
      await page.route('**/api/project', async (route) => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: { ok: true, state: null } });
        writes++;
        latest = route.request().postDataJSON();
        await route.fulfill({
          status: failing ? 500 : 200,
          json: { ok: !failing, error: failing ? 'Disk temporarily unavailable' : undefined },
        });
      });
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('Unsaved work');
      const dirty = () =>
        page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        });
      assert.equal(await dirty(), true);
      await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
      assert.equal(await dirty(), true);
      failing = false;
      await page.getByRole('button', { name: 'Retry save', exact: true }).click();
      await pause(900);
      assert.equal(writes, 2);
      assert.equal(latest.appName, 'Unsaved work');
      assert.equal(await dirty(), false);
      await page.close();
    });
    await check('older in-flight save advances the revision for newer queued edits', async () => {
      const { page } = await open();
      await pause(800);
      const headers = [];
      let count = 0;
      await page.route('**/api/project', async (route) => {
        if (route.request().method() !== 'POST') return route.fulfill({ json: { ok: true, state: null } });
        const n = ++count;
        headers.push(route.request().headers()['if-match']);
        if (n === 1) await pause(1600);
        await route.fulfill({ headers: { etag: `"revision-${n}"` }, json: { ok: true } });
      });
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('older');
      await pause(800);
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('newer');
      await pause(2200);
      assert.deepEqual(headers, [undefined, '"revision-1"']);
      await page.close();
    });
    await check(
      'two real editor tabs cannot silently overwrite each other; the loser chooses which version wins',
      async () => {
        const original = await (await fetch(baseURL + '/api/project')).json();
        const save = (state) =>
          fetch(baseURL + '/api/project', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(state),
          });
        const onDisk = async () => (await (await fetch(baseURL + '/api/project')).json()).state.appName;
        const name = (page) => page.getByRole('textbox', { name: 'App name', exact: true });
        const shows = async (page, value) => {
          for (let i = 0; i < 60 && (await name(page).inputValue()) !== value; i++) await pause(250);
          assert.equal(await name(page).inputValue(), value);
        };
        // A tab that cannot see the file's revision behaves like one that has not polled yet.
        const blind = (page) => page.route('**/api/project/revision', (route) => route.abort());
        const pages = [];
        try {
          assert.equal((await save(fixture())).status, 200);
          for (let i = 0; i < 2; i++) {
            const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
            pages.push(page);
            page.on('pageerror', (error) => errors.push(error.message));
            if (i === 1) await blind(page);
            await page.goto(baseURL);
            await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
            await pause(800);
          }
          const [first, second] = pages;
          await name(first).fill('Winner');
          await pause(900);
          await name(second).fill('Keep my edits');
          await second.getByText(/Project changed in another tab or on disk/).waitFor();
          assert.equal(await onDisk(), 'Winner');
          assert.equal(await name(second).inputValue(), 'Keep my edits');
          assert.equal(await second.getByRole('button', { name: 'Retry save', exact: true }).count(), 0);

          // Loading the disk version is undoable, and the undone edits then save normally.
          await second.unroute('**/api/project/revision');
          await second.getByRole('button', { name: 'Load disk version', exact: true }).click();
          await shows(second, 'Winner');
          assert.equal(await second.getByRole('button', { name: 'Keep mine', exact: true }).count(), 0);
          assert.equal(await onDisk(), 'Winner');
          await second.getByRole('button', { name: 'Undo', exact: true }).click();
          await shows(second, 'Keep my edits');
          for (let i = 0; i < 40 && (await onDisk()) !== 'Keep my edits'; i++) await pause(250);
          assert.equal(await onDisk(), 'Keep my edits');
          // The idle first tab follows the file instead of going stale.
          await shows(first, 'Keep my edits');
          await first.getByText('Project updated from disk', { exact: true }).first().waitFor();

          // Keeping the open edits replaces the newer file, only because the user asked.
          await blind(second);
          assert.equal((await save(fixture({ appName: 'Agent edit' }))).status, 200);
          await name(second).fill('Mine wins');
          await second.getByText(/Project changed in another tab or on disk/).waitFor();
          assert.equal(await onDisk(), 'Agent edit');
          await second.unroute('**/api/project/revision');
          await second.getByRole('button', { name: 'Keep mine', exact: true }).click();
          for (let i = 0; i < 40 && (await onDisk()) !== 'Mine wins'; i++) await pause(250);
          assert.equal(await onDisk(), 'Mine wins');
          assert.equal(await second.getByRole('button', { name: 'Keep mine', exact: true }).count(), 0);
          await shows(first, 'Mine wins');
        } finally {
          for (const page of pages) await page.close();
          assert.equal((await save(original.state)).status, 200);
        }
      },
    );
    await check('an idle editor follows the project file; unsaved edits are never replaced', async () => {
      const original = await (await fetch(baseURL + '/api/project')).json();
      const save = (state) =>
        fetch(baseURL + '/api/project', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        });
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        assert.equal((await save(fixture({ appName: 'Before' }))).status, 200);
        await page.goto(baseURL);
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        const name = page.getByRole('textbox', { name: 'App name', exact: true });
        assert.equal(await name.inputValue(), 'Before');
        // Opening writes the migrated fixture once; let that settle before counting.
        await pause(1500);
        let writes = 0;
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url().endsWith('/api/project')) writes++;
        });
        // Let the revision check succeed, but fail the first fetch of the changed project.
        let failedRead = false;
        await page.route('**/api/project', (route) => {
          if (route.request().method() !== 'GET' || failedRead) return route.continue();
          failedRead = true;
          return route.fulfill({ status: 503, json: { ok: false, error: 'Temporarily unavailable' } });
        });
        assert.equal((await save(fixture({ appName: 'Edited by an agent' }))).status, 200);
        for (let i = 0; i < 40 && (await name.inputValue()) !== 'Edited by an agent'; i++) await pause(250);
        assert.equal(failedRead, true);
        assert.equal(await name.inputValue(), 'Edited by an agent');
        await page.getByText('Project updated from disk', { exact: true }).first().waitFor();
        // Following the file is not an edit: nothing is written back, and nothing is unsaved.
        await pause(1200);
        assert.equal(writes, 0);
        assert.equal(
          await page.evaluate(() => {
            const event = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
          }),
          false,
        );
        // The previous project is one Undo away, and stepping back and forth saves like any edit.
        const onDisk = async () => (await (await fetch(baseURL + '/api/project')).json()).state.appName;
        const settles = async (value) => {
          for (let i = 0; i < 40 && (await onDisk()) !== value; i++) await pause(250);
          assert.equal(await onDisk(), value);
        };
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        assert.equal(await name.inputValue(), 'Before');
        await settles('Before');
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        assert.equal(await name.inputValue(), 'Edited by an agent');
        await settles('Edited by an agent');
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        assert.equal(await name.inputValue(), 'Before');
        await settles('Before');
        // A failed save leaves edits unsaved; a newer file must not replace them.
        await page.route('**/api/project', (route) =>
          route.request().method() === 'POST'
            ? route.fulfill({ status: 500, json: { ok: false, error: 'Disk temporarily unavailable' } })
            : route.continue(),
        );
        await name.fill('Unsaved here');
        await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
        assert.equal((await save(fixture({ appName: 'Newer on disk' }))).status, 200);
        await pause(4500);
        assert.equal(await name.inputValue(), 'Unsaved here');
      } finally {
        await page.close();
        assert.equal((await save(original.state)).status, 200);
      }
    });
    await check('long decks keep every screen row and draw only the thumbnails near view', async () => {
      const drawn = (page) =>
        page
          .locator('[data-slide-id]')
          .evaluateAll((rows) => rows.map((row) => !!row.querySelector('button > div[aria-hidden]').firstElementChild));
      const deck = (count) =>
        fixture({
          device: 'iphone',
          connectedCanvas: false,
          slidesByDevice: {
            iphone: Array.from({ length: count }, (_, i) => slide('s' + i, { headline: { en: 'Screen ' + (i + 1) } })),
          },
        });
      // A deck of ordinary length draws every thumbnail, as it always has.
      const short = await open(deck(12));
      assert.deepEqual(await drawn(short.page), Array(12).fill(true));
      await short.page.close();
      const { page, latest } = await open(deck(40));
      try {
        await page.waitForFunction(
          () => document.querySelectorAll('[data-slide-id] button > div[aria-hidden] > *').length < 40,
        );
        let rows = await drawn(page);
        assert.equal(rows.length, 40);
        assert.equal(rows[0], true);
        assert.equal(rows[39], false);
        assert.ok(rows.filter(Boolean).length <= 24, `${rows.filter(Boolean).length} thumbnails drawn`);
        // Selecting a screen far down the list scrolls to it and draws it.
        await page.getByRole('button', { name: /^Screen 40 / }).click();
        // The selected row draws at once; the rows scrolled out of view follow a frame later.
        await page.waitForFunction(
          () =>
            !!document.querySelector('[data-slide-id="s39"] button > div[aria-hidden] > *') &&
            !document.querySelector('[data-slide-id="s0"] button > div[aria-hidden] > *'),
        );
        rows = await drawn(page);
        assert.equal(rows[39], true);
        assert.equal(rows[0], false);
        assert.ok(rows.filter(Boolean).length <= 24, `${rows.filter(Boolean).length} thumbnails drawn after scrolling`);
        // Rows out of view still reorder from the keyboard.
        const grip = page.getByRole('button', { name: /^Reorder screen 40 / });
        await grip.focus();
        await page.keyboard.press('Space');
        await pause(150);
        await page.keyboard.press('ArrowUp');
        await pause(150);
        await page.keyboard.press('Space');
        for (let i = 0; i < 40 && latest().slidesByDevice.iphone[38].id !== 's39'; i++) await pause(100);
        assert.deepEqual(
          latest()
            .slidesByDevice.iphone.slice(37)
            .map((s) => s.id),
          ['s37', 's39', 's38'],
        );
      } finally {
        await page.close();
      }
    });
    await check('opening a project that is already current writes nothing', async () => {
      const original = await (await fetch(baseURL + '/api/project')).json();
      const save = (state) =>
        fetch(baseURL + '/api/project', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        });
      const revision = async () => (await (await fetch(baseURL + '/api/project/revision')).json()).revision;
      const opened = async () => {
        const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
        page.on('pageerror', (error) => errors.push(error.message));
        let writes = 0;
        page.on('request', (request) => {
          if (request.method() === 'POST' && request.url().endsWith('/api/project')) writes++;
        });
        try {
          await page.goto(baseURL);
          await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
          await pause(1500);
          // Either way nothing is left unsaved, and the toolbar says so.
          await page.getByTitle(/^Project saved/).waitFor();
          assert.equal(
            await page.evaluate(() => {
              const event = new Event('beforeunload', { cancelable: true });
              window.dispatchEvent(event);
              return event.defaultPrevented;
            }),
            false,
          );
          return writes;
        } finally {
          await page.close();
        }
      };
      try {
        // An older file is brought up to date once...
        assert.equal((await save(fixture({ appName: 'Opened twice' }))).status, 200);
        assert.equal(await opened(), 1);
        // ...and from then on opening the editor leaves the file alone.
        const before = await revision();
        assert.equal(await opened(), 0);
        assert.equal(await revision(), before);
        // An edit still saves.
        const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
        try {
          await page.goto(baseURL);
          await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
          await page.getByRole('textbox', { name: 'App name', exact: true }).fill('Edited after opening');
          for (let i = 0; i < 40 && (await revision()) === before; i++) await pause(250);
          assert.equal((await (await fetch(baseURL + '/api/project')).json()).state.appName, 'Edited after opening');
        } finally {
          await page.close();
        }
      } finally {
        assert.equal((await save(original.state)).status, 200);
      }
    });
    await check(
      'canvas text that still has focus shows a change made on disk, and typing continues from it',
      async () => {
        const original = await (await fetch(baseURL + '/api/project')).json();
        const save = (state) =>
          fetch(baseURL + '/api/project', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(state),
          });
        const onDisk = async () => (await (await fetch(baseURL + '/api/project')).json()).state;
        const headlineOnDisk = async () => (await onDisk()).slidesByDevice.watchos[0].headline.en;
        const settles = async (value) => {
          for (let i = 0; i < 40 && (await headlineOnDisk()) !== value; i++) await pause(250);
          assert.equal(await headlineOnDisk(), value);
        };
        const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          assert.equal((await save(fixture())).status, 200);
          await page.goto(baseURL);
          await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
          const headline = page.locator('main [contenteditable="plaintext-only"]').nth(1);
          // Type on the canvas, let it save, and leave the caret where it is.
          await headline.click();
          await page.keyboard.press('ControlOrMeta+a');
          await page.keyboard.type('Typed here');
          await settles('Typed here');
          await pause(900);
          assert.equal(await headline.evaluate((el) => document.activeElement === el), true);
          // Something else rewrites that headline in the file.
          const edited = await onDisk();
          edited.slidesByDevice.watchos[0].headline.en = 'From disk';
          assert.equal((await save(edited)).status, 200);
          await page.getByText('Project updated from disk', { exact: true }).first().waitFor({ timeout: 15000 });
          assert.equal(await headline.evaluate((el) => document.activeElement === el), true);
          assert.equal(await headline.textContent(), 'From disk');
          // The next keystroke builds on what the project holds, not on what was showing before.
          await page.keyboard.press('ControlOrMeta+ArrowDown');
          await page.keyboard.press('End');
          await page.keyboard.type('!');
          await settles('From disk!');
          assert.equal(await headline.textContent(), 'From disk!');
          // Its own typing is still left alone mid-edit: clearing it does not refill it.
          await page.keyboard.press('ControlOrMeta+a');
          await page.keyboard.press('Backspace');
          await pause(300);
          assert.equal((await headline.textContent()).trim(), '');
          await page.keyboard.type('Retyped');
          await settles('Retyped');
          assert.equal(await page.getByText('save failed', { exact: true }).count(), 0);
        } finally {
          await page.close();
          assert.equal((await save(original.state)).status, 200);
        }
      },
    );
    await check('a conflict with nothing unsaved follows the file instead of asking', async () => {
      const original = await (await fetch(baseURL + '/api/project')).json();
      const save = (state) =>
        fetch(baseURL + '/api/project', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        });
      // An older file, so that opening it has something to write back.
      assert.equal((await save(fixture({ appName: 'Needs migrating' }))).status, 200);
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      page.on('pageerror', (error) => errors.push(error.message));
      let refused = 0,
        writes = 0;
      // The file changes between opening it and the write that follows opening.
      await page.route('**/api/project', (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        if (refused++) return (writes++, route.continue());
        return route.fulfill({ status: 412, json: { ok: false, error: 'Project changed in another tab or on disk.' } });
      });
      try {
        await page.goto(baseURL);
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        await pause(2500);
        assert.equal(refused, 1);
        assert.equal(writes, 0);
        assert.equal(await page.getByRole('button', { name: 'Keep mine', exact: true }).count(), 0);
        assert.equal(await page.getByText('save failed', { exact: true }).count(), 0);
        assert.equal(
          await page.evaluate(() => {
            const event = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
          }),
          false,
        );
      } finally {
        await page.close();
        assert.equal((await save(original.state)).status, 200);
      }
    });
    await check('silent and throwing PNG workers fall back instead of hanging export', async () => {
      for (const mode of ['silent', 'throw']) {
        const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
        await context.addInitScript((mode) => {
          window.Worker = class extends EventTarget {
            postMessage() {
              if (mode === 'throw') throw new Error('cannot post');
            }
            terminate() {}
          };
        }, mode);
        const page = await context.newPage();
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/api/project', (route) =>
          route.fulfill({ json: { ok: true, state: fixture({ slidesByDevice: { watchos: [slide('one')] } }) } }),
        );
        await page.goto(baseURL);
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        const downloaded = page.waitForEvent('download', { timeout: 45000 });
        await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
        await downloaded;
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        assert.equal(await page.locator('[inert]').count(), 0);
        await context.close();
      }
    });
    await check('a stalled asset cannot keep the editor loading forever', async () => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      const state = fixture({
        slidesByDevice: { watchos: [slide('one', { layout: 'hero', screenshot: '/stalled.png' })] },
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', (route) => route.fulfill({ json: { ok: true, state } }));
      await page.route('**/stalled.png', () => {});
      await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor({ timeout: 20000 });
      await page.getByText('Image not found at /stalled.png', { exact: true }).waitFor();
      await page.close();
    });
    await check('a stalled font load releases export controls with an actionable error', async () => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        document.fonts.load = () => new Promise(() => {});
        const original = window.setTimeout;
        window.setTimeout = (fn, delay, ...args) => original(fn, delay === 15000 ? 250 : delay, ...args);
      });
      const state = fixture({
        fontId: 'self-hosted',
        importedFont: { src: '/fonts/imported/0123456789abcdef.woff2', format: 'woff2' },
      });
      await page.route('**/api/project', (route) => route.fulfill({ json: { ok: true, state } }));
      await page.route('**/fonts/imported/**', (route) => route.abort());
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText(/The screenshot font could not be loaded/).waitFor({ timeout: 5000 });
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.close();
    });
    await check('phones dock the inspector as a bottom sheet under a canvas that stays in view', async () => {
      const { page, latest } = await open();
      await page.setViewportSize({ width: 390, height: 844 });
      try {
        const sheet = page.locator('aside[data-sheet]');
        await sheet.waitFor();
        const main = page.locator('main');
        const handle = page.getByRole('button', { name: /^Screen settings:/ });
        const rests = async (stop) => {
          await page.waitForFunction(
            (stop) => document.querySelector('aside[data-sheet]')?.dataset.sheet === stop,
            stop,
          );
          await pause(350);
        };
        // Half open: the canvas and the controls share the screen, and the page does not scroll.
        await rests('half');
        let canvas = await main.boundingBox(),
          panel = await sheet.boundingBox();
        assert.ok(canvas.height >= 280, JSON.stringify(canvas));
        assert.ok(
          panel.y >= canvas.y + canvas.height && Math.abs(panel.y + panel.height - 844) < 1,
          JSON.stringify(panel),
        );
        assert.equal(await main.evaluate((el) => el.parentElement.scrollHeight > el.parentElement.clientHeight), false);
        assert.equal(
          await page.evaluate(
            () =>
              document.documentElement.scrollHeight <= innerHeight &&
              document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        // The controls scroll inside the sheet and edit the deck.
        const body = sheet.locator('.overflow-y-auto').first();
        assert.equal(await body.evaluate((el) => el.scrollHeight > el.clientHeight), true);
        const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
        await headline.fill('Mobile edit');
        await pause(900);
        assert.equal(latest().slidesByDevice.watchos[0].headline.en, 'Mobile edit');
        // A tap on the handle puts it away: the canvas takes the room, the controls leave the tab order.
        await handle.click();
        await rests('peek');
        assert.equal(await handle.getAttribute('aria-expanded'), 'false');
        assert.ok((await main.boundingBox()).height >= canvas.height + 200);
        assert.equal((await sheet.boundingBox()).height, 44);
        assert.equal(await headline.evaluate((el) => !!el.closest('[inert]')), true);
        // Arrow keys step through the stops. Fully open it covers the canvas instead of squeezing it.
        await handle.focus();
        await page.keyboard.press('ArrowUp');
        await rests('half');
        await page.keyboard.press('ArrowUp');
        await rests('full');
        panel = await sheet.boundingBox();
        assert.ok(panel.y < 80 && panel.height > 700, JSON.stringify(panel));
        assert.equal(Math.round((await main.boundingBox()).height), Math.round(canvas.height));
        assert.equal(await headline.evaluate((el) => !!el.closest('[inert]')), false);
        // Dragging the handle follows the pointer and settles on the nearest stop.
        const grip = await handle.boundingBox();
        const x = grip.x + grip.width / 2,
          y = grip.y + 10;
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let i = 1; i <= 10; i++) {
          await page.mouse.move(x, y + i * 45);
          await pause(16);
        }
        const dragged = await sheet.boundingBox();
        assert.ok(Math.abs(dragged.y - (panel.y + 450)) < 3, JSON.stringify(dragged));
        await page.mouse.up();
        await rests('half');
        assert.equal(await handle.getAttribute('aria-expanded'), 'true');
        // The drag's own click is not also a tap, and the next tap still counts.
        await handle.click();
        await rests('peek');
        await handle.click();
        await rests('half');
        // A wider window gets the side panel back, with what was typed still in it.
        await page.setViewportSize({ width: 1600, height: 1000 });
        await page.waitForFunction(() => !document.querySelector('aside[data-sheet]'));
        assert.equal(await headline.inputValue(), 'Mobile edit');
        assert.equal(await page.locator('[inert]').count(), 0);
        await page.getByRole('heading', { name: 'Screen settings', exact: true }).waitFor();
        // A phone on its side is too short for a sheet: it keeps the scrolling page.
        await page.setViewportSize({ width: 740, height: 360 });
        await pause(200);
        assert.equal(await sheet.count(), 0);
        assert.equal(await main.evaluate((el) => el.parentElement.scrollHeight > el.parentElement.clientHeight), true);
      } finally {
        await page.close();
      }
    });
    await check('encoding failures are handled while a previous screen is still encoding', async () => {
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      await context.addInitScript(() => {
        window.CompressionStream = class {
          constructor() {
            throw new Error('encoder unavailable');
          }
        };
        window.Worker = class extends EventTarget {
          postMessage({ id }) {
            setTimeout(() => this.onmessage?.({ data: { id, error: 'worker failed' } }), id < 6 ? 2000 : 0);
          }
          terminate() {}
        };
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', (route) => route.fulfill({ json: { ok: true, state: fixture() } }));
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.match(await page.locator('[data-sonner-toast]').first().innerText(), /12 of 12 PNGs failed\. Nothing downloaded\./);
      assert.equal(await page.getByText(/^Exported /).count(), 0);
      assert.equal(downloads, 0);
      assert.equal(await page.locator('[inert]').count(), 0);
      await context.close();
    });
    await check('newest font import wins when responses arrive out of order', async () => {
      const { page, latest } = await open();
      const fontURL = await page.locator('link[as=font]').first().getAttribute('href');
      const fontBytes = await (await page.request.get(baseURL + fontURL)).body();
      let count = 0;
      await page.route('**/api/upload-font', async (route) => {
        const n = ++count;
        await pause(n === 1 ? 1200 : 100);
        await route.fulfill({ json: { ok: true, font: { src: `/fonts/imported/${n}.woff2`, format: 'woff2' } } });
      });
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'Older.woff2', mimeType: 'font/woff2', buffer: fontBytes });
      await pause(200);
      await page
        .locator('input[type=file]')
        .first()
        .setInputFiles({ name: 'Newer.woff2', mimeType: 'font/woff2', buffer: fontBytes });
      await pause(2000);
      assert.equal(count, 2);
      assert.equal(latest().importedFont.name, 'Newer');
      assert.equal(latest().importedFont.src, '/fonts/imported/2.woff2');
      await page.close();
    });
    await check('real image and font uploads survive reload and export', async () => {
      const original = await (await fetch(baseURL + '/api/project')).json();
      const save = (state) =>
        fetch(baseURL + '/api/project', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(state),
        });
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await save(fixture({ slidesByDevice: { watchos: [slide('real upload', { layout: 'hero' })] } }));
        await page.goto(baseURL);
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        const png = await page.evaluate(() => {
          const c = document.createElement('canvas');
          c.width = 80;
          c.height = 120;
          const x = c.getContext('2d');
          x.fillStyle = '#ee00aa';
          x.fillRect(0, 0, 80, 120);
          return c.toDataURL().split(',')[1];
        });
        const uploaded = page.waitForResponse(
          (r) => r.url().endsWith('/api/upload') && r.request().method() === 'POST',
        );
        await page
          .locator('input[type=file]')
          .last()
          .setInputFiles({ name: 'real.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
        assert.equal((await uploaded).status(), 200);
        const fontURL = await page.locator('link[as=font]').first().getAttribute('href');
        const fontBytes = await (await page.request.get(baseURL + fontURL)).body();
        await page
          .locator('input[type=file]')
          .first()
          .setInputFiles({ name: 'Runtimefont.woff2', mimeType: 'font/woff2', buffer: fontBytes });
        await page.getByText('Imported Runtimefont', { exact: true }).waitFor();
        await pause(1000);
        const disk = (await (await fetch(baseURL + '/api/project')).json()).state;
        assert.ok(disk.slidesByDevice.watchos[0].screenshot.startsWith('/screenshots/uploaded/'));
        assert.equal(disk.importedFont.name, 'Runtimefont');
        await page.reload();
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        assert.match(
          await page.getByRole('combobox', { name: 'Screenshot font', exact: true }).innerText(),
          /Runtimefont/,
        );
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
        const JSZip = require('jszip');
        const zip = await JSZip.loadAsync(await fs.readFile(await (await downloaded).path()));
        assert.equal(Object.values(zip.files).filter((f) => f.name.endsWith('.png')).length, 6);
      } finally {
        await page.close();
        await save(original.state);
      }
    });
    await check('a full or blocked browser cache is not reported as a failed save', async () => {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      page.on('pageerror', (error) => errors.push(error.message));
      // The browser's copy is only a fallback; the project file is what a save means.
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        };
      });
      let latest = fixture();
      await page.route('**/api/project', async (route) => {
        if (route.request().method() === 'POST') latest = route.request().postDataJSON();
        await route.fulfill({ json: { ok: true, state: latest } });
      });
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      await page.getByRole('textbox', { name: 'App name', exact: true }).fill('Quota');
      await pause(1400);
      assert.equal(latest.appName, 'Quota');
      assert.equal(await page.getByRole('button', { name: 'Retry save', exact: true }).count(), 0);
      assert.equal(await page.getByText("Couldn't load or save project file").count(), 0);
      const leavingWarns = await page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
      assert.equal(leavingWarns, false);
      // Settings that live only in the browser still apply for this visit.
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
      const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
      assert.equal(await dark(), true);
      // The menu shows the choice, and it outlasts the system changing its mind.
      await page.getByRole('button', { name: 'More', exact: true }).click();
      const checked = (name) => page.getByRole('menuitemradio', { name, exact: true }).getAttribute('aria-checked');
      assert.equal(await checked('Dark'), 'true');
      assert.equal(await checked('Match system'), 'false');
      await page.keyboard.press('Escape');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.emulateMedia({ colorScheme: 'light' });
      await pause(200);
      assert.equal(await dark(), true);
      await page.close();
    });
    await check('one isolated screen exports although another screen has a missing image', async () => {
      const broken = slide('broken', { layout: 'hero', screenshot: '/missing-bugbash.png' });
      const { page } = await open(
        fixture({ appName: 'Alone', connectedCanvas: false, slidesByDevice: { android: [slide('fine'), broken] }, device: 'android' }),
      );
      const exportOne = async () => {
        await page.getByRole('button', { name: 'More export options', exact: true }).click();
        await page.getByRole('menuitem', { name: /^This screen only/ }).click();
      };
      // Nothing on the first screen depends on the second one's capture.
      const downloaded = page.waitForEvent('download');
      await exportOne();
      const download = await downloaded;
      assert.match(download.suggestedFilename(), /^alone-android-android-screen-01-[\d-]+\.png$/);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      // The screen that does use the missing capture is still refused, and so is the deck.
      let downloads = 0;
      page.on('download', () => downloads++);
      await page.keyboard.press('ArrowDown');
      await exportOne();
      await page.getByText('Export failed', { exact: true }).waitFor();
      assert.match(await page.locator('body').innerText(), /Images could not be loaded/);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      assert.equal(downloads, 0);
      await page.close();
    });
    await check('one screen, and every device, export on their own and are named for what they hold', async () => {
      const { page } = await open(fixture({ appName: 'Scope' }));
      const JSZip = require('jszip');
      const exported = async (item) => {
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name: 'More export options', exact: true }).click();
        await page.getByRole('menuitem', { name: item }).click();
        const download = await downloaded;
        const name = download.suggestedFilename();
        const bytes = await fs.readFile(await download.path());
        await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
        if (!name.endsWith('.zip')) return { name, bytes, pngs: [] };
        const zip = await JSZip.loadAsync(bytes);
        const pngs = [];
        for (const file of Object.values(zip.files).filter((f) => f.name.endsWith('.png'))) {
          const data = await file.async('nodebuffer');
          const [, device, w, h] = file.name.match(/([a-z0-9-]+)\/(\d+)x(\d+)\//);
          assert.equal(data.readUInt32BE(16), Number(w), file.name);
          assert.equal(data.readUInt32BE(20), Number(h), file.name);
          pngs.push({ device, file: file.name.split('/').pop() });
        }
        return { name, pngs };
      };
      // The second watch screen, at each of the six watch sizes.
      await page.keyboard.press('ArrowDown');
      const one = await exported(/^This screen only/);
      assert.match(one.name, /^scope-ios-watchos-screen-02-[\d-]+\.zip$/);
      assert.equal(one.pngs.length, 6);
      assert.ok(
        one.pngs.every((png) => png.device === 'watchos' && png.file === '02-no-device.png'),
        JSON.stringify(one.pngs),
      );
      // Every deck that has screens, each at its own sizes.
      const all = await exported(/^All devices/);
      assert.match(all.name, /^scope-all-devices-[\d-]+\.zip$/);
      const perDevice = {};
      for (const png of all.pngs) perDevice[png.device] = (perDevice[png.device] || 0) + 1;
      assert.deepEqual(perDevice, { iphone: 4, watchos: 12, android: 1 });
      // A screen with a single size and language is just the picture.
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      const picture = await exported(/^This screen only/);
      assert.match(picture.name, /^scope-android-android-screen-01-[\d-]+\.png$/);
      assert.equal(picture.bytes.readUInt32BE(16), 1080);
      assert.equal(picture.bytes.readUInt32BE(20), 1920);
      await page.close();
    });
    assert.deepEqual(errors, []);
    assert.ok(passed > 0, 'No matching checks');
    console.log(`${passed} browser regression checks passed in Google Chrome.`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
