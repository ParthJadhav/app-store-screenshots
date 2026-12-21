// The editor's core loop in WebKit and Firefox. The other harness scripts run
// in Chrome; the export is where engines differ (WebKit decodes the images
// nested inside an SVG lazily), so each engine edits a deck and exports it.
//
//   node tests/harness/with-server.cjs cross-browser.cjs
//   node tests/harness/cross-browser.cjs http://127.0.0.1:4313   (server already running)
//
// BROWSERS=webkit picks engines. An engine that isn't installed is skipped
// with a note, unless REQUIRE_BROWSERS=1 (CI), where that is a failure.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const JSZip = require('jszip');

const baseURL = (process.argv[2] || 'http://127.0.0.1:4313').replace(/\/$/, '');
const engines = (process.env.BROWSERS || 'webkit,firefox').split(',').filter(Boolean);
const required = process.env.REQUIRE_BROWSERS === '1';

// A flat colour as a PNG data URL, built without a browser.
function solidPng(r, g, b) {
  const zlib = require('node:zlib');
  const size = 64;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3])]);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const MAGENTA = solidPng(255, 0, 255);
const CYAN = solidPng(0, 255, 255);
const project = () => ({
  schemaVersion: 3,
  appName: 'Cross browser',
  themeId: 'clean-light',
  connectedCanvas: true,
  locales: ['en'],
  locale: 'en',
  device: 'iphone',
  orientation: 'portrait',
  slidesByDevice: {
    iphone: [
      {
        id: 'one',
        layout: 'hero',
        label: { en: 'LABEL' },
        headline: { en: 'First' },
        screenshot: MAGENTA,
        imageElements: [{ id: 'badge', src: CYAN, fit: 'cover', transform: { x: 60, y: 60, width: 400, height: 400, zIndex: 9 } }],
      },
      { id: 'two', layout: 'no-device', label: { en: 'LABEL' }, headline: { en: 'Second' }, screenshot: '' },
    ],
  },
});

// How many of a PNG's pixels (sampled on a 60×130 grid) match each colour.
async function countColours(page, base64) {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 60;
    canvas.height = 130;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, 60, 130);
    const pixels = context.getImageData(0, 0, 60, 130).data;
    const count = { magenta: 0, cyan: 0 };
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (r > 230 && g < 30 && b > 230) count.magenta++;
      if (r < 30 && g > 230 && b > 230) count.cyan++;
    }
    return count;
  }, base64);
}

(async () => {
  let passed = 0;
  let failures = 0;
  let skipped = 0;
  for (const engine of engines) {
    let browser;
    try {
      browser = await playwright[engine].launch({ headless: true });
    } catch (error) {
      const missing = /Executable doesn't exist/.test(error.message);
      if (missing && !required) {
        skipped++;
        console.log(`SKIP ${engine} is not installed (npx playwright install ${engine})`);
        continue;
      }
      failures++;
      console.error(`FAIL ${engine} could not start: ${error.message.split('\n')[0]}`);
      continue;
    }
    const errors = [];
    async function open() {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
      const page = await context.newPage();
      let latest = project();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', async (route) => {
        if (route.request().method() === 'POST') latest = route.request().postDataJSON();
        await route.fulfill({ json: { ok: true, state: latest } });
      });
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor({ timeout: 90_000 });
      return { page, context, latest: () => latest };
    }
    async function check(name, run) {
      try {
        await run();
        passed++;
        console.log('PASS', `${name} [${engine} ${browser.version()}]`);
      } catch (error) {
        failures++;
        console.error('FAIL', `${name} [${engine}]`, error.message);
      }
    }

    await check('typing in the inspector and on the canvas saves', async () => {
      const { page, context, latest } = await open();
      await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('From the inspector');
      await assert.doesNotReject(page.waitForFunction(() => document.querySelector('main').innerText.includes('From the inspector')));
      const canvasText = page.getByRole('textbox', { name: 'Headline, screen 2', exact: true });
      await canvasText.click();
      assert.ok(await canvasText.evaluate((el) => el === document.activeElement), 'click must focus the second headline');
      // Replace the text: where a click lands the caret, and what End does, differ by platform.
      await page.keyboard.press('ControlOrMeta+A');
      // A save for the inspector alone can finish while the canvas edit is still debouncing.
      await Promise.all([
        page.waitForResponse((response) => {
          const request = response.request();
          return response.url().endsWith('/api/project') && request.method() === 'POST' && response.ok() &&
            request.postDataJSON().slidesByDevice.iphone[1].headline.en === 'Second typed';
        }, { timeout: 10_000 }),
        page.keyboard.type('Second typed').then(async () => {
          assert.equal(await canvasText.innerText(), 'Second typed', 'canvas edit must be visible before saving');
        }),
      ]);
      const [one, two] = latest().slidesByDevice.iphone;
      assert.equal(one.headline.en, 'From the inspector');
      assert.equal(two.headline.en, 'Second typed');
      await context.close();
    });

    await check('the export has every size, with the screenshot and the overlay image drawn', async () => {
      const { page, context } = await open();
      const downloaded = page.waitForEvent('download', { timeout: 180_000 });
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      const zip = await JSZip.loadAsync(await fs.readFile(await (await downloaded).path()));
      const pngs = Object.values(zip.files).filter((file) => file.name.endsWith('.png'));
      // Two screens at each of iPhone's four sizes.
      assert.equal(pngs.length, 8);
      for (const png of pngs) {
        const bytes = await png.async('nodebuffer');
        const [, w, h] = png.name.match(/\/(\d+)x(\d+)\//);
        assert.equal(bytes.readUInt32BE(16), Number(w), png.name);
        assert.equal(bytes.readUInt32BE(20), Number(h), png.name);
      }
      for (const size of ['1320x2868', '1125x2436']) {
        const first = pngs.find((png) => png.name.includes(`/${size}/`) && png.name.includes('/01-'));
        const colours = await countColours(page, await first.async('base64'));
        assert.ok(colours.magenta > 400, `${size}: the screenshot is missing from the export (${colours.magenta} pixels)`);
        assert.ok(colours.cyan > 100, `${size}: the overlay image is missing from the export (${colours.cyan} pixels)`);
      }
      await context.close();
    });

    await check('one screen exports on its own', async () => {
      const { page, context } = await open();
      await page.getByRole('button', { name: 'More export options', exact: true }).click();
      const downloaded = page.waitForEvent('download', { timeout: 180_000 });
      await page.getByRole('menuitem', { name: /This screen only/ }).click();
      const download = await downloaded;
      assert.match(download.suggestedFilename(), /-screen-01-.*\.zip$/);
      const zip = await JSZip.loadAsync(await fs.readFile(await download.path()));
      assert.equal(Object.values(zip.files).filter((file) => file.name.endsWith('.png')).length, 4);
      await context.close();
    });

    if (errors.length) {
      failures++;
      console.error(`FAIL page errors [${engine}]`, errors.slice(0, 5).join(' | '));
    }
    await browser.close();
  }
  console.log(`${passed} cross-browser checks passed, ${failures} failed, ${skipped} engines skipped`);
  process.exit(failures ? 1 : 0);
})().catch((error) => {
  console.error('FAIL', error);
  process.exit(1);
});
