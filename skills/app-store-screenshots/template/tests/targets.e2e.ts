import { test } from '@e2e-dev/web';
import type { Browser } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import sharp from 'sharp';

// iPhone Duo and App Store creative targets, plus the issue 41 export regression.

type State = Record<string, any>;
const slide = (id: string, layout = 'no-device', extra: State = {}) => ({ id, layout, screenshot: '', label: { en: 'FEATURE' }, headline: { en: id }, ...extra });
const project = (device: string, slidesByDevice: State, extra: State = {}): State => ({
  schemaVersion: 3, appName: 'Target Army', themeId: 'clean-light', connectedCanvas: true, locales: ['en'], locale: 'en',
  device, orientation: device.endsWith('-landscape') ? 'landscape' : 'portrait', slidesByDevice, ...extra,
});

async function mock(browser: Browser, initial: State) {
  const store = { state: initial };
  await browser.route('**/api/project', async route => {
    if (route.request.method === 'POST') store.state = JSON.parse(route.request.postData!);
    await route.fulfill({ json: { ok: true, state: store.state }, headers: { etag: '"mock"' } });
  });
  return store;
}

async function eventually(check: () => unknown | Promise<unknown>, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try { await check(); return; } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
}

// The runner keeps each download under the test's own artifact folder.
async function zipFrom(download: { absolutePath: string }) {
  return JSZip.loadAsync(await readFile(download.absolutePath));
}

const EXACT: Record<string, [number, number][]> = {
  'visionos': [[3840, 2160]],
  'duo-outer': [[1398, 2034]],
  'duo-outer-landscape': [[2034, 1398]],
  'duo-inner': [[2007, 2853]],
  'duo-inner-landscape': [[2853, 2007]],
  'fold-outer': [[1600, 2560]],
  'fold-inner': [[2880, 2160]],
  'fold-square': [[2160, 2160]],
  'creative-universal': [[5244, 2950]],
  'creative-header': [[3840, 1646]],
  'creative-search': [[3840, 2560], [1920, 1280]],
};

for (const [device, sizes] of Object.entries(EXACT)) {
  test(`${device} exports exact opaque RGB PNGs`, { timeout: 240_000 }, async ({ app, browser, screen }) => {
    const [width, height] = sizes[0];
    const capture = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ff00ff"/></svg>`;
    const screenshot = `data:image/svg+xml;base64,${Buffer.from(capture).toString('base64')}`;
    await mock(browser, project(device, { [device]: [slide('One', 'hero', { screenshot }), slide('Two')] }));
    await app.open('/');
    await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('One');
    const download = await browser.waitForDownload(() => screen.getByRole('button', 'Export bundle', { exact: true }).tap(), { timeout: 200_000 });
    const zip = await zipFrom(download);
    const pngs = Object.values(zip.files).filter(file => file.name.endsWith('.png'));
    await expect(pngs).toHaveLength(sizes.length * 2);
    for (const file of pngs) {
      const match = file.name.match(new RegExp(`^${device.startsWith('fold-') ? 'android' : 'ios'}/${device}/(\\d+)x(\\d+)/en/0[12]-(hero|no-device)\\.png$`))!;
      await expect(match).toBeTruthy();
      const bytes = await file.async('nodebuffer');
      const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
      await expect(sizes.some(([sw, sh]) => sw === w && sh === h)).toBe(true);
      await expect([Number(match[1]), Number(match[2])]).toEqual([w, h]);
      // Colour type 2: 24-bit RGB, no alpha channel.
      await expect(bytes[25]).toBe(2);
      await expect((await sharp(bytes).metadata()).hasAlpha).toBe(false);
      if (match[3] === 'hero') {
        // A correctly sized PNG can still contain an empty frame.
        const pixels = await sharp(bytes).resize(64, 64).raw().toBuffer();
        const painted = pixels.some((r, i) => i % 3 === 0 && r > 230 && pixels[i + 1] < 25 && pixels[i + 2] > 230);
        await expect(painted).toBe(true);
      }
    }
  });
}

test('duo orientations keep independent decks and placements', async ({ app, browser, screen }) => {
  const placed = { device: { x: 120, y: 900, width: 700, height: 1000, rotation: 4 } };
  const store = await mock(browser, project('duo-outer', {
    'duo-outer': [slide('Portrait copy', 'hero', { transforms: placed })],
    'duo-outer-landscape': [slide('Landscape copy', 'split-landscape')],
    'duo-inner': [slide('Inner copy', 'hero')],
  }));
  await app.open('/');
  const headline = screen.getByRole('textbox', 'Headline');
  await expect(headline).toHaveValue('Portrait copy');
  await expect(screen.getByRole('combobox', 'Device')).toContainText('iPhone Duo outer');

  await screen.getByRole('combobox', 'Orientation').tap();
  await screen.getByRole('option', 'Landscape', { exact: true }).tap();
  await expect(headline).toHaveValue('Landscape copy');
  await headline.fill('Landscape edited');

  // Changing display keeps the orientation being worked in.
  await screen.getByRole('combobox', 'Device').tap();
  await screen.getByRole('option', 'iPhone Duo inner', { exact: true }).tap();
  await expect(screen.getByRole('combobox', 'Orientation')).toContainText('Landscape');
  await screen.getByRole('combobox', 'Orientation').tap();
  await screen.getByRole('option', 'Portrait', { exact: true }).tap();
  await expect(headline).toHaveValue('Inner copy');

  await screen.getByRole('combobox', 'Device').tap();
  await screen.getByRole('option', 'iPhone Duo outer', { exact: true }).tap();
  await expect(headline).toHaveValue('Portrait copy');
  await eventually(async () => {
    await expect(store.state.device).toBe('duo-outer');
    await expect(store.state.orientation).toBe('portrait');
    await expect(store.state.slidesByDevice['duo-outer-landscape'][0].headline.en).toBe('Landscape edited');
    await expect(store.state.slidesByDevice['duo-outer'][0].transforms).toEqual(placed);
    await expect(store.state.slidesByDevice['duo-outer'][0].headline.en).toBe('Portrait copy');
  });

  // Reload restores the same deck and orientation from the saved project.
  await browser.reload();
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Portrait copy');
  await expect(screen.getByRole('combobox', 'Orientation')).toContainText('Portrait');
});

// Opening another device used to rewrite the orientation the tablets are drawn and exported in.
test('a tablet keeps its orientation while other devices are open', { timeout: 240_000 }, async ({ app, browser, screen }) => {
  // The caption, not the device: a placed device without a capture stops the export.
  const placed = { caption: { x: 1000, y: 100, width: 800, height: 400 } };
  const store = await mock(browser, project('android-7', {
    'android-7': [slide('Tablet copy', 'no-device', { transforms: placed })],
    iphone: [slide('Phone copy')],
    'duo-outer-landscape': [slide('Duo copy')],
  }));
  const headline = screen.getByRole('textbox', 'Headline');
  const orientation = screen.getByRole('combobox', 'Orientation');
  const pick = async (menu: string, option: string) => {
    await screen.getByRole('combobox', menu).tap();
    await screen.getByRole('option', option, { exact: true }).tap();
  };
  await app.open('/');
  await expect(headline).toHaveValue('Tablet copy');
  await pick('Orientation', 'Landscape');

  await screen.getByRole('tab', 'iOS', { exact: true }).tap();
  await expect(headline).toHaveValue('Phone copy');
  await screen.getByRole('tab', 'Android', { exact: true }).tap();
  await expect(headline).toHaveValue('Tablet copy');
  await expect(orientation).toContainText('Landscape');

  // The choice is saved, so it also survives a reload with iPhone open.
  await screen.getByRole('tab', 'iOS', { exact: true }).tap();
  await expect(headline).toHaveValue('Phone copy');
  await eventually(async () => {
    await expect([store.state.device, store.state.orientation, store.state.tabletOrientation]).toEqual(['iphone', 'portrait', 'landscape']);
  });
  // The first visit to iPhone saves the same values, so wait for this one too: reloading with it unsaved asks before leaving.
  await expect(browser.locator('[title^="Project saved"]')).toBeVisible();
  await browser.reload();
  await expect(headline).toHaveValue('Phone copy');

  await screen.getByRole('button', 'More export options', { exact: true }).tap();
  const download = await browser.waitForDownload(() => screen.getByRole('menuitem', /^All devices/).tap(), { timeout: 200_000 });
  const files = Object.values((await zipFrom(download)).files).filter(file => file.name.startsWith('android/android-7/') && file.name.endsWith('.png'));
  await expect(files.map(file => file.name)).toEqual(['android/android-7/1920x1200/en/01-no-device.png']);
  const { width, height } = await sharp(await files[0].async('nodebuffer')).metadata();
  await expect([width, height]).toEqual([1920, 1200]);

  await screen.getByRole('tab', 'Android', { exact: true }).tap();
  await pick('Device', 'Android 7" Tablet');
  await expect(headline).toHaveValue('Tablet copy');
  await expect(orientation).toContainText('Landscape');

  // The reverse: a landscape Duo deck does not turn a portrait tablet.
  await pick('Orientation', 'Portrait');
  await screen.getByRole('tab', 'iOS', { exact: true }).tap();
  await pick('Device', 'iPhone Duo outer');
  await pick('Orientation', 'Landscape');
  await expect(headline).toHaveValue('Duo copy');
  await screen.getByRole('tab', 'Android', { exact: true }).tap();
  await expect(headline).toHaveValue('Tablet copy');
  await expect(orientation).toContainText('Portrait');
  await eventually(async () => {
    await expect([store.state.device, store.state.orientation]).toEqual(['android-7', 'portrait']);
    await expect(store.state.slidesByDevice['android-7'][0].transforms).toEqual(placed);
  });
});

const NEW_DECKS: Record<string, [string, string]> = {
  'visionos': ['Apple Vision Pro', 'A wider\nperspective.'],
  'duo-outer': ['iPhone Duo outer', 'Everything,\none hand.'],
  'duo-outer-landscape': ['iPhone Duo outer', 'Made for the wide view.'],
  'duo-inner': ['iPhone Duo inner', 'Room for\nthe whole view.'],
  'duo-inner-landscape': ['iPhone Duo inner', 'Lead with the two-pane view.'],
  'creative-universal': ['Creative: universal', 'Your app,\nat a glance.'],
  'creative-header': ['Creative: header', 'Your app,\nat a glance.'],
  'creative-search': ['Creative: search', 'Your app,\nat a glance.'],
};

test('legacy v2 projects show the new decks and save only the ones in use', async ({ app, browser, screen }) => {
  const legacy: State = { ...project('iphone', { iphone: [slide('Legacy', 'hero', { transforms: { caption: { x: 10, y: 20, width: 900, height: 400 } } })] }), schemaVersion: 2 };
  const store = await mock(browser, legacy);
  await app.open('/');
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Legacy');
  await screen.getByRole('textbox', 'App name').fill('Legacy migrated');
  await eventually(async () => {
    await expect(store.state.schemaVersion).toBe(3);
    const [kept] = store.state.slidesByDevice.iphone;
    await expect([kept.id, kept.layout, kept.headline, kept.transforms]).toEqual(['Legacy', 'hero', { en: 'Legacy' }, legacy.slidesByDevice.iphone[0].transforms]);
    await expect(Object.keys(store.state.slidesByDevice)).toEqual(['iphone']);
  });
  // Every new deck opens with its starter screens; the file holds the one that is open, then lets it go again.
  const headline = screen.getByRole('textbox', 'Headline');
  for (const [device, [name, copy]] of Object.entries(NEW_DECKS)) {
    await screen.getByRole('combobox', 'Device', { exact: true }).tap();
    await screen.getByRole('option', name, { exact: true }).tap();
    if (device.startsWith('duo-')) {
      await screen.getByRole('combobox', 'Orientation', { exact: true }).tap();
      await screen.getByRole('option', device.endsWith('-landscape') ? 'Landscape' : 'Portrait', { exact: true }).tap();
    }
    await expect(headline).toHaveValue(copy);
    await eventually(async () => {
      await expect(Object.keys(store.state.slidesByDevice).sort()).toEqual([device, 'iphone'].sort());
    });
  }
  // An edited one stays.
  await headline.fill('Ours');
  await screen.getByRole('combobox', 'Device', { exact: true }).tap();
  await screen.getByRole('option', 'iPhone', { exact: true }).tap();
  await expect(headline).toHaveValue('Legacy');
  await eventually(async () => {
    await expect(store.state.device).toBe('iphone');
    await expect(Object.keys(store.state.slidesByDevice).sort()).toEqual(['creative-search', 'iphone']);
    await expect(store.state.slidesByDevice['creative-search'][0].headline).toEqual({ en: 'Ours' });
  });
});

test('universal creative shows safe area guides and placement previews that never export', async ({ app, browser, screen }) => {
  await mock(browser, project('creative-universal', { 'creative-universal': [slide('Brand line', 'split-landscape')] }));
  await app.open('/');
  await expect(browser.locator('main [data-creative-guide]')).toHaveCount(1);
  await expect(screen.getByText('Art safe area', { exact: true })).toBeVisible();
  await expect(browser.locator('[aria-label="Placement previews"] figure')).toHaveCount(2);
  // Only the editable canvas has guides: not the export canvas, thumbnails or previews.
  await expect(await browser.evaluate(() => document.querySelectorAll('[data-creative-guide]').length)).toBe(1);
});

// Issue 41: clearing a label or headline exported the editor hints ("LABEL",
// "Headline goes here") into the PNG. Exported empty copy must match copy that
// renders nothing, while the editable canvas still shows the hints.
test('cleared copy exports empty while the canvas keeps its editing hints', { timeout: 240_000 }, async ({ app, browser, screen }) => {
  const plain = { backdrop: 'solid', span: false, decoration: 'none', shadow: 0, glow: 0, tilt: 0, headlineWeight: 700, headlineScale: 1, headlineCase: 'as-typed', captionAlign: 'auto' };
  // A zero-width space is not :empty, so it renders as genuinely blank copy.
  await mock(browser, project('watchos', {
    watchos: [
      slide('Cleared', 'no-device', { label: {}, headline: {} }),
      slide('Blank', 'no-device', { label: { en: '​' }, headline: { en: '​' } }),
    ],
  }, { scene: plain, connectedCanvas: false }));
  await app.open('/');
  await expect(browser.locator('main [contenteditable="plaintext-only"]').first()).toBeVisible();
  const hint = await browser.evaluate(() => {
    const fields = [...document.querySelectorAll('main [contenteditable="plaintext-only"]')].slice(0, 2);
    return fields.map(el => getComputedStyle(el, '::before').content);
  });
  await expect(hint).toEqual(['"LABEL"', '"Headline goes here"']);

  const download = await browser.waitForDownload(() => screen.getByRole('button', 'Export bundle', { exact: true }).tap(), { timeout: 200_000 });
  const zip = await zipFrom(download);
  const raw = async (name: string) => sharp(await zip.file(name)!.async('nodebuffer')).raw().toBuffer();
  const cleared = await raw('ios/watchos/422x514/en/01-no-device.png');
  const blank = await raw('ios/watchos/422x514/en/02-no-device.png');
  let differing = 0;
  for (let i = 0; i < cleared.length; i++) if (Math.abs(cleared[i] - blank[i]) > 24) differing++;
  await expect(differing).toBeLessThan(cleared.length * 0.001);
});

// On iPhone Duo, "Two devices" is the same phone folded and open: the back
// device is the other display, so it never borrows the front display's capture.
test('duo folded + open pairs the other display and never reuses the front capture', { timeout: 240_000 }, async ({ app, browser, screen }) => {
  // Routes fulfil text only, so the inner-display capture is an SVG of that size.
  const front = '<svg xmlns="http://www.w3.org/2000/svg" width="2853" height="2007"><rect width="2853" height="2007" fill="#4f46e5"/></svg>';
  await browser.route('**/screenshots/duo/front.svg', route => route.fulfill({ body: front, headers: { 'content-type': 'image/svg+xml' } }));
  await mock(browser, project('duo-inner-landscape', {
    'duo-inner-landscape': [slide('Pair', 'two-devices', { screenshot: '/screenshots/duo/front.svg', screenshotSecondary: '' })],
  }));
  await app.open('/');
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Pair');
  await expect(screen.getByRole('combobox', 'Layout')).toContainText('Folded + open');
  await expect(screen.getByText('iPhone Duo outer screenshot', { exact: true })).toBeVisible();
  // The front device shows its capture; only the closed phone waits for one.
  await eventually(async () => {
    await expect(await browser.evaluate(() => [...document.querySelectorAll('main')].map(m => m.textContent!.split('Choose a screenshot in settings').length - 1)[0])).toBe(1);
  });

  await screen.getByRole('button', 'Export bundle', { exact: true }).tap();
  await expect(screen.getByText('Export failed', { exact: true })).toBeVisible();
  await expect(browser.locator('[data-sonner-toast]').first()).toContainText('Add missing screenshots to 1 screen before exporting.');
});

// The two Duo displays differ in shape by only 2.35 %, so an outer capture on the
// inner deck must still be flagged (and letterboxed), whether it is served from a
// URL or saved inline in the project, where its size is only known after decoding.
const outerCapture = '<svg xmlns="http://www.w3.org/2000/svg" width="1398" height="2034"><rect width="1398" height="2034" fill="#0ea5e9"/></svg>';
for (const [how, screenshot] of [
  ['served', '/screenshots/duo/outer.svg'],
  ['inline', `data:image/svg+xml;base64,${Buffer.from(outerCapture).toString('base64')}`],
] as const) {
  test(`an outer-display capture on the inner deck is flagged (${how})`, async ({ app, browser, screen }) => {
    await browser.route('**/screenshots/duo/outer.svg', route => route.fulfill({ body: outerCapture, headers: { 'content-type': 'image/svg+xml' } }));
    await mock(browser, project('duo-inner', { 'duo-inner': [slide('Wrong display', 'hero', { screenshot })] }));
    await app.open('/');
    await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Wrong display');
    await expect(screen.getByText(/isn't 2007 × 2853/)).toBeVisible();
    // Letterboxed, never cropped.
    await eventually(async () => {
      const fits = await browser.evaluate(() => [...document.querySelectorAll('main img')].map(i => getComputedStyle(i).objectFit));
      await expect(fits).toContain('contain');
    });
  });
}
