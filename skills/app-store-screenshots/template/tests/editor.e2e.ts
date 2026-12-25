import { test } from '@e2e-dev/web';
import type { Browser } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';

const slide = (id: string) => ({ id, layout: 'no-device', screenshot: '', label: { en: 'FEATURE' }, headline: { en: id } });
const fixture = (device = 'watchos', extra = {}) => ({ schemaVersion: 2, appName: 'Tester Army', themeId: 'clean-light', connectedCanvas: true, locales: ['en', 'de', 'ar'], locale: 'en', device, orientation: 'portrait', slidesByDevice: { [device]: [slide('First'), slide('Second')] }, ...extra });
async function mock(browser: Browser, state = fixture()) {
  await browser.route('**/api/project', async route => {
    if (route.request.method === 'POST') state = JSON.parse(route.request.postData!);
    await route.fulfill({ json: { ok: true, state }, headers: { etag: '"mock"' } });
  });
}

for (const device of ['iphone', 'ipad', 'duo-outer', 'duo-outer-landscape', 'duo-inner', 'duo-inner-landscape', 'tvos', 'visionos', 'watchos', 'carplay', 'mac', 'android', 'android-7', 'android-10', 'feature-graphic', 'creative-universal', 'creative-header', 'creative-search']) {
  test(`${device} opens and edits its own deck`, async ({ app, browser, screen }) => {
    await mock(browser, fixture(device));
    await app.open('/');
    const headline = screen.getByRole('textbox', device === 'feature-graphic' ? 'Tagline' : 'Headline');
    await expect(headline).toHaveValue('First');
    await headline.fill(`Edited ${device}`);
    await screen.getByRole('button', 'Add screen').tap();
    await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(3);
    await browser.locator('button[aria-label="Undo"]').tap();
    await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(2);
    await expect(headline).toHaveValue(`Edited ${device}`);
  });
}

test('create duplicate delete and undo preserve selection and copy', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  await screen.getByRole('button', 'Duplicate screen 1').tap();
  await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(3);
  await screen.getByRole('textbox', 'Headline').fill('Copy edited');
  await screen.getByRole('button', 'Delete screen 2').tap();
  await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(2);
  await browser.locator('button[aria-label="Undo"]').tap();
  await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(3);
  await screen.getByRole('button', /Screen 2 ·/).tap();
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Copy edited');
});

test('locale edits stay independent and Arabic canvas has RTL direction', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  await screen.getByRole('combobox', 'Locale').tap();
  await screen.getByRole('option', /^DE\b/).tap();
  await screen.getByRole('textbox', 'Headline').fill('Deutsch');
  await screen.getByRole('combobox', 'Locale').tap();
  await screen.getByRole('option', /^AR\b/).tap();
  await screen.getByRole('textbox', 'Headline').fill('مرحبا بالعالم');
  await expect(browser.locator('main [contenteditable="plaintext-only"]').nth(1)).toContainText('مرحبا بالعالم');
  await expect(await browser.evaluate(() => getComputedStyle(document.querySelectorAll('main [contenteditable="plaintext-only"]')[1]).direction)).toBe('rtl');
  await screen.getByRole('combobox', 'Locale').tap();
  await screen.getByRole('option', /^EN\b/).tap();
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('First');
});

test('platform tabs remember the last device and its copy', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  await screen.getByRole('tab', 'Android', { exact: true }).tap();
  await screen.getByRole('textbox', 'Headline').fill('Android copy');
  await screen.getByRole('tab', 'iOS', { exact: true }).tap();
  await expect(screen.getByRole('combobox', 'Device')).toContainText('Watch');
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('First');
  await screen.getByRole('tab', 'Android', { exact: true }).tap();
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Android copy');
});

test('connected mode toggles and survives undo and redo', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  await screen.getByRole('button', 'Connected', { exact: true }).tap();
  await expect(screen.getByRole('button', 'Isolated', { exact: true })).toHaveAttribute('aria-pressed', 'false');
  await browser.locator('button[aria-label="Undo"]').tap();
  await expect(screen.getByRole('button', 'Connected', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  await screen.getByRole('button', 'Redo').tap();
  await expect(screen.getByRole('button', 'Isolated', { exact: true })).toBeVisible();
  await screen.getByRole('button', 'More', { exact: true }).tap();
  await screen.getByRole('menuitem', 'Reset screens…', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toBeVisible();
  await screen.getByRole('button', 'Cancel', { exact: true }).tap();
  await expect(screen.getByRole('dialog')).toHaveCount(0);
  await expect(screen.getByRole('button', 'Isolated', { exact: true })).toBeVisible();
  await expect(screen.getByRole('button', /^Delete screen/)).toHaveCount(2);
});

test('copy ideas inserts an editable headline formula', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  await screen.getByRole('button', 'Copy ideas').tap();
  const item = screen.getByRole('menuitem').first();
  await item.tap();
  await expect(screen.getByRole('textbox', 'Headline')).toBeVisible();
  const value = await screen.getByRole('textbox', 'Headline').inputValue();
  await expect(value).toContain('[');
  await screen.getByRole('textbox', 'Headline').fill('Final copy');
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('Final copy');
});

// The capture e2e-army/server.cjs puts in the editor's disposable copy, so it can be replaced on disk under the same name.
const RECAPTURED = '/screenshots/e2e/recaptured.png';
const [OLD, NEW] = [[255, 0, 255], [0, 255, 0]];
async function withCapture(app: { baseUrl: string }, run: (overwrite: (rgb: number[]) => Promise<string>) => Promise<void>) {
  const file = path.join(await readFile(`.e2e/workspace-${new URL(app.baseUrl).port}`, 'utf8'), 'public', RECAPTURED);
  const original = await readFile(file);
  try {
    await run(async ([r, g, b]) => {
      const bytes = await sharp({ create: { width: 422, height: 514, channels: 3, background: { r, g, b } } }).png().toBuffer();
      await writeFile(file, bytes);
      return `main img[src="data:image/png;base64,${bytes.toString('base64')}"]`;
    });
  } finally { await writeFile(file, original); }
}
const recapturedDeck = () => fixture('watchos', { locales: ['en'], slidesByDevice: { watchos: [{ ...slide('Recaptured'), layout: 'hero', screenshot: RECAPTURED }] } });

test('a capture overwritten on disk is exported without a reload', async ({ app, browser, screen }) => {
  await withCapture(app, async overwrite => {
    const shown = await overwrite(OLD);
    await mock(browser, recapturedDeck()); await app.open('/');
    await expect(browser.locator(shown).first()).toBeVisible();
    await overwrite(NEW);
    const download = await browser.waitForDownload(() => screen.getByRole('button', 'Export bundle', { exact: true }).tap(), { timeout: 100_000 });
    const zip = await JSZip.loadAsync(await readFile(download.absolutePath));
    const pngs = Object.values(zip.files).filter(file => file.name.endsWith('.png'));
    await expect(pngs).toHaveLength(6);
    for (const file of pngs) {
      const pixels = await sharp(await file.async('nodebuffer')).resize(64, 64).raw().toBuffer();
      const painted = (rgb: number[]) => pixels.some((_, i) => i % 3 === 0 && rgb.every((value, channel) => Math.abs(pixels[i + channel] - value) < 25));
      await expect([painted(OLD), painted(NEW)]).toEqual([false, true]);
    }
  });
});

test('a capture overwritten on disk shows on the canvas when the window regains focus', async ({ app, browser }) => {
  await withCapture(app, async overwrite => {
    const before = await overwrite(OLD);
    await mock(browser, recapturedDeck()); await app.open('/');
    await expect(browser.locator(before).first()).toBeVisible();
    const after = await overwrite(NEW);
    await browser.evaluate(() => { window.dispatchEvent(new Event('focus')); return true; });
    await expect(browser.locator(after).first()).toBeVisible();
    await expect(browser.locator(before)).toHaveCount(0);
  });
});

test('real disk autosave reload and cache preserve edits', async ({ app, browser, screen }) => {
  const endpoint = new URL('/api/project', app.baseUrl);
  const original = (await (await fetch(endpoint)).json()).state;
  try {
    await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fixture()) });
    await app.open('/'); await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('First');
    const saved = browser.waitForResponse('**/api/project');
    await screen.getByRole('textbox', 'App name').fill('Persisted army');
    await expect((await saved).status).toBe(200);
    // The editor still counts the edit as unsaved until it has read the response, and would ask before leaving.
    await expect(browser.locator('[title^="Project saved"]')).toBeVisible();
    await browser.reload(); await expect(screen.getByRole('textbox', 'App name')).toHaveValue('Persisted army');
    await expect((await (await fetch(endpoint)).json()).state.appName).toBe('Persisted army');
    await expect(await browser.evaluate(() => Object.keys(localStorage).length > 0)).toBe(true);
  } finally { await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(original) }); }
});

test('keyboard screen reorder keeps the selected screen and has a separate undo step', async ({ app, browser, screen }) => {
  await mock(browser); await app.open('/');
  const handle = screen.getByRole('button', 'Reorder screen 1 (press space, then arrow keys)', { exact: true });
  await handle.press('Space');
  await expect(handle).toHaveAttribute('aria-pressed', 'true');
  await expect(screen.getByRole('status')).toContainText(/First was (picked up|moved over droppable area First)/);
  // dnd-kit starts listening for arrow keys a tick after it announces the pick-up.
  await new Promise(resolve => setTimeout(resolve, 150));
  await browser.keyboard.press('ArrowDown');
  await expect(screen.getByRole('status')).toContainText('over droppable area Second');
  await browser.keyboard.press('Space');
  await expect(screen.getByRole('button', /Screen 1 ·.*Second/)).toBeVisible();
  await expect(screen.getByRole('textbox', 'Headline')).toHaveValue('First');
  await browser.locator('button[aria-label="Undo"]').tap();
  await expect(screen.getByRole('button', /Screen 1 ·.*First/)).toBeVisible();
});
