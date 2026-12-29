// Interaction-focused Chrome bug bash. Uses disposable, mocked project state.
// PLAYWRIGHT_MODULE=/path/to/playwright node scripts/ui-bug-bash.cjs http://localhost:3098
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = (process.argv[2] || 'http://localhost:3098').replace(/\/$/, '');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { afterSave } = require('./project-save.cjs');
const watchSave = (page, matches, action) =>
  afterSave(page, (state) => matches(state.slidesByDevice.watchos), action);
const transformSave = (page, matches, action) =>
  watchSave(page, (deck) => {
    const transform = deck[0].imageElements?.[0]?.transform;
    return transform && matches(transform);
  }, action);
const slide = (id, extra = {}) => ({
  id,
  layout: 'no-device',
  label: { en: 'LABEL' },
  headline: { en: id },
  screenshot: '',
  ...extra,
});
const rect = { x: 100, y: 200, width: 160, height: 90, zIndex: 6 };
const fixture = (extra = {}) => ({
  schemaVersion: 2,
  appName: 'UI bug bash',
  themeId: 'clean-light',
  connectedCanvas: true,
  device: 'watchos',
  orientation: 'portrait',
  locale: 'en',
  locales: ['en', 'de'],
  slidesByDevice: {
    watchos: [slide('First'), slide('Second'), slide('Third')],
    android: [slide('Android')],
    iphone: [slide('iPhone')],
  },
  ...extra,
});
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  let passed = 0,
    failures = 0;
  // `init` runs in the page before the editor's own scripts.
  async function open(state = fixture(), viewport = { width: 1600, height: 1000 }, { init, clock, saveDelay = 0, context, ...options } = {}) {
    const page = context ? await context.newPage() : await browser.newPage({ viewport, ...options });
    if (clock) await page.clock.install();
    let latest = structuredClone(state);
    page.on('pageerror', (error) => errors.push(error.message));
    if (init) await page.addInitScript(init);
    await page.route('**/api/project', async (route) => {
      if (route.request().method() === 'POST') {
        if (saveDelay) await pause(saveDelay);
        latest = route.request().postDataJSON();
      }
      await route.fulfill({ json: { ok: true, state: latest } });
    });
    await page.goto(baseURL);
    await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
    return { page, latest: () => latest };
  }
  const selected = require('./check-shard.cjs')(process.env.BUG_BASH_SHARD);
  async function check(name, run) {
    if (!selected()) return;
    if (process.env.BUG_BASH_FILTER && !name.includes(process.env.BUG_BASH_FILTER)) return;
    try {
      await run();
      passed++;
      console.log('PASS', name);
    } catch (error) {
      failures++;
      console.error('FAIL', name, error.message);
    }
  }
  try {
    await check('Android keeps a tall iPhone capture intact and clear of two-line copy', async () => {
      const image = await require('sharp')({
        create: { width: 1206, height: 2622, channels: 3, background: '#2678ed' },
      })
        .png()
        .toBuffer();
      const screenshot = 'data:image/png;base64,' + image.toString('base64');
      const slides = ['hero', 'device-bottom', 'two-devices', 'device-top'].map((layout) =>
        slide(layout, { layout, screenshot, headline: { en: 'Every mile\ncounts.' } }),
      );
      const { page } = await open(fixture({ device: 'android', slidesByDevice: { android: slides } }));
      const boxes = await page.locator('main .rnd-editable').evaluateAll((nodes) =>
        nodes.map((node) => {
          const img = node.querySelector('img');
          const rect = (
            img ? node : node.querySelector('[data-placeholder="Headline goes here"]')
          ).getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom, fit: img && getComputedStyle(img).objectFit };
        }),
      );
      for (const [frame, caption] of [
        [0, 1],
        [2, 3],
        [4, 6],
        [5, 6],
        [7, 8],
      ]) {
        assert.equal(boxes[frame].fit, 'contain');
        assert.ok(
          boxes[frame].top > boxes[caption].bottom + 6 || boxes[frame].bottom + 6 < boxes[caption].top,
          JSON.stringify(boxes),
        );
      }
      await page.close();
    });
    await check('Escape cancels a draft text size without changing the canvas', async () => {
      const { page, latest } = await open(
        fixture({
          slidesByDevice: {
            watchos: [
              slide('Text', { textElements: [{ id: 't', text: { en: 'Overlay' }, fontSize: 26, transform: rect }] }),
            ],
          },
        }), undefined, { clock: true },
      );
      await page.locator('main [contenteditable=plaintext-only]').last().focus();
      const input = page.getByRole('spinbutton', { name: 'Text size in pixels', exact: true });
      await input.fill('100');
      await input.press('Escape');
      await page.clock.runFor(1000);
      assert.equal(latest().slidesByDevice.watchos[0].textElements[0].fontSize, 26);
      await page.close();
    });
    await check('typing on the canvas keeps the case of copy that is shown in capitals', async () => {
      const { page, latest } = await open(fixture({ scene: { headlineCase: 'upper' } }));
      const label = page.getByRole('textbox', { name: 'Label, screen 1', exact: true });
      const headline = page.getByRole('textbox', { name: 'Headline, screen 1', exact: true });
      for (const [field, text] of [[label, 'New in June'], [headline, 'Track runs']]) {
        await field.click();
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.type(text);
        assert.equal(await field.evaluate((el) => getComputedStyle(el).textTransform), 'uppercase', 'still shown in capitals');
      }
      await pause(900);
      const [first] = latest().slidesByDevice[latest().device];
      assert.equal(first.label.en, 'New in June');
      assert.equal(first.headline.en, 'Track runs');
      await page.close();
    });
    await check('exploring layouts keeps the chosen secondary screenshot', async () => {
      const { page, latest } = await open(
        fixture({
          slidesByDevice: {
            watchos: [
              slide('Pair', { layout: 'two-devices', screenshot: '/front.png', screenshotSecondary: '/back.png' }),
            ],
          },
        }),
      );
      const layout = page.locator('aside').last().getByRole('combobox').first();
      await layout.click();
      await page.getByRole('option', { name: 'Hero', exact: true }).click();
      await layout.click();
      await watchSave(page, deck => deck[0].layout === 'two-devices', () => page.getByRole('option', { name: 'Two devices', exact: true }).click());
      assert.equal(latest().slidesByDevice.watchos[0].screenshotSecondary, '/back.png');
      await page.close();
    });
    await check(
      'device removal promotes the back layer, protects text input and undoes one edit at a time',
      async () => {
        const pair = slide('Pair', {
          layout: 'two-devices',
          screenshot: '/front.png',
          screenshotSecondary: '/back.png',
          transforms: { deviceSecondary: rect },
          callout: { focusX: 0.5, focusY: 0.5, zoom: 2, shape: 'circle' },
        });
        const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [pair] } }));
        const button = (name) => page.getByRole('button', { name, exact: true });
        const state = () => latest().slidesByDevice.watchos[0];
        await watchSave(page, deck => deck[0].screenshot === '/back.png', () => button('Remove front device').click());
        assert.equal(state().screenshot, '/back.png');
        assert.equal(state().callout, undefined);
        assert.deepEqual(state().transforms.device, rect);
        assert.equal(state().transforms.deviceSecondary, undefined);
        await button('Delete selected element').waitFor({ state: 'hidden' });
        await page.locator('main .rnd-editable').first().getByRole('button', { name: 'Rotate element' }).focus();
        const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
        await headline.fill('Edit!');
        await headline.press('Backspace');
        assert.equal(await headline.inputValue(), 'Edit');
        await page.locator('main .rnd-editable').first().getByRole('button', { name: 'Rotate element' }).focus();
        await page.keyboard.press('Delete');
        await button('Add device').waitFor();
        await button('Undo').click();
        await button('Remove device').waitFor();
        assert.equal(await headline.inputValue(), 'Edit');
        await page.locator('main .rnd-editable').first().getByRole('button', { name: 'Rotate element' }).focus();
        await button('Delete selected element').click();
        await button('Add device').click();
        await button('Add second device').click();
        await button('Remove back device').click();
        await button('Remove device').waitFor();
        await page.close();
      },
    );
    await check('Duo removal retains the other display in its own frame', async () => {
      const device = 'duo-outer';
      const pair = slide('Pair', {
        layout: 'two-devices',
        screenshot: '/outer.png',
        screenshotSecondary: '/inner.png',
      });
      const { page, latest } = await open(fixture({ device, slidesByDevice: { [device]: [pair] } }));
      await afterSave(page, p => p.slidesByDevice[device][0].layout === 'no-device', () => page.getByRole('button', { name: 'Remove front device' }).click());
      const kept = latest().slidesByDevice[device][0];
      assert.equal(kept.layout, 'no-device');
      assert.ok(kept.transforms.deviceSecondary);
      assert.equal(kept.screenshotSecondary, '/inner.png');
      await page.getByRole('button', { name: 'Remove back device' }).click();
      await page.getByRole('button', { name: 'Add device', exact: true }).waitFor();
      await page.close();
    });
    await check('connected thumbnails center their own headline even with tilted devices', async () => {
      const slides = ['First', 'Second', 'Third'].map((id) => slide(id, { layout: 'hero' }));
      const { page } = await open(fixture({ device: 'ipad', scene: { tilt: 19 }, slidesByDevice: { ipad: slides } }));
      for (let i = 0; i < slides.length; i++) {
        const tile = page
          .getByRole('button', { name: new RegExp('^Screen ' + (i + 1)) })
          .locator('div[aria-hidden]')
          .first();
        assert.equal(await tile.locator('[data-scene-art]').count(), 1, 'only the visible background is drawn');
        const offset = await tile.evaluate((node, text) => {
          const item = [...node.querySelectorAll('[contenteditable]')].find((el) => el.textContent === text);
          const a = node.getBoundingClientRect(),
            b = item.getBoundingClientRect();
          return Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
        }, slides[i].id);
        assert.ok(offset < 2, 'thumbnail ' + i + ' offset ' + offset);
      }
      await page.close();
    });
    await check('undoing a deck edit keeps the saved Style Lab library', async () => {
      const { page } = await open();
      await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Edited');
      await page.getByRole('button', { name: /Style Lab/ }).click();
      await page.getByTestId('style-lab-looks').getByRole('button', { name: /^Save / }).first().click();
      await page.getByRole('heading', { name: 'Saved looks' }).waitFor();
      await page.keyboard.press('Escape');
      await afterSave(page, p => p.savedLooks?.length === 1 && p.slidesByDevice.watchos[0].headline.en === 'First',
        () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      await page.close();
    });
    await check('history reveals the edited screen after navigation and restores a deleted screen', async () => {
      const { page } = await open();
      const screen = (n) => page.getByRole('button', { name: new RegExp('^Screen ' + n + ' ·') });
      const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
      const first = () => screen(1).click();
      const checkThird = async (copy) => {
        assert.equal(await screen(3).getAttribute('aria-current'), 'true');
        assert.equal(await headline.inputValue(), copy);
        await page.waitForFunction(() => {
          const field = document.querySelector('main [aria-label="Headline, screen 3"]').getBoundingClientRect();
          const stage = document.querySelector('main').getBoundingClientRect();
          return field.left >= stage.left && field.right <= stage.right;
        }, null, { timeout: 3000 });
      };
      await screen(3).click();
      await headline.fill('Third edited');
      await first();
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await checkThird('Third');
      await first();
      await page.keyboard.press('ControlOrMeta+Shift+z');
      await checkThird('Third edited');
      await page.getByRole('button', { name: 'Delete screen 3', exact: true }).click();
      await first();
      await page.keyboard.press('ControlOrMeta+z');
      await checkThird('Third edited');
      // Duplicating a different screen must not replace the original selection on Undo.
      await page.getByRole('button', { name: 'Duplicate screen 1', exact: true }).click();
      assert.equal(await screen(2).getAttribute('aria-current'), 'true');
      await page.keyboard.press('ControlOrMeta+z');
      await checkThird('Third edited');
      await page.close();
    });
    await check('keyboard reordering preserves selection, content, and undo', async () => {
      const { page, latest } = await open();
      await page.getByRole('button', { name: /^Screen 2/ }).click();
      const handle = page.getByRole('button', { name: /^Reorder screen 2/ });
      await handle.focus();
      await page.keyboard.press('Space');
      await pause(100);
      await page.keyboard.press('ArrowUp');
      await page.getByRole('status').filter({ hasText: 'over droppable area First' }).waitFor();
      await watchSave(page, deck => deck[0].id === 'Second', () => page.keyboard.press('Space'));
      assert.deepEqual(
        latest().slidesByDevice.watchos.map((s) => s.id),
        ['Second', 'First', 'Third'],
      );
      assert.equal(await page.locator('textarea').first().inputValue(), 'Second');
      await watchSave(page, deck => deck[0].id === 'First', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.deepEqual(
        latest().slidesByDevice.watchos.map((s) => s.id),
        ['First', 'Second', 'Third'],
      );
      await page.close();
    });
    await check('deleting the final slide exposes a usable empty state and can be undone', async () => {
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [slide('Only')] } }));
      await page.getByRole('button', { name: 'Delete screen 1', exact: true }).click();
      await page.getByText('No screens yet', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      await page.getByText('No screens to export', { exact: true }).waitFor();
      assert.equal(await page.locator('[inert]').count(), 0);
      await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
      assert.equal(await page.locator('textarea').first().inputValue(), 'Only');
      await page.getByRole('button', { name: 'Delete screen 1', exact: true }).click();
      await pause(600);
      await watchSave(page, deck => deck.length === 1 && deck[0].id !== 'Only', () => page.getByRole('button', { name: 'Add screen', exact: true }).click());
      assert.equal(latest().slidesByDevice.watchos.length, 1);
      assert.notEqual(latest().slidesByDevice.watchos[0].id, 'Only');
      await page.close();
    });
    await check('custom background drafts, typography reset, and locale edits stay independent', async () => {
      const { page, latest } = await open();
      const inspector = page.locator('aside').last();
      await inspector.getByRole('combobox').nth(1).click();
      await page.getByRole('option', { name: 'Custom color', exact: true }).click();
      const hex = page.getByRole('textbox', { name: 'Custom background hex color', exact: true });
      await hex.fill('#123456');
      await page.locator('textarea').first().click();
      await hex.fill('#12');
      await page.locator('textarea').first().click();
      assert.equal(await hex.inputValue(), '#123456');
      const slider = page.getByRole('slider', { name: 'Headline size', exact: true });
      await slider.fill('150');
      await page.getByRole('button', { name: 'Reset headline to 100%', exact: true }).click();
      assert.equal(await slider.inputValue(), '100');
      await page.getByRole('combobox', { name: 'Locale', exact: true }).click();
      await page.getByRole('option', { name: /^DE\b/ }).click();
      await watchSave(page, deck => deck[0].headline.de === 'Deutsch', () => page.locator('textarea').first().fill('Deutsch'));
      assert.deepEqual(latest().slidesByDevice.watchos[0].headline, { en: 'First', de: 'Deutsch' });
      assert.equal(latest().slidesByDevice.watchos[0].backgroundColor, '#123456');
      assert.equal(latest().slidesByDevice.watchos[0].typography, undefined);
      await page.close();
    });
    await check('canvas gestures ignore click jitter and undo one paused rotation at a time', async () => {
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [slide('Canvas')] } }));
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Image', exact: true }).click());
      const selected = page.locator('main .rnd-selected');
      const box = await selected.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      const images = () => latest().slidesByDevice.watchos[0].imageElements || [];
      const original = images()[0].transform;
      // A one-pixel wobble, a real drag snapped back to centre, and a handle click.
      for (const dx of [1, 4]) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y);
        await page.mouse.up();
      }
      await selected.locator('div[style*="cursor: se-resize"]').click();
      await pause(750);
      assert.deepEqual(images()[0].transform, original);
      const grip = await selected.locator('.rnd-rotate-handle').boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + 50, grip.y + 40, { steps: 4 });
      await pause(800);
      assert.deepEqual(images()[0].transform, original, 'no partial rotation saved while holding');
      await page.mouse.move(grip.x + 60, grip.y + 95, { steps: 4 });
      await transformSave(page, t => t.rotation !== original.rotation, () => page.mouse.up());
      assert.notEqual(images()[0].transform.rotation, original.rotation);
      await transformSave(page, t => t.rotation === original.rotation, () => undo.click());
      assert.deepEqual(images()[0].transform, original);
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 0, () => undo.click());
      assert.equal(images().length, 0, 'no extra undo steps before the turn');
      await page.close();
    });
    await check('align to screen uses the visible screen and undoes each move once', async () => {
      const logo = { id: 'logo', src: '', transform: { ...rect, x: 422 + 72, y: 100 } };
      const slides = [slide('First', { imageElements: [logo] }), slide('Second')];
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: slides } }));
      const button = (name) => page.getByRole('button', { name, exact: true });
      const undo = button('Undo');
      await page.locator('main .rnd-editable').filter({ hasText: 'Pick an image' }).click();
      const controls = page.getByRole('group', { name: 'Align to screen' });
      assert.equal(await controls.getByRole('button').count(), 6);
      await button('Center horizontally on screen').click();
      await transformSave(page, t => t.y === 424, () => button('Align bottom edge to screen').click());
      await button('Align bottom edge to screen').click();
      const saved = () => latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.deepEqual(saved(), { ...rect, x: 422 + 131, y: 424 });
      await transformSave(page, t => t.y === 100, () => undo.click());
      assert.deepEqual(saved(), { ...logo.transform, x: 422 + 131 });
      await transformSave(page, t => t.x === logo.transform.x, () => undo.click());
      assert.deepEqual(saved(), logo.transform);
      assert.ok(await undo.isDisabled());
      await page.close();
    });
    await check('canvas layer shortcuts step, jump, undo individually and leave text fields alone', async () => {
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [slide('Layers', { layout: 'hero' })] } }));
      await page.getByRole('button', { name: 'Image', exact: true }).click();
      const layer = () => page.locator('main .rnd-selected').evaluate((node) => Number(node.style.zIndex));
      await page.keyboard.press('ControlOrMeta+BracketLeft');
      assert.equal(await layer(), 2);
      await page.keyboard.press('ControlOrMeta+Alt+BracketLeft');
      assert.equal(await layer(), 1);
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await layer(), 2);
      await page.keyboard.press('ControlOrMeta+BracketRight');
      assert.equal(await layer(), 3);
      await page.keyboard.press('ControlOrMeta+Alt+BracketLeft');
      await transformSave(page, t => t.zIndex === 3, () => page.keyboard.press('ControlOrMeta+Alt+BracketRight'));
      assert.equal(await layer(), 3);
      await page.getByRole('textbox', { name: 'Headline', exact: true }).dispatchEvent('keydown', {
        code: 'BracketLeft', key: '[', ctrlKey: true, bubbles: true,
      });
      assert.equal(await layer(), 3);
      const saved = latest().slidesByDevice.watchos[0];
      assert.equal(saved.imageElements[0].transform.zIndex, 3);
      assert.equal(saved.transforms, undefined);
      await page.close();
    });
    await check('canvas text drags by its letters, then clicks and selects text in place', async () => {
      const overlay = { id: 'badge', text: { en: 'Badge' }, transform: { ...rect, y: 370 }, fontSize: 26 };
      const { page, latest } = await open(fixture({ slidesByDevice: {
        watchos: [slide('Headline', { textElements: [overlay] })],
      } }));
      const field = (name) => page.locator('main').getByRole('textbox', { name: new RegExp('^' + name + '(,|$)') });
      const point = (locator, index) => locator.evaluate((el, i) => {
        const range = document.createRange();
        range.setStart(el.firstChild, i);
        range.collapse(true);
        const box = range.getBoundingClientRect();
        return { x: box.x, y: box.y + box.height / 2 };
      }, index);
      const drag = async (a, b) => {
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, { steps: 8 });
        await page.mouse.up();
      };
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      for (const name of ['Headline', 'Label', 'Text']) {
        const text = field(name);
        const start = await point(text, 2);
        if (name === 'Text') await page.keyboard.down('Alt');
        await watchSave(page, deck => name === 'Text' ? deck[0].textElements[0].transform.y < 370 : !!deck[0].transforms?.caption, () => drag(start, { x: start.x + 32, y: start.y - 35 }));
        if (name === 'Text') await page.keyboard.up('Alt');
        const at = await point(text, 2);
        assert.ok(Math.abs(at.x - start.x - 32) < 1.5 && Math.abs(at.y - start.y + 35) < 1.5, name + ' moved');
        assert.equal(await page.evaluate(() => document.activeElement.isContentEditable), false);
        assert.equal(await page.evaluate(() => getSelection().toString()), '');
        const saved = latest().slidesByDevice.watchos[0];
        assert.equal(saved.headline.en, 'Headline');
        assert.equal(saved.textElements[0].text.en, 'Badge');
        if (name === 'Text') assert.ok(saved.textElements[0].transform.y < 370);
        else assert.ok(saved.transforms.caption);
        await page.keyboard.press('ControlOrMeta+z');
        assert.equal(await undo.isDisabled(), true);
        assert.ok(Math.abs((await point(text, 2)).x - start.x) < 0.1);
      }
      const headline = field('Headline');
      const caret = await point(headline, 3);
      assert.equal(await headline.evaluate((el) => getComputedStyle(el).cursor), 'move');
      await drag(caret, { x: caret.x + 1, y: caret.y });
      await pause(80);
      assert.ok(await headline.evaluate((el) => el === document.activeElement));
      assert.equal(await headline.evaluate((el) => getComputedStyle(el).cursor), 'text');
      assert.equal(await page.evaluate(() => getSelection().anchorOffset), 3);
      await drag(await point(headline, 1), await point(headline, 5));
      assert.equal(await page.evaluate(() => getSelection().toString()), 'eadl');
      assert.equal(await undo.isDisabled(), true);
      await page.keyboard.type('!');
      assert.equal(await headline.textContent(), 'H!ine');
      await page.keyboard.press('Escape');
      const badge = field('Text');
      const word = await point(badge, 3);
      await page.mouse.dblclick(word.x, word.y);
      await pause(100);
      assert.equal(await page.evaluate(() => getSelection().toString()), 'Badge');
      await page.close();
    });
    await check('drag guides align layer edges before release, across screens and in one undo', async () => {
      for (const connectedCanvas of [false, true]) {
        const logo = { id: 'logo', src: '', transform: { ...rect, x: 259, y: 390, width: 80, height: 54 } };
        const title = { id: 'title', text: { en: 'Align here' }, transform: { ...rect, x: 85.25, y: 65.5, width: 110, height: 68 } };
        const first = slide('First', { imageElements: [logo], textElements: connectedCanvas ? [] : [title] });
        const slides = connectedCanvas ? [first, slide('Next', { textElements: [title] })] : [first];
        const { page, latest } = await open(fixture({ connectedCanvas, slidesByDevice: { watchos: slides } }));
        const layer = page.locator('main .rnd-editable').filter({ hasText: 'Pick an image' });
        const peer = await page.locator('main .rnd-editable').filter({ hasText: 'Align here' }).boundingBox();
        const start = await layer.boundingBox();
        await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
        await page.mouse.down();
        const x = peer.x + start.width / 2, y = peer.y + peer.height + start.height / 2;
        await page.keyboard.down('Alt');
        await page.mouse.move(x + 4, y + 4, { steps: 9 });
        assert.equal(await page.locator('[data-snap-guide]').count(), 0);
        await page.keyboard.up('Alt');
        await page.mouse.move(x + 3, y + 3);
        await page.locator('[data-snap-guide="x"]').waitFor({ timeout: 1500 });
        assert.equal(await page.locator('[data-snap-guide="y"]').count(), 1);
        const preview = await layer.boundingBox();
        assert.ok(Math.abs(preview.x - peer.x) < 0.1 && Math.abs(preview.y - peer.y - peer.height) < 0.1);
        await transformSave(page, t => t.x === title.transform.x + (connectedCanvas ? 422 : 0), () => page.mouse.up());
        assert.equal(await page.locator('[data-snap-guide]').count(), 0);
        const saved = latest().slidesByDevice.watchos[0].imageElements[0].transform;
        assert.equal(saved.x, title.transform.x + (connectedCanvas ? 422 : 0));
        assert.equal(saved.y, title.transform.y + title.transform.height);
        await transformSave(page, t => t.x === logo.transform.x, () => page.keyboard.press('ControlOrMeta+z'));
        assert.deepEqual(latest().slidesByDevice.watchos[0].imageElements[0].transform, logo.transform);
        await page.close();
      }
    });
    await check('Shift locks a canvas drag to one axis without snapping the other', async () => {
      // Two pixels off the middle, close enough to snap on an unconstrained drag.
      const logo = { id: 'logo', src: '', transform: { ...rect, x: 133 } };
      const { page, latest } = await open(fixture({ slidesByDevice: {
        watchos: [slide('Axes', { imageElements: [logo] })],
      } }));
      const target = page.locator('main .rnd-editable').filter({ hasText: 'Pick an image' });
      const box = await target.boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await page.mouse.move(cx, cy);
      await page.keyboard.down('Shift');
      await page.mouse.down();
      await page.mouse.move(cx + 3, cy + 42, { steps: 5 });
      await page.mouse.move(cx + 65, cy + 48, { steps: 5 });
      assert.ok(Math.abs((await target.boundingBox()).x - box.x) < 1, 'preview stays on the vertical axis');
      assert.equal(await page.locator('[data-snap-guide="x"]').count(), 0);
      await transformSave(page, t => t.y > rect.y, () => page.mouse.up());
      await page.keyboard.up('Shift');
      const at = () => latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.equal(at().x, 133);
      assert.ok(at().y > rect.y);
      const moved = at();
      await page.keyboard.down('Shift');
      await page.mouse.move(cx, cy + 48);
      await page.mouse.down();
      await page.mouse.move(cx - 45, cy + 54, { steps: 5 });
      await transformSave(page, t => t.x < moved.x, () => page.mouse.up());
      await page.keyboard.up('Shift');
      assert.equal(at().y, moved.y);
      assert.ok(at().x < moved.x);
      await page.close();
    });
    await check('Shift preserves the original aspect ratio and releases during a resize', async () => {
      const logo = { id: 'logo', src: '', transform: rect };
      const { page, latest } = await open(fixture({ slidesByDevice: {
        watchos: [slide('Resize', { imageElements: [logo] })],
      } }));
      await page.locator('main .rnd-editable').filter({ hasText: 'Pick an image' }).click();
      const selected = page.locator('main .rnd-selected');
      const start = async () => {
        const handle = await selected.locator('div[style*="cursor: se-resize"]').boundingBox();
        const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        return { x, y };
      };
      const at = () => latest().slidesByDevice.watchos[0].imageElements[0].transform;
      const ratioError = (box) => Math.abs(box.width / box.height / (rect.width / rect.height) - 1);
      await page.keyboard.down('Shift');
      const first = await start();
      await page.mouse.move(first.x + 15, first.y + 27, { steps: 6 });
      assert.ok(ratioError(await selected.boundingBox()) < 0.01);
      await transformSave(page, t => t.width > rect.width, () => page.mouse.up());
      await page.keyboard.up('Shift');
      assert.ok(at().width > rect.width && ratioError(at()) < 0.01);
      const second = await start();
      await page.keyboard.down('Shift');
      await page.mouse.move(second.x + 44, second.y + 4, { steps: 5 });
      assert.ok(ratioError(await selected.boundingBox()) < 0.01);
      await page.keyboard.up('Shift');
      await page.mouse.move(second.x + 55, second.y + 5, { steps: 5 });
      await transformSave(page, t => ratioError(t) > 0.05, () => page.mouse.up());
      assert.ok(ratioError(at()) > 0.05);
      await page.close();
    });
    await check('canvas drag, resize, rotation, layer controls, delete, and undo persist', async () => {
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [slide('Canvas')] } }));
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Image', exact: true }).click());
      const selected = page.locator('main .rnd-selected');
      const before = { ...latest().slidesByDevice.watchos[0].imageElements[0].transform };
      const box = await selected.boundingBox();
      const scale = box.width / before.width;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 8 });
      await transformSave(page, t => t.x !== before.x, () => page.mouse.up());
      const moved = latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.ok(Math.abs(moved.x - before.x - 40 / scale) < 2);
      assert.ok(Math.abs(moved.y - before.y - 30 / scale) < 2);
      const handle = await selected.locator('div[style*="cursor: se-resize"]').boundingBox();
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 + 35, handle.y + handle.height / 2 + 20, { steps: 8 });
      await transformSave(page, t => t.width > moved.width, () => page.mouse.up());
      const resized = latest().slidesByDevice.watchos[0].imageElements[0].transform;
      assert.ok(resized.width > moved.width + 10);
      assert.ok(resized.height > moved.height + 5);
      await page.getByRole('slider', { name: 'Image rotation', exact: true }).fill('45');
      await watchSave(page, deck => !!deck[0].layoutZ, () => page.getByRole('button', { name: 'Send to back', exact: true }).click());
      const changed = latest().slidesByDevice.watchos[0];
      assert.equal(changed.imageElements[0].transform.rotation, 45);
      assert.ok(changed.imageElements[0].transform.zIndex < changed.layoutZ.caption);
      assert.equal(changed.transforms, undefined, 'reordering leaves the caption layout-managed');
      await page.getByRole('combobox', { name: 'Image fit', exact: true }).click();
      await page.getByRole('option', { name: 'Whole image', exact: true }).click();
      await page.getByRole('combobox', { name: 'Edge fade', exact: true }).click();
      await page.getByRole('option', { name: 'From left', exact: true }).click();
      await watchSave(page, deck => deck[0].imageElements[0].fade?.amount === 65, () => page.getByRole('slider', { name: 'Fade strength', exact: true }).fill('65'));
      assert.equal(latest().slidesByDevice.watchos[0].imageElements[0].fit, 'contain');
      assert.deepEqual(latest().slidesByDevice.watchos[0].imageElements[0].fade, { edge: 'left', amount: 65 });
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 0, () => page.getByRole('button', { name: 'Delete image element', exact: true }).click());
      assert.equal(latest().slidesByDevice.watchos[0].imageElements, undefined);
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(latest().slidesByDevice.watchos[0].imageElements.length, 1);
      await page.close();
    });
    await check(
      'arrow keys nudge, drags snap to the screen centre, Shift steps rotation, and zoom is not an edit',
      async () => {
        const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [slide('Canvas')] } }));
        await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Image', exact: true }).click());
        const selected = page.locator('main .rnd-selected');
        const at = () => ({ ...latest().slidesByDevice.watchos[0].imageElements[0].transform });
        const before = at();
        let box = await selected.boundingBox();
        const scale = box.width / before.width;
        // The Apple Watch canvas is 422 px wide, so one nudge is one canvas pixel.
        const canvasLeft = box.x - before.x * scale,
          centre = 211;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await transformSave(page, t => t.y === before.y + 10, () => page.keyboard.press('Shift+ArrowDown'));
        const nudged = at();
        assert.equal(nudged.x - before.x, 2);
        assert.equal(nudged.y - before.y, 10);
        // Only the primary button drags.
        box = await selected.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down({ button: 'right' });
        await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 30, { steps: 5 });
        await page.mouse.up({ button: 'right' });
        await page.keyboard.press('Escape');
        await pause(750);
        assert.deepEqual(at(), nudged);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        // Alt places freely, even right next to the centre line.
        box = await selected.boundingBox();
        let cx = box.x + box.width / 2,
          cy = box.y + box.height / 2;
        await page.keyboard.down('Alt');
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(canvasLeft + centre * scale + 4, cy - 40, { steps: 6 });
        assert.equal(await page.locator('[data-snap-guide]').count(), 0);
        await transformSave(page, t => t.y !== nudged.y, () => page.mouse.up());
        await page.keyboard.up('Alt');
        const free = at();
        assert.ok(Math.abs(free.x + free.width / 2 - centre - 4 / scale) < 1.5, JSON.stringify(free));
        // Without Alt the same drop lands exactly on the centre line, with a guide while dragging.
        box = await selected.boundingBox();
        cx = box.x + box.width / 2;
        cy = box.y + box.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx + 60, cy, { steps: 5 });
        assert.equal(await page.locator('[data-snap-guide="x"]').count(), 0);
        await page.mouse.move(canvasLeft + centre * scale + 3, cy, { steps: 6 });
        await pause(100);
        assert.equal(await page.locator('[data-snap-guide="x"]').count(), 1);
        await transformSave(page, t => t.x !== free.x, () => page.mouse.up());
        const snapped = at();
        assert.ok(Math.abs(snapped.x + snapped.width / 2 - centre) < 0.01, JSON.stringify(snapped));
        assert.equal(await page.locator('[data-snap-guide]').count(), 0);
        // Shift turns in 15 degree steps.
        const handle = await selected.locator('.rnd-rotate-handle').boundingBox();
        await page.keyboard.down('Shift');
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(handle.x + handle.width / 2 + 47, handle.y + handle.height / 2 + 61, { steps: 7 });
        await transformSave(page, t => !!t.rotation, () => page.mouse.up());
        await page.keyboard.up('Shift');
        const turned = at().rotation;
        assert.ok(turned !== 0 && turned % 15 === 0, String(turned));
        // Zooming changes the view only: no save, no undo step, and the point under the pointer stays put.
        const saved = JSON.stringify(latest());
        const percent = async () =>
          Number(
            (
              await page
                .locator('main')
                .getByText(/^\d+%$/)
                .textContent()
            ).replace('%', ''),
          );
        const fitted = await percent();
        box = await selected.boundingBox();
        const px = box.x + box.width / 2,
          py = box.y + box.height / 2;
        await page.mouse.move(px, py);
        await page.keyboard.down('Control');
        for (let i = 0; i < 3; i++) {
          await page.mouse.wheel(0, -30);
          await pause(60);
        }
        await page.keyboard.up('Control');
        await pause(400);
        assert.ok((await percent()) > fitted * 1.2, `${fitted} -> ${await percent()}`);
        const zoomed = await selected.boundingBox();
        assert.ok(
          Math.abs(zoomed.x + zoomed.width / 2 - px) < 3 && Math.abs(zoomed.y + zoomed.height / 2 - py) < 3,
          JSON.stringify(zoomed),
        );
        await page.getByRole('button', { name: 'Fit active screen', exact: true }).click();
        await pause(800);
        assert.equal(await percent(), fitted);
        assert.equal(JSON.stringify(latest()), saved);
        await page.close();
      },
    );
    await check(
      'touch selects before it moves, a swipe on an unselected element scrolls, and pinch zooms',
      async () => {
        const image =
          'data:image/png;base64,' +
          (
            await require('sharp')({ create: { width: 80, height: 45, channels: 3, background: '#2678ed' } })
              .png()
              .toBuffer()
          ).toString('base64');
        const place = { x: 130, y: 400, width: 160, height: 90, zIndex: 6 };
        const { page, latest } = await open(
          fixture({
            slidesByDevice: {
              watchos: [slide('Touch', { imageElements: [{ id: 'i', src: image, transform: place }] }), slide('Next')],
            },
          }),
          { width: 390, height: 844 },
          { hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
        );
        await pause(800);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, points) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
        const swipe = async (x, y, dx, dy) => {
          await touch('touchStart', [[x, y]]);
          for (let i = 1; i <= 10; i++) {
            await touch('touchMove', [[x + (dx * i) / 10, y + (dy * i) / 10]]);
            await pause(20);
          }
          await touch('touchEnd', []);
        };
        const at = () => latest().slidesByDevice.watchos[0].imageElements[0].transform;
        const element = page
          .locator('main .rnd-editable')
          .filter({ has: page.locator('img') })
          .first();
        let box = await element.boundingBox();
        const scale = box.width / place.width;
        // A swipe that starts on an element that is not selected must not move it.
        await swipe(box.x + box.width / 2, box.y + box.height / 2, -40, 0);
        await pause(750);
        assert.deepEqual(at(), place);
        assert.equal(await page.locator('main .rnd-selected').count(), 0);
        // Tapping canvas copy edits it.
        const headline = await page.locator('main [contenteditable="plaintext-only"]').nth(1).boundingBox();
        await page.touchscreen.tap(headline.x + headline.width / 2, headline.y + headline.height / 2);
        await pause(300);
        assert.equal(await page.evaluate(() => document.activeElement?.isContentEditable), true);
        await page.evaluate(() => document.activeElement.blur());
        // Tap to select, then the same gesture moves it; the handles are finger-sized.
        box = await element.boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await pause(400);
        const selected = page.locator('main .rnd-selected');
        assert.equal(await selected.count(), 1);
        const grip = await selected.locator('div[style*="cursor: se-resize"]').boundingBox();
        assert.ok(grip.width >= 24 && grip.height >= 24, JSON.stringify(grip));
        box = await selected.boundingBox();
        await transformSave(page, t => t.x !== place.x, () =>
          swipe(box.x + box.width / 2, box.y + box.height / 2, 24, -18));
        const moved = at();
        assert.ok(
          Math.abs(moved.x - place.x - 24 / scale) < 3 && Math.abs(moved.y - place.y + 18 / scale) < 3,
          JSON.stringify(moved),
        );
        // Two fingers zoom the canvas instead of the page.
        const percent = async () =>
          Number(
            (
              await page
                .locator('main')
                .getByText(/^\d+%$/)
                .textContent()
            ).replace('%', ''),
          );
        const fitted = await percent();
        const stage = await page.locator('main').boundingBox();
        const mx = stage.x + stage.width / 2,
          my = stage.y + Math.min(stage.height, 500) / 2;
        await touch('touchStart', [[mx - 40, my]]);
        await touch('touchStart', [
          [mx - 40, my],
          [mx + 40, my],
        ]);
        for (let i = 1; i <= 8; i++) {
          await touch('touchMove', [
            [mx - 40 - i * 8, my],
            [mx + 40 + i * 8, my],
          ]);
          await pause(30);
        }
        await touch('touchEnd', []);
        await pause(400);
        assert.ok((await percent()) > fitted * 1.5, `${fitted} -> ${await percent()}`);
        assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
        await page.close();
      },
    );
    await check('compact inspector controls take a finger on touch screens without changing size', async () => {
      const { page, latest } = await open(
        fixture(),
        { width: 390, height: 844 },
        { hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
      );
      await page.locator('aside[data-sheet]').waitFor();
      const handle = page.getByRole('button', { name: /^Screen settings:/ });
      await handle.focus();
      await page.keyboard.press('ArrowUp');
      await page.waitForFunction(() => document.querySelector('aside[data-sheet]').dataset.sheet === 'full');
      await pause(350);
      const scale = () => latest().slidesByDevice.watchos[0].typography?.headlineScale;
      const slider = page.getByRole('slider', { name: 'Headline size', exact: true });
      await slider.scrollIntoViewIfNeeded();
      await pause(200);
      // The strip that responds is 40px tall; the track is drawn where it always was.
      let box = await slider.boundingBox();
      assert.ok(box.height >= 40, JSON.stringify(box));
      await watchSave(page, deck => deck[0].typography?.headlineScale > 1, () => page.touchscreen.tap(box.x + box.width * 0.8, box.y + box.height - 4));
      assert.ok(scale() > 1, `low tap: ${scale()}`);
      await watchSave(page, deck => deck[0].typography?.headlineScale < 1, () => page.touchscreen.tap(box.x + box.width * 0.2, box.y + 4));
      assert.ok(scale() < 1, `high tap: ${scale()}`);
      // The 20px reset button answers a tap that lands just outside it.
      const reset = page.getByRole('button', { name: 'Reset headline to 100%', exact: true });
      box = await reset.boundingBox();
      assert.equal(box.width, 20);
      assert.equal(box.height, 20);
      await watchSave(page, deck => (deck[0].typography?.headlineScale ?? 1) === 1, () => page.touchscreen.tap(box.x - 8, box.y + box.height / 2));
      assert.equal(scale() ?? 1, 1);
      await page.close();
      // With a mouse nothing is enlarged.
      const desktop = await open(fixture());
      box = await desktop.page.getByRole('slider', { name: 'Headline size', exact: true }).boundingBox();
      assert.ok(box.height <= 24, JSON.stringify(box));
      await desktop.page.close();
    });
    const devices = [
      'iphone',
      'ipad',
      'duo-outer',
      'duo-inner',
      'tvos',
      'visionos',
      'watchos',
      'carplay',
      'mac',
      'android',
      'android-7',
      'android-10',
      'feature-graphic',
      'creative-universal',
    ];
    const layouts = ['Hero', 'Device bottom', 'Device top', 'Two devices', 'No device', 'Split (landscape)'];
    for (const device of devices) {
      await check(`all devices and layouts render and remain editable in both tablet orientations: ${device}`, async () => {
        const { page, latest } = await open(
          fixture({
            device,
            slidesByDevice: {
              [device]: [slide('Layout', { layout: device === 'feature-graphic' ? 'feature-graphic' : 'hero' })],
            },
          }),
        );
        // Duo landscape is its own deck: the Orientation menu opens it, so the saved device changes with it.
        for (const orientation of ['android-7', 'android-10', 'duo-outer', 'duo-inner'].includes(device)
          ? ['portrait', 'landscape']
          : ['portrait']) {
          if (orientation === 'landscape') {
            await page.getByRole('combobox', { name: 'Orientation', exact: true }).click();
            await page.getByRole('option', { name: 'Landscape', exact: true }).click();
          }
          // On iPhone Duo the two-device layout is the folded + open pair.
          for (const layout of device === 'feature-graphic'
            ? ['Feature graphic']
            : layouts.map((l) => (device.startsWith('duo-') && l === 'Two devices' ? 'Folded + open' : l))) {
            await page.getByRole('combobox', { name: 'Layout', exact: true }).click();
            await page.getByRole('option', { name: layout, exact: true }).click();
            const headline = page.getByRole('textbox', {
              name: device === 'feature-graphic' ? 'Tagline' : 'Headline',
              exact: true,
            });
            const text = `${device} ${orientation} ${layout}`;
            if (layout === layouts.at(-1) || device === 'feature-graphic') {
              await afterSave(page, p => p.slidesByDevice[p.device]?.[0]?.headline.en === text, () => headline.fill(text));
            } else await headline.fill(text);
            assert.ok(
              (await page.locator('main').innerText()).includes(`${device} ${orientation} ${layout}`),
              'canvas shows the typed copy',
            );
            await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
            await page.getByRole('button', { name: 'Fit active screen', exact: true }).click();
          }
        }
        const duo = device.startsWith('duo-');
        const saved = duo ? `${device}-landscape` : device;
        assert.equal(latest().device, saved);
        assert.ok(latest().slidesByDevice[saved][0].headline.en.includes(device));
        if (duo) assert.ok(latest().slidesByDevice[device][0].headline.en.includes(`${device} portrait`));
        await page.close();
      });
    }
    await check('hand pan moves only the viewport and leaves Space available to controls', async () => {
      const { page, latest } = await open();
      const scroller = page.locator('main .overflow-auto');
      const headline = page.locator('main [contenteditable="plaintext-only"]').nth(1);
      const left = () => scroller.evaluate((el) => el.scrollLeft);
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      await pause(400);
      const box = await headline.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const initial = await left();
      await page.mouse.move(x, y);
      await page.keyboard.down('Space');
      assert.equal(await headline.evaluate((el) => getComputedStyle(el).cursor), 'grab');
      await page.mouse.down();
      await page.mouse.move(x - 110, y, { steps: 5 });
      await page.keyboard.up('Space');
      await page.mouse.move(x - 160, y);
      await page.mouse.up();
      assert.ok(Math.abs(await left() - initial - 160) <= 1);
      assert.equal(await scroller.getAttribute('data-pan'), null);
      assert.equal(await page.locator('main .rnd-selected').count(), 0);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up({ button: 'middle' });
      assert.ok(Math.abs(await left() - initial) <= 1);
      await pause(750);
      assert.ok(await undo.isDisabled());
      assert.equal(latest().slidesByDevice.watchos[0].transforms, undefined);

      await page.keyboard.down('Space');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      assert.equal(await scroller.getAttribute('data-pan'), null);
      await page.keyboard.up('Space');
      await headline.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Space');
      await page.keyboard.type('draft');
      assert.equal(await headline.innerText(), 'First draft');
      const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
      await zoom.focus();
      const before = (await headline.boundingBox()).width;
      await page.keyboard.press('Space');
      await pause(200);
      assert.ok((await headline.boundingBox()).width > before);
      await page.close();
    });
    await check('hand pan keeps a selected layer in place on a zoomed isolated canvas', async () => {
      const logo = { id: 'logo', src: '', transform: rect };
      const { page, latest } = await open(fixture({
        connectedCanvas: false,
        slidesByDevice: { watchos: [slide('Logo', { imageElements: [logo] }), slide('Next')] },
      }));
      const layer = page.locator('main .rnd-editable').filter({ hasText: 'Pick an image' });
      await layer.click();
      await page.keyboard.down('Control');
      for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -30);
        await pause(80);
      }
      await page.keyboard.up('Control');
      await pause(350);
      const before = await layer.boundingBox();
      const x = before.x + before.width / 2, y = before.y + before.height / 2;
      await page.mouse.move(x, y);
      await page.keyboard.down('Space');
      await page.mouse.down();
      await page.mouse.move(x - 90, y - 70, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.up('Space');
      const after = await layer.boundingBox();
      assert.ok(Math.abs(before.x - after.x - 90) <= 1 && Math.abs(before.y - after.y - 70) <= 1);
      assert.ok(await layer.evaluate((el) => el.classList.contains('rnd-selected')));
      await pause(750);
      assert.deepEqual(latest().slidesByDevice.watchos[0].imageElements[0].transform, rect);
      assert.ok(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled());
      await page.close();
    });
    await check('Fit all screens reaches the entire strip even at the zoom limit', async () => {
      const screens = Array.from({ length: 10 }, (_, i) => slide('Frame ' + (i + 1)));
      const { page } = await open(fixture({ slidesByDevice: { watchos: screens } }), { width: 1280, height: 800 });
      const out = page.getByRole('button', { name: 'Zoom out', exact: true });
      for (let i = 0; i < 12 && await out.isEnabled(); i++) await out.click();
      const canvas = page.locator('[data-editor-canvas]');
      assert.ok(await out.isDisabled());
      assert.ok(await canvas.evaluate((el) => el.parentElement.scrollWidth <= el.parentElement.clientWidth));
      const before = (await canvas.boundingBox()).width;
      await canvas.hover();
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, 100);
      await page.keyboard.up('Control');
      await pause(200);
      assert.equal((await canvas.boundingBox()).width, before, 'scrolling out cannot zoom back in');
      await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
      assert.ok((await canvas.boundingBox()).width > before);
      assert.ok(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled());
      await page.close();
    });
    await check('Fit all screens follows the viewport and screen count until returning to detail', async () => {
      for (const connectedCanvas of [true, false]) {
        const screens = Array.from({ length: 10 }, (_, i) => slide('Frame ' + (i + 1)));
        const { page } = await open(fixture({ connectedCanvas, slidesByDevice: { watchos: screens } }));
        const button = (name) => page.getByRole('button', { name, exact: true });
        const fit = button('Fit all screens');
        const strip = page.locator('[data-editor-canvas]');
        const fitted = () => page.waitForFunction(() => {
          const canvas = document.querySelector('[data-editor-canvas]');
          const stage = canvas.parentElement;
          const width = stage.clientWidth - 2 * parseFloat(getComputedStyle(stage).paddingLeft);
          return Math.abs(canvas.getBoundingClientRect().width - width) < 1 &&
            stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight;
        }, null, { timeout: 3000 });
        await page.getByRole('button', { name: /^Screen 9 ·/ }).click();
        await page.waitForFunction(() => document.querySelector('[data-editor-canvas]').parentElement.scrollLeft > 200);
        await fit.click();
        await fitted();
        assert.equal(await fit.getAttribute('aria-pressed'), 'true');
        assert.ok(await button('Undo').isDisabled());
        await page.setViewportSize({ width: 1280, height: 800 });
        await fitted();
        if (process.env.BUG_BASH_ARTIFACTS)
          await page.screenshot({ path: `${process.env.BUG_BASH_ARTIFACTS}/fit-${connectedCanvas}.png` });
        await button('Add screen').click();
        await fitted();
        await button('Undo').click();
        await fitted();
        assert.ok(await button('Undo').isDisabled());
        const small = (await strip.boundingBox()).width;
        await button('Fit active screen').click();
        assert.equal(await fit.getAttribute('aria-pressed'), 'false');
        assert.ok((await strip.boundingBox()).width > small * 4);
        await page.waitForFunction(() => {
          const field = document.querySelector('main [aria-label="Headline, screen 9"]').getBoundingClientRect();
          const stage = document.querySelector('main').getBoundingClientRect();
          return field.left >= stage.left && field.right <= stage.right;
        }, null, { timeout: 3000 });
        await fit.click();
        await fitted();
        await button('Zoom in').click();
        assert.equal(await fit.getAttribute('aria-pressed'), 'false');
        assert.ok((await strip.boundingBox()).width > small);
        await page.close();
      }
    });
    await check('Fit active screen recenters a manually panned canvas at default zoom', async () => {
      const { page } = await open();
      const scroller = page.locator('main .overflow-auto');
      await pause(400);
      await scroller.evaluate((el) => el.scrollTo({ left: 400, behavior: 'instant' }));
      assert.ok((await scroller.evaluate((el) => el.scrollLeft)) > 100);
      await page.getByRole('button', { name: 'Fit active screen', exact: true }).click();
      await pause(600);
      assert.ok((await scroller.evaluate((el) => el.scrollLeft)) < 5);
      await page.close();
    });
    await check('keyboard focus on an image exposes its inspector controls', async () => {
      const shared = slide('Image', { imageElements: [{ id: 'image', src: '', transform: rect }] });
      const { page } = await open(fixture({ slidesByDevice: { watchos: [shared], android: [shared] } }));
      await page
        .locator('main .rnd-editable')
        .last()
        .getByRole('button', { name: 'Rotate element', exact: true })
        .focus();
      const fit = page.getByRole('combobox', { name: 'Image fit', exact: true });
      assert.equal(await fit.count(), 1);
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      assert.equal(await page.locator('main .rnd-selected').count(), 0, 'same ID on another device is a different layer');
      assert.equal(await fit.count(), 0);
      await page.close();
    });
    await check('responsive widths keep the canvas and inspector usable without page overflow', async () => {
      const { page, latest } = await open();
      for (const width of [320, 390, 820, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await pause(150);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `page overflows at ${width}px`,
        );
        const canvas = page.locator('main');
        await canvas.scrollIntoViewIfNeeded();
        const box = await canvas.boundingBox();
        assert.ok(box.width >= 280 && box.height >= 250, `canvas too small at ${width}px: ${JSON.stringify(box)}`);
        const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
        const type = () => headline.fill(`Width ${width}`);
        if (width === 1440) await watchSave(page, deck => deck[0].headline.en === 'Width 1440', type);
        else await type();
        if (process.env.BUG_BASH_ARTIFACTS)
          await page.screenshot({ path: `${process.env.BUG_BASH_ARTIFACTS}/ui-${width}.png`, fullPage: true });
      }
      assert.equal(latest().slidesByDevice.watchos[0].headline.en, 'Width 1440');
      await page.close();
    });
    await check('find screens by number and localized copy, keeping the last screen on each device', async () => {
      const { page } = await open(fixture({
        locale: 'de',
        slidesByDevice: {
          watchos: Array.from({ length: 32 }, (_, i) => slide('Watch ' + (i + 1))),
          android: [
            slide('Phone first'),
            slide('Phone second', {
              headline: { en: 'Quiet morning', de: 'Guten\nMorgen' },
              label: { de: 'Frühstück' },
              textElements: [{ id: 'badge', text: { en: 'Fresh coffee' }, transform: rect }],
            }),
          ],
        },
      }));
      const dialog = page.getByRole('dialog', { name: 'Find a screen' });
      const input = dialog.getByRole('combobox');
      const options = dialog.getByRole('option');
      const active = page.locator('aside [aria-current=true]');
      await page.keyboard.press('ControlOrMeta+K');
      await input.waitFor({ timeout: 5000 });
      assert.equal(await input.evaluate((el) => el === document.activeElement), true);
      assert.equal(await options.count(), 34, 'untouched starter decks stay out');
      await input.fill('3');
      assert.equal(await options.count(), 1);
      await input.fill('32');
      await input.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      assert.match(await active.innerText(), /Watch 32/);
      await page.waitForFunction(() => {
        const row = document.querySelector('aside [aria-current=true]').getBoundingClientRect();
        return row.top > 0 && row.bottom <= innerHeight;
      });
      await page.getByRole('button', { name: 'Find a screen' }).click();
      assert.equal(await input.inputValue(), '');
      await input.fill('quiet morning');
      await dialog.getByText('No matching screens').waitFor({ timeout: 2000 });
      await input.fill('android FRÜHSTÜCK coffee morgen');
      assert.equal(await options.count(), 1);
      await input.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      assert.match(await page.locator('main').innerText(), /Android Phone/);
      assert.match(await active.innerText(), /Guten/);
      await page.getByRole('tab', { name: 'iOS', exact: true }).click();
      assert.match(await active.innerText(), /Watch 32/);
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      assert.match(await active.innerText(), /Guten/);
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      assert.equal(await undo.isDisabled(), true);
      const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
      await headline.fill('Neuer Text');
      await page.getByRole('tab', { name: 'iOS', exact: true }).click();
      await undo.click();
      assert.match(await active.innerText(), /Guten/, 'undo returns to the edited screen');
      await page.close();
    });
    await check('find screens on a phone, dismiss with Escape and jump by touch', async () => {
      const { page } = await open(fixture(), { width: 320, height: 720 }, { hasTouch: true });
      const find = page.getByRole('button', { name: 'Find a screen' });
      const dialog = page.getByRole('dialog', { name: 'Find a screen' });
      const input = dialog.getByRole('combobox');
      await find.tap();
      await input.press('ArrowDown');
      await input.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.match(await page.locator('aside [aria-current=true]').innerText(), /First/);
      await find.tap();
      await input.fill('watch #3');
      const result = dialog.getByRole('option', { name: /Third/ });
      await result.tap();
      await dialog.waitFor({ state: 'hidden' });
      assert.match(await page.locator('aside [aria-current=true]').innerText(), /Third/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.close();
    });
    await check('compact screens scroll to the selection and reorder horizontally', async () => {
      const { page, latest } = await open(fixture(), { width: 320, height: 680 }, { hasTouch: true });
      assert.ok((await page.locator('main').boundingBox()).y < 60);
      const second = page.getByRole('button', { name: /^Screen 2/ });
      await second.tap();
      const card = second.locator('..');
      await page.waitForFunction(() => {
        const bounds = document.querySelector('aside [aria-current=true]')?.parentElement.getBoundingClientRect();
        return bounds && bounds.left >= 0 && bounds.right <= innerWidth;
      });
      const handle = card.getByRole('button', { name: /^Reorder screen 2/ });
      assert.equal(await handle.evaluate((n) => getComputedStyle(n).touchAction), 'none');
      await handle.focus();
      await page.keyboard.press('Space');
      await pause(100);
      await page.keyboard.press('ArrowLeft');
      await page.getByRole('status').filter({ hasText: 'over droppable area First' }).waitFor({ timeout: 3000 });
      await watchSave(page, deck => deck[0].id === 'Second', () => page.keyboard.press('Space'));
      assert.deepEqual(
        latest().slidesByDevice.watchos.map((s) => s.id),
        ['Second', 'First', 'Third'],
      );
      await watchSave(page, deck => deck[0].id === 'First', () => page.getByRole('button', { name: 'Undo', exact: true }).tap());
      assert.deepEqual(
        latest().slidesByDevice.watchos.map((s) => s.id),
        ['First', 'Second', 'Third'],
      );
      await page.close();
    });
    await check('retired decks stay out of the editor and survive a save and reload', async () => {
      const old = { 'harmony-phone': [slide('Archived')], 'harmony-landscape': [] };
      const { page, latest } = await open(
        fixture({ device: 'harmony-phone', slidesByDevice: { iphone: [slide('Keep')], ...old } }),
        undefined, { saveDelay: 900 }, // Slower than the old wait even before debounce.
      );
      const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
      assert.equal(await headline.inputValue(), 'Keep');
      await afterSave(page, p => p.slidesByDevice.iphone[0].headline.en === 'Updated', () => headline.fill('Updated'));
      assert.equal(latest().device, 'iphone');
      assert.deepEqual(latest().archivedDecks, old);
      for (const key of Object.keys(old)) assert.ok(!(key in latest().slidesByDevice));
      await page.reload();
      await headline.waitFor();
      assert.equal(await headline.inputValue(), 'Updated');
      await page.close();
    });
    await check('compact tools keep the canvas in view and switch Duo decks independently', async () => {
      const { page, latest } = await open(fixture(), { width: 390, height: 844 });
      const tools = page.getByRole('button', { name: 'Tools', exact: true });
      const canvas = await page.locator('main').boundingBox();
      assert.ok(canvas.y < 100 && canvas.y + canvas.height < 844);
      await tools.click();
      assert.deepEqual(await page.getByRole('tab').allTextContents(), ['iOS', 'Mac', 'Android']);
      await page.getByRole('combobox', { name: 'Device', exact: true }).click();
      await page.getByRole('option', { name: 'iPhone Duo outer', exact: true }).click();
      const orientation = page.getByRole('combobox', { name: 'Orientation', exact: true });
      const headline = page.getByRole('textbox', { name: 'Headline', exact: true });
      await headline.fill('Portrait copy');
      await orientation.click();
      await page.getByRole('option', { name: 'Landscape', exact: true }).click();
      await afterSave(page, p => p.slidesByDevice['duo-outer-landscape'][0].headline.en === 'Landscape copy', () => headline.fill('Landscape copy'));
      await tools.click();
      assert.equal(latest().slidesByDevice['duo-outer'][0].headline.en, 'Portrait copy');
      assert.equal(latest().slidesByDevice['duo-outer-landscape'][0].headline.en, 'Landscape copy');
      await page.reload();
      await headline.waitFor();
      assert.equal(await headline.inputValue(), 'Landscape copy');
      await page.close();
    });
    await check('touch tablets expose slide actions without requiring hover', async () => {
      const { page, latest } = await open(fixture(), { width: 820, height: 1180 }, { hasTouch: true });
      const duplicate = page.getByRole('button', { name: 'Duplicate screen 1', exact: true });
      assert.ok(
        Number(await duplicate.locator('..').evaluate((el) => getComputedStyle(el).opacity)) > 0,
        'slide actions are invisible on touch',
      );
      await watchSave(page, deck => deck.length === 4, () => duplicate.tap());
      assert.equal(latest().slidesByDevice.watchos.length, 4);
      await page.close();
    });
    await check('theme and font menus apply every built-in option and preserve content', async () => {
      const { page } = await open();
      for (const label of ['Theme', 'Screenshot font']) {
        const menu = page.getByRole('combobox', { name: label, exact: true });
        await menu.click();
        const names = (await page.getByRole('option').allTextContents()).filter(
          (name) => !name.includes('Import font'),
        );
        await page.keyboard.press('Escape');
        for (const name of names) {
          await menu.click();
          await page.getByRole('option', { name, exact: true }).click();
          assert.ok((await menu.innerText()).includes(name));
          assert.equal(await page.getByRole('textbox', { name: 'Headline', exact: true }).inputValue(), 'First');
        }
      }
      await page.close();
    });
    await check('canvas text and both side panels are named, and small handles take a 24px pointer', async () => {
      const { page } = await open();
      for (const name of ['Label, screen 1', 'Headline, screen 1', 'Headline, screen 3'])
        await page.getByRole('textbox', { name, exact: true }).waitFor();
      assert.deepEqual(
        await page.locator('aside').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))),
        ['Screens', 'Screen settings'],
      );
      // The drawn reorder handle stays small; the strip that answers the pointer is 24px.
      const handle = page.getByRole('button', { name: /^Reorder screen 1 / });
      const box = await handle.boundingBox();
      assert.ok(Math.min(box.width, box.height) < 24, JSON.stringify(box));
      const hit = await handle.evaluate((node) => {
        const area = getComputedStyle(node, '::before');
        return { width: parseFloat(area.width), height: parseFloat(area.height) };
      });
      assert.ok(hit.width >= 24 && hit.height >= 24, JSON.stringify(hit));
      await page.close();
    });
    await check('sliders sit in the same place for a mouse and for a finger', async () => {
      // A touch screen gets a taller strip to drag in. It must not move anything else.
      const places = async (options) => {
        const { page } = await open(fixture(), { width: 1440, height: 900 }, options);
        await page.locator('main [contenteditable=plaintext-only]').nth(1).click();
        await pause(300);
        const found = await page.evaluate(() => ({
          coarse: matchMedia('(pointer: coarse)').matches,
          sliders: [...document.querySelectorAll('aside input[type=range]')].map(
            (node) => node.getBoundingClientRect().height,
          ),
          rest: [...document.querySelectorAll('aside label, aside button, aside textarea, aside [role=combobox]')].map(
            (node) => {
              const box = node.getBoundingClientRect();
              return `${(node.getAttribute('aria-label') || node.textContent || '').trim().slice(0, 24)}@${Math.round(box.x)},${Math.round(box.y)}`;
            },
          ),
        }));
        await page.close();
        return found;
      };
      const mouse = await places({});
      const finger = await places({ hasTouch: true });
      assert.equal(mouse.coarse, false);
      assert.equal(finger.coarse, true);
      assert.ok(mouse.sliders.length >= 2, JSON.stringify(mouse.sliders));
      assert.ok(
        mouse.sliders.every((height) => height <= 24),
        JSON.stringify(mouse.sliders),
      );
      assert.ok(
        finger.sliders.every((height) => height >= 40),
        JSON.stringify(finger.sliders),
      );
      assert.deepEqual(finger.rest, mouse.rest);
    });
    await check('a drawing failure shows a recovery screen that can reopen the editor', async () => {
      const { page } = await open();
      const seen = errors.length;
      // The layout hooks read matchMedia while drawing, so breaking it breaks the next draw.
      await page.evaluate(() => {
        window.realMatchMedia = window.matchMedia;
        window.matchMedia = () => {
          throw new Error('Simulated drawing failure');
        };
      });
      await page.getByRole('button', { name: 'Duplicate screen 1', exact: true }).click();
      const alert = page.getByRole('alert').filter({ hasText: 'The editor stopped working' });
      await alert.waitFor();
      assert.match(await alert.innerText(), /Simulated drawing failure/);
      assert.equal(await page.getByRole('button', { name: 'Reload the page', exact: true }).count(), 1);
      await page.evaluate(() => {
        window.matchMedia = window.realMatchMedia;
      });
      await page.getByRole('button', { name: 'Reopen the editor', exact: true }).click();
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      assert.equal(await alert.count(), 0);
      // The failure itself is expected here; anything else is still an error.
      const mine = errors.splice(seen);
      assert.ok(
        mine.every((message) => message.includes('Simulated drawing failure')),
        JSON.stringify(mine),
      );
      await page.close();
    });
    await check('the Scene panel docks under the canvas on phones and stays open while the canvas is used', async () => {
      const { page, latest } = await open(
        fixture({ device: 'iphone', slidesByDevice: { iphone: [slide('Phone', { layout: 'hero' })] } }),
        { width: 390, height: 844 },
        { hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
      );
      await page.getByRole('button', { name: 'Tools', exact: true }).tap();
      await page.getByRole('button', { name: /^Scene/ }).first().tap();
      const sheet = page.getByTestId('scene-sheet');
      await sheet.waitFor();
      await pause(500);
      const panel = await sheet.boundingBox();
      const canvas = await page.locator('main').boundingBox();
      assert.ok(canvas.y + canvas.height <= panel.y + 1, JSON.stringify({ canvas, panel }));
      assert.ok(canvas.height >= 200, JSON.stringify(canvas));
      assert.ok(panel.y + panel.height <= 844 + 1, JSON.stringify(panel));
      const before = JSON.stringify(latest());
      await afterSave(page, p => JSON.stringify(p.scene) !== JSON.stringify(JSON.parse(before).scene), () =>
        page.getByRole('radio', { name: 'Aurora', exact: true }).tap());
      assert.notEqual(JSON.stringify(latest()), before, 'choosing a backdrop changes the project');
      // Tapping the canvas keeps the panel; only its close button dismisses it.
      await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await pause(400);
      assert.equal(await sheet.isVisible(), true);
      await page.getByRole('button', { name: 'Close scene', exact: true }).tap();
      await sheet.waitFor({ state: 'hidden' });
      await page.close();
    });
    await check('Style Lab keeps saved actions accessible while loading previews near the viewport', async () => {
      const savedLooks = Array.from({ length: 40 }, (_, i) => ({
        id: 'style-' + i, name: 'Style ' + i, scene: {}, layouts: ['hero'],
      }));
      const hero = slide('Hero', { layout: 'hero', screenshot: '/mockup.png' });
      const { page } = await open(fixture({ savedLooks, slidesByDevice: { watchos: [hero] } }));
      await page.getByRole('button', { name: /Style Lab/ }).click();
      const list = page.getByTestId('style-lab-looks');
      const last = list.getByRole('region', { name: 'Style 39', exact: true });
      const apply = last.getByRole('button', { name: 'Apply saved look Style 39' });
      await apply.waitFor({ state: 'attached' });
      const height = await list.evaluate(el => el.scrollHeight);
      assert.equal(await last.locator('img').count(), 0);
      await apply.focus();
      await last.locator('img').first().waitFor();
      assert.equal(await list.evaluate(el => el.scrollHeight), height);
      await list.evaluate(el => { el.scrollTop = 0; });
      await last.locator('img').first().waitFor({ state: 'detached' });
      await last.scrollIntoViewIfNeeded();
      await last.locator('img').first().waitFor();
      await apply.click();
      await list.waitFor({ state: 'hidden' });
      await page.close();
    });
    await check('Style Lab shows every screen of a five-screen deck on a phone', async () => {
      const five = ['One', 'Two', 'Three', 'Four', 'Five'].map((id) => slide(id));
      const { page } = await open(
        fixture({ device: 'iphone', slidesByDevice: { iphone: five } }),
        { width: 390, height: 844 },
        { hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
      );
      await page.getByRole('button', { name: 'Tools', exact: true }).tap();
      await page.getByRole('button', { name: /Style Lab/ }).tap();
      const looks = page.getByTestId('style-lab-looks');
      await looks.waitFor();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid=style-lab-looks] .overflow-x-auto').length >= 3);
      await pause(1500);
      const rows = await looks.locator('.overflow-x-auto').evaluateAll((strips) =>
        strips.slice(0, 4).map((strip) => {
          const more = strip.dataset.more === 'true';
          strip.scrollLeft = strip.scrollWidth;
          const view = strip.getBoundingClientRect();
          const deck = strip.firstElementChild.getBoundingClientRect();
          return {
            width: strip.clientWidth,
            scroll: strip.scrollWidth,
            more,
            // After scrolling to the end, the deck's last pixel is inside the strip.
            cutOff: Math.round(deck.right - view.right),
          };
        }),
      );
      assert.ok(rows.length >= 3, JSON.stringify(rows));
      for (const row of rows) {
        assert.ok(row.cutOff <= 1, JSON.stringify(rows));
        // A row that scrolls says so with a fade on its trailing edge.
        assert.equal(row.more, row.scroll > row.width + 1, JSON.stringify(rows));
      }
      const dialog = await page.getByRole('dialog').boundingBox();
      assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= 390 + 1, JSON.stringify(dialog));
      await page.close();
    });
    await check('translation review fills fallback copy, keeps separate undo steps and switches languages', async () => {
      const first = slide('First', {
        label: {},
        headline: { en: 'First' },
        textElements: [{ id: 'badge', text: { fr: 'Bonjour' }, transform: rect }],
      });
      const { page, latest } = await open(fixture({
        locale: 'de', slidesByDevice: { watchos: [first, slide('Second', { label: { de: 'Zwei' } })] },
      }));
      const review = page.getByRole('dialog', { name: 'Review translations' });
      const field = (name) => review.getByRole('textbox', { name, exact: true });
      const next = review.getByRole('button', { name: 'Next missing' });
      await page.getByRole('combobox', { name: 'Locale', exact: true }).click();
      await page.getByRole('option', { name: 'Review translations…' }).click();
      await review.getByText('3 missing', { exact: true }).waitFor();
      await next.click();
      assert.equal(await field('Screen 1 Headline').evaluate((el) => el === document.activeElement), true);
      assert.equal(await field('Screen 1 Headline').getAttribute('placeholder'), 'Using EN');
      await field('Screen 1 Headline').fill('Erste');
      await next.click();
      const badge = field('Screen 1 Overlay 1');
      assert.equal(await badge.evaluate((el) => el === document.activeElement), true);
      assert.equal(await badge.getAttribute('placeholder'), 'Using FR');
      await badge.fill('Hallo');
      await review.getByRole('button', { name: 'Use source for Screen 2 Headline' }).click();
      await review.getByText('No missing translations').waitFor();
      assert.equal(await field('Screen 2 Headline').inputValue(), 'Second');
      await page.keyboard.press('Escape');
      await review.waitFor({ state: 'hidden' });
      assert.match(await page.locator('aside [aria-current=true]').innerText(), /Second/);
      await watchSave(page, deck => !deck[1].headline.de && deck[0].textElements[0].text.de === 'Hallo', () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      const [one, two] = latest().slidesByDevice.watchos;
      assert.deepEqual(one.headline, { en: 'First', de: 'Erste' });
      assert.deepEqual(one.textElements[0].text, { fr: 'Bonjour', de: 'Hallo' });
      assert.deepEqual(two.headline, { en: 'Second' });
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Review translations…' }).click();
      await review.getByText('1 missing', { exact: true }).waitFor();
      await review.getByRole('combobox', { name: 'Editing language' }).click();
      await page.getByRole('option', { name: /English .*2 missing/ }).click();
      assert.equal(await field('Screen 1 Headline').inputValue(), 'First');
      assert.equal(await field('Screen 2 Label').getAttribute('placeholder'), 'Using DE');
      await page.close();
    });
    await check('translation review on a phone can reach the last missing field and wrap to the first', async () => {
      const slides = Array.from({ length: 12 }, (_, i) => slide('Page ' + i, {
        layout: 'feature-graphic', headline: i === 0 || i === 11 ? { en: 'Hello' } : { de: 'Hallo', en: 'Hello' },
      }));
      const { page } = await open(fixture({
        locale: 'de', device: 'feature-graphic', slidesByDevice: { 'feature-graphic': slides },
      }), { width: 320, height: 720 }, { hasTouch: true });
      await page.getByRole('button', { name: 'More', exact: true }).tap();
      await page.getByRole('menuitem', { name: 'Review translations…' }).tap();
      const review = page.getByRole('dialog', { name: 'Review translations' });
      await review.getByText('2 missing', { exact: true }).waitFor();
      assert.equal(await review.getByRole('textbox').count(), 12);
      const next = review.getByRole('button', { name: 'Next missing' });
      for (const i of [1, 12, 1]) {
        await next.tap();
        const current = review.getByRole('textbox', { name: 'Screen ' + i + ' Tagline' });
        assert.ok(await current.evaluate((el) => el === document.activeElement));
        const box = await current.boundingBox();
        assert.ok(box.x > 0 && box.x + box.width <= 320 && box.y > 0 && box.y + box.height <= 720);
      }
      await page.close();
    });
    await check('languages are added and removed in the toolbar, and removal keeps copy that lived only there', async () => {
      const only = slide('First', { headline: { de: 'Nur Deutsch' }, label: { en: 'LABEL', de: 'ETIKETT' } });
      const { page, latest } = await open(fixture({ slidesByDevice: { watchos: [only, slide('Second')] } }));
      const menu = async (item) => {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitem', { name: item, exact: true }).click();
      };
      await menu('Languages…');
      const list = page.getByRole('list', { name: 'Project languages', exact: true });
      const code = page.getByRole('combobox', { name: 'Language code to add', exact: true });
      assert.equal(await list.getByRole('listitem').count(), 2);
      // Not a language code, then one the project already has.
      await code.fill('fr/ca');
      await code.press('Enter');
      assert.match(await page.getByRole('alert').filter({ hasText: 'language code' }).innerText(), /pt-BR/);
      await code.fill('DE');
      await code.press('Enter');
      assert.match(await page.getByRole('alert').filter({ hasText: 'already' }).innerText(), /German/);
      await code.fill('pt-br');
      await afterSave(page, p => p.locale === 'pt-BR', () => code.press('Enter'));
      assert.deepEqual(latest().locales, ['en', 'de', 'pt-BR']);
      assert.equal(latest().locale, 'pt-BR');
      await afterSave(page, p => !p.locales.includes('de'), () => page.getByRole('button', { name: 'Remove German', exact: true }).click());
      let state = latest();
      assert.deepEqual(state.locales, ['en', 'pt-BR']);
      assert.deepEqual(state.slidesByDevice.watchos[0].headline, { en: 'Nur Deutsch' });
      assert.deepEqual(state.slidesByDevice.watchos[0].label, { en: 'LABEL' });
      await afterSave(page, p => p.locales.length === 1, () => page.getByRole('button', { name: 'Remove Brazilian Portuguese', exact: true }).click());
      state = latest();
      assert.deepEqual(state.locales, ['en']);
      assert.equal(state.locale, 'en');
      // The last language can't be removed.
      assert.equal(await page.getByRole('button', { name: 'Remove English', exact: true }).isDisabled(), true);
      await page.keyboard.press('Escape');
      // With one language there is nothing to switch between.
      assert.equal(await page.getByRole('combobox', { name: 'Locale', exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await afterSave(page, p => p.locales.length === 3, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      state = latest();
      assert.deepEqual(state.locales, ['en', 'de', 'pt-BR']);
      assert.deepEqual(state.slidesByDevice.watchos[0].headline, { de: 'Nur Deutsch' });
      assert.deepEqual(state.slidesByDevice.watchos[0].label, { en: 'LABEL', de: 'ETIKETT' });
      assert.equal(await page.getByRole('combobox', { name: 'Locale', exact: true }).count(), 1);
      await page.close();
    });
    await check('import screens in file order, skip a corrupt capture and undo the batch', async () => {
      const { page, latest } = await open();
      await page.getByRole('button', { name: /^Screen 2 ·/ }).click();
      const active = () => page.locator('[data-slide-id]').evaluateAll((rows) =>
        rows.findIndex((row) => row.querySelector('[aria-current=true]')));
      const files = await Promise.all(['red', 'blue', 'green'].map(async (background, i) => {
        const image = require('sharp')({ create: { width: 100, height: 180, channels: 3, background } });
        return i === 1
          ? { name: 'blue.jpg', mimeType: 'image/jpeg', buffer: await image.jpeg().toBuffer() }
          : { name: background + '.png', mimeType: 'image/png', buffer: await image.png().toBuffer() };
      }));
      const corrupt = { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid') };
      const choose = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Import screenshots', exact: true }).click();
      const picker = await choose;
      assert.ok(picker.isMultiple());
      await watchSave(page, deck => deck.length === 6, () => picker.setFiles([files[0], corrupt, files[1], files[2]]));
      await page.getByText(/bad\.png/).waitFor();
      await page.locator('[data-slide-id]').nth(3).locator('[aria-current=true]').waitFor();
      const deck = () => latest().slidesByDevice.watchos;
      const imported = deck().slice(3);
      assert.deepEqual(imported.map((s) => s.layout), Array(3).fill('device-bottom'));
      assert.deepEqual(imported.map((s) => s.screenshot), files.map(({ buffer, name }) => {
        const hash = require('node:crypto').createHash('sha1').update(buffer).digest('hex').slice(0, 16);
        return '/screenshots/uploaded/' + hash + name.slice(-4);
      }));
      assert.equal(latest().slidesByDevice.android.length, 1);
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      await watchSave(page, deck => deck.length === 3, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(latest().device, 'watchos');
      assert.deepEqual(deck().map((s) => s.id), ['First', 'Second', 'Third']);
      assert.equal(await active(), 1, 'undo import returns to the previous selection');
      await watchSave(page, deck => deck.length === 6, () => page.getByRole('button', { name: 'Redo', exact: true }).click());
      assert.deepEqual(deck().slice(3), imported);
      assert.equal(await active(), 3);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      assert.equal(await active(), 1, 'the original selection survives redo');
      await page.close();
    });
    await check('import screens by dropping files and cancel a delayed batch without a partial edit', async () => {
      const { page, latest } = await open();
      const drop = () => page.getByRole('heading', { name: 'Screens', exact: true }).evaluate(async (el) => {
        const dataTransfer = new DataTransfer();
        const blob = await new Promise((resolve) => document.createElement('canvas').toBlob(resolve));
        for (const name of ['a.png', 'b.png']) dataTransfer.items.add(new File([blob], name, { type: 'image/png' }));
        for (const type of ['dragover', 'drop']) {
          if (el.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))) return false;
        }
        return true;
      });
      let release;
      const delayed = new Promise((resolve) => { release = resolve; });
      let uploads = 0;
      await page.route('**/api/upload', async (route) => {
        if (++uploads === 2) await delayed;
        await route.continue();
      });
      assert.ok(await drop());
      const cancel = page.getByRole('button', { name: 'Cancel import', exact: true });
      await cancel.getByText('2/2').waitFor();
      const response = page.waitForResponse('**/api/upload');
      await cancel.click();
      release();
      await response;
      await pause(800);
      assert.equal(latest().slidesByDevice.watchos.length, 3);
      assert.ok(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled());
      await watchSave(page, deck => deck.length === 5, async () => assert.ok(await drop()));
      await page.getByText('Added 2 screens', { exact: true }).waitFor();
      assert.equal(latest().slidesByDevice.watchos.length, 5);
      await page.close();
    });
    await check('import screens never follows a device switch or edits the previous deck late', async () => {
      const { page, latest } = await open(undefined, undefined, { clock: true });
      let release;
      const delayed = new Promise((resolve) => { release = resolve; });
      await page.route('**/api/upload', async (route) => {
        await delayed;
        await route.continue();
      });
      const request = page.waitForRequest('**/api/upload');
      const image = require('sharp')({ create: { width: 90, height: 120, channels: 3, background: 'red' } });
      await page.locator('input[type=file][multiple]').setInputFiles({
        name: 'watch.png', mimeType: 'image/png', buffer: await image.png().toBuffer(),
      });
      await request;
      // Finish navigation first so its save cannot hide a late import.
      await afterSave(page, p => p.device === 'android', () => page.getByRole('tab', { name: 'Android', exact: true }).click());
      const navigation = latest();
      const response = page.waitForResponse('**/api/upload');
      release();
      assert.ok((await (await response).json()).ok);
      await page.clock.runFor(1000);
      assert.ok(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled());
      assert.equal(latest(), navigation, 'no further project write after the cancelled upload');
      assert.equal(latest().device, 'android');
      assert.equal(latest().slidesByDevice.watchos.length, 3);
      assert.equal(latest().slidesByDevice.android.length, 1);
      assert.ok(await page.getByRole('button', { name: 'Import screenshots', exact: true }).isEnabled());
      await page.close();
    });
    // A capture written inline is sent again with every later save, so a failed upload must never become one.
    const capture = async (name = 'capture.png') => ({
      name, mimeType: 'image/png',
      buffer: await require('sharp')({ create: { width: 90, height: 120, channels: 3, background: 'red' } }).png().toBuffer(),
    });
    const heroes = () => fixture({ slidesByDevice: { watchos: [slide('First', { layout: 'hero', screenshot: '/mockup.png' }), slide('Second'), slide('Third')] } });
    const watchWrites = (page) => {
      const writes = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/api/project')) writes.push(request.postData());
      });
      return writes;
    };
    await check('a capture that cannot be stored keeps the last one and says why; only a missing endpoint inlines', async () => {
      const { page, latest } = await open(heroes(), undefined, {
        // Every time limit passes 10 times faster.
        init: () => {
          const timeout = AbortSignal.timeout.bind(AbortSignal);
          AbortSignal.timeout = (ms) => timeout(ms / 10);
        },
      });
      const writes = watchWrites(page);
      const input = page.locator('aside').last().locator('input[type=file]').first();
      const replies = [
        [(route) => route.fulfill({ status: 500, json: { ok: false, error: 'ENOSPC' } }), "The server couldn't save the image (ENOSPC)"],
        [(route) => route.fulfill({ status: 400, json: { ok: false, error: 'Unsupported data URL' } }), 'Unsupported data URL'],
        [() => {}, "The upload took too long, so the image wasn't saved. Check your connection and try again."],
      ];
      for (const [reply, message] of replies) {
        await page.route('**/api/upload', reply);
        await input.setInputFiles(await capture());
        await page.getByText(message, { exact: true }).waitFor();
        await page.unroute('**/api/upload');
      }
      await watchSave(page, deck => deck[0].headline.en === 'Edited', () => page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Edited'));
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '/mockup.png');
      assert.ok(writes.every((write) => !write.includes('data:image')));
      await page.route('**/api/upload', (route) => route.fulfill({ status: 404, body: 'Not found' }));
      await watchSave(page, deck => deck[0].screenshot.startsWith('data:image/png;base64,'), async () => input.setInputFiles(await capture()));
      await page.close();
    });
    await check('a capture picked offline is stored once the connection is back, without holding up edits', async () => {
      const { page, latest } = await open(heroes());
      const writes = watchWrites(page);
      await page.context().setOffline(true);
      await page.locator('aside').last().locator('input[type=file]').first().setInputFiles(await capture());
      await page.getByText("Can't reach the editor's server", { exact: true }).waitFor();
      await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Typed offline');
      await watchSave(page, deck => deck[0].screenshot.startsWith('/screenshots/uploaded/'), () => page.context().setOffline(false));
      assert.equal(latest().slidesByDevice.watchos[0].headline.en, 'Typed offline');
      assert.ok(writes.every((write) => !write.includes('data:image')));
      await page.close();
    });
    await check('import screens keeps what was stored when the connection never returns', async () => {
      const { page, latest } = await open(undefined, undefined, { clock: true });
      let uploads = 0;
      await page.route('**/api/upload', (route) => ++uploads === 1 ? route.continue() : route.abort('internetdisconnected'));
      const files = await Promise.all(['a.png', 'b.png', 'c.png'].map(capture));
      await page.locator('input[type=file][multiple]').setInputFiles(files);
      await page.getByText("Can't reach the editor's server", { exact: true }).waitFor();
      const summary = page.getByText('Added 1 screen · skipped 2', { exact: true });
      await watchSave(page, deck => deck.length === 4, async () => {
        // Each retry fails in real time, so the clock moves one wait at a time.
        for (let i = 0; i < 20 && !(await summary.isVisible()); i++) {
          await page.clock.runFor(15_000);
          await pause(100);
        }
      });
      await page.getByText(/^b\.png — The editor's server can't be reached.* · c\.png$/).waitFor();
      assert.ok(uploads > 2 && uploads <= 9, 'the first file, then one file and at most seven retries');
      assert.ok(latest().slidesByDevice.watchos[3].screenshot.startsWith('/screenshots/uploaded/'));
      await page.close();
    });
    await check('cancelling an import or leaving the screen ends an upload that is retrying', async () => {
      const { page, latest } = await open(undefined, undefined, { clock: true });
      let online = false;
      let uploads = 0;
      await page.route('**/api/upload', (route) => (uploads++, online ? route.continue() : route.abort('internetdisconnected')));
      const lost = page.getByText("Can't reach the editor's server", { exact: true });
      const importer = page.locator('input[type=file][multiple]');
      const files = await Promise.all(['a.png', 'b.png'].map(capture));
      await importer.setInputFiles(files);
      await lost.waitFor();
      await page.getByRole('button', { name: 'Cancel import', exact: true }).click();
      online = true;
      uploads = 0;
      await page.clock.runFor(62_000);
      await pause(200);
      assert.equal(uploads, 0, 'a cancelled import sends nothing more');
      assert.equal(latest().slidesByDevice.watchos.length, 3);
      await watchSave(page, deck => deck.length === 5, () => importer.setInputFiles(files));
      await page.locator('[data-slide-id]').first().getByRole('button', { name: /^Screen 1 ·/ }).click();
      await page.clock.runFor(10_000);

      online = false;
      await page.evaluate(async () => {
        document.activeElement.blur();
        const blob = await new Promise((resolve) => document.createElement('canvas').toBlob(resolve));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([blob], 'capture.png', { type: 'image/png' }));
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      });
      await lost.waitFor();
      await page.locator('[data-slide-id]').nth(1).getByRole('button', { name: /^Screen 2 ·/ }).click();
      online = true;
      uploads = 0;
      await page.clock.runFor(62_000);
      await pause(200);
      assert.equal(uploads, 0, 'an image for a screen that was left is not sent');
      assert.ok(latest().slidesByDevice.watchos.every((s) => !s.imageElements?.length));
      await page.close();
    });
    await check('file drops stay in the editor and place an image on the pointed screen', async () => {
      const { page, latest } = await open();
      const initialURL = page.url();
      const canvas = page.locator('[data-editor-canvas]');
      const drop = (target, file = true) => target.evaluate(async (el, file) => {
        const dataTransfer = new DataTransfer();
        if (file) {
          const source = document.createElement('canvas');
          source.width = 120;
          source.height = 60;
          const blob = await new Promise((resolve) => source.toBlob(resolve));
          dataTransfer.items.add(new File([blob], 'drop.png', { type: 'image/png' }));
        } else dataTransfer.setData('text/plain', 'native text drag');
        const bounds = el.getBoundingClientRect();
        const fire = (type) => !el.dispatchEvent(new DragEvent(type, {
          dataTransfer, bubbles: true, cancelable: true,
          clientX: bounds.left + bounds.width * 0.45, clientY: bounds.top + bounds.height * 0.6,
        }));
        return [fire('dragover'), fire('drop')];
      }, file);
      assert.deepEqual(await drop(page.locator('main')), [true, true]);
      assert.deepEqual(await drop(page.locator('aside').first()), [true, true]);
      assert.deepEqual(await drop(canvas, false), [false, false]);
      assert.equal(page.url(), initialURL);
      const upload = page.waitForResponse('**/api/upload');
      await watchSave(page, deck => !!deck[1].imageElements?.length, async () => assert.deepEqual(await drop(canvas), [true, true]));
      assert.equal((await upload).status(), 200);
      await page.locator('main .rnd-selected').waitFor();
      const deck = () => latest().slidesByDevice.watchos;
      assert.equal(deck()[0].imageElements?.length ?? 0, 0);
      assert.equal(deck()[1].imageElements.length, 1);
      const [{ transform, src }] = deck()[1].imageElements;
      assert.ok(src.startsWith('/screenshots/uploaded/'));
      assert.ok(Math.abs(transform.x + transform.width / 2 - 422 * 0.35) < 3, JSON.stringify(transform));
      assert.equal(transform.width / transform.height, 2);
      await watchSave(page, deck => (deck[1].imageElements?.length ?? 0) === 0, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(deck()[1].imageElements?.length ?? 0, 0);
      await page.close();
    });
    await check('clipboard PNG becomes an undoable image layer only on its original screen', async () => {
      const { page, latest } = await open();
      const images = () => latest().slidesByDevice.watchos.flatMap((s) => s.imageElements || []);
      const paste = () => page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 900;
        canvas.height = 450;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([blob], 'capture.png', { type: 'image/png' }));
        return !document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      });
      let uploads = 0;
      let release;
      const delayed = new Promise((resolve) => { release = resolve; });
      await page.route('**/api/upload', async (route) => {
        uploads++;
        if (uploads === 2) await delayed;
        await route.fulfill({ json: { ok: true, path: '/screenshots/uploaded/0123456789abcdef.png' } });
      });
      await page.getByRole('textbox', { name: 'App name', exact: true }).focus();
      assert.equal(await paste(), false);
      await page.evaluate(() => document.activeElement.blur());
      await watchSave(page, deck => !!deck[0].imageElements?.length, async () => assert.equal(await paste(), true));
      await page.locator('main .rnd-selected').waitFor();
      assert.equal(uploads, 1);
      assert.equal(images().length, 1);
      const [{ src, transform }] = images();
      assert.equal(src, '/screenshots/uploaded/0123456789abcdef.png');
      assert.equal(transform.width / transform.height, 2);
      assert.ok(transform.x > 0 && transform.y > 0);
      assert.equal(latest().slidesByDevice.watchos[0].screenshot, '');
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 0, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(images().length, 0);
      const pending = page.waitForRequest('**/api/upload');
      await paste();
      await pending;
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      release();
      await pause(900);
      assert.equal(images().length, 0, 'a delayed paste must not land on another screen');
      await page.close();
    });
    await check('cut and paste preserves an inline PNG without base64 padding', async () => {
      const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII';
      const logo = { id: 'logo', src, fit: 'cover', transform: rect };
      const { page, latest } = await open(fixture({
        slidesByDevice: { watchos: [slide('Logo', { imageElements: [logo] })] },
      }), undefined, { permissions: ['clipboard-read', 'clipboard-write'] });
      await page.locator('main .rnd-editable:has(img[src^="data:image/png"])').click();
      await watchSave(page, deck => !deck[0].imageElements?.length, () => page.keyboard.press('ControlOrMeta+X'));
      await watchSave(page, deck => deck[0].imageElements?.length === 1, () => page.keyboard.press('ControlOrMeta+V'));
      assert.equal(latest().slidesByDevice.watchos[0].imageElements[0].src, src);
      await page.close();
    });
    await check('a copied upload survives a failed paste, retry and export in another project', async () => {
      const bytes = await require('sharp')({
        create: { width: 80, height: 40, channels: 3, background: '#2678ed' },
      }).png().toBuffer();
      const src = '/screenshots/uploaded/0123456789abcdef.png';
      const logo = { id: 'logo', src, fit: 'cover', transform: { ...rect, rotation: 30 } };
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const source = await context.newPage();
      // Serve the editor shell on another origin with an independent project and upload store.
      const origin = new URL(baseURL);
      const net = require('node:net');
      const proxy = net.createServer(client => {
        const upstream = net.connect(Number(origin.port), origin.hostname);
        client.on('error', () => upstream.destroy());
        upstream.on('error', () => client.destroy());
        client.pipe(upstream).pipe(client);
      });
      await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
      proxy.unref();
      source.on('close', () => proxy.close());
      await source.route('**' + src, route => route.fulfill({ contentType: 'image/png', body: bytes }));
      await source.route('**/api/project', route => route.fulfill({ json: { ok: true, state: fixture({
        slidesByDevice: { watchos: [slide('Logo', { imageElements: [logo] })] },
      }) } }));
      await source.goto('http://127.0.0.1:' + proxy.address().port);
      await source.locator('main .rnd-editable:has(img[src^="data:image/png"])').click();
      await source.keyboard.press('ControlOrMeta+C');

      assert.equal(await source.evaluate(() => navigator.clipboard.readText()), src);
      const target = fixture({ locales: ['en'], slidesByDevice: { watchos: [slide('Target')] } });
      const { page, latest } = await open(target, undefined, { context });
      const paste = () => page.keyboard.press('ControlOrMeta+V');
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      let release;
      const delayed = new Promise(resolve => { release = resolve; });
      await page.route('**/api/upload', async route => {
        await delayed;
        await route.fulfill({ status: 500, json: { ok: false, error: 'ENOSPC' } });
      }, { times: 1 });
      const first = page.waitForRequest(request => request.method() === 'POST' && /\/api\/(upload|project)$/.test(request.url()));
      await paste();
      const request = await first;
      assert.ok(request.url().endsWith('/api/upload'), 'paste must upload before saving a layer');
      assert.equal(request.postDataJSON().dataUrl, 'data:image/png;base64,' + bytes.toString('base64'));
      assert.ok(await undo.isDisabled());
      release();
      await page.getByText("The server couldn't save the image (ENOSPC)", { exact: true }).waitFor();
      assert.ok(await undo.isDisabled());
      assert.equal(latest().slidesByDevice.watchos[0].imageElements?.length ?? 0, 0);

      // Keep the destination store in memory so writing public/ can't trigger a dev reload.
      const path = '/screenshots/uploaded/fedcba9876543210.png';
      let stored;
      await page.route('**/api/upload', route => {
        stored = Buffer.from(route.request().postDataJSON().dataUrl.split(',')[1], 'base64');
        return route.fulfill({ json: { ok: true, path } });
      });
      await page.route('**' + path, route => route.fulfill({ contentType: 'image/png', body: stored }));
      await watchSave(page, deck => !!deck[0].imageElements?.length, paste);
      const [image] = latest().slidesByDevice.watchos[0].imageElements;
      assert.deepEqual(stored, bytes);
      assert.equal(image.src, path);
      assert.notEqual(image.src, src);
      assert.equal(image.fit, logo.fit);
      assert.equal(image.transform.rotation, 30);
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(image.transform[key] - rect[key]) < 0.01, key);
      }
      await source.close();
      await page.reload();
      await page.locator('main .rnd-editable img[src^="data:image/png"]').waitFor();
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export bundle', exact: true }).click();
      assert.equal(await (await download).failure(), null);
      await context.close();
    });
    await check('an image or text element is duplicated in place and pasted onto another screen', async () => {
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
      const page = await context.newPage();
      let state = fixture({
        slidesByDevice: {
          watchos: [slide('First'), slide('Second')],
          android: [slide('Android')],
        },
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/api/project', async (route) => {
        if (route.request().method() === 'POST') state = route.request().postDataJSON();
        await route.fulfill({ json: { ok: true, state } });
      });
      await page.goto(baseURL);
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      const images = (index = 0, device = 'watchos') => state.slidesByDevice[device][index].imageElements || [];
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Image', exact: true }).click());
      assert.equal(images().length, 1);
      await page.getByRole('slider', { name: 'Image rotation', exact: true }).fill('30');
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 2, () => page.getByRole('button', { name: 'Duplicate image element', exact: true }).click());
      assert.equal(images().length, 2);
      const [first, copy] = images();
      assert.notEqual(copy.id, first.id);
      assert.equal(copy.transform.rotation, 30);
      assert.equal(copy.transform.width, first.transform.width);
      assert.ok(copy.transform.x !== first.transform.x || copy.transform.y !== first.transform.y, 'the copy steps aside');
      assert.ok(copy.transform.zIndex > first.transform.zIndex, 'the copy lands on top');
      // The shortcut copies the selected element rather than the whole screen.
      await page.locator('main .rnd-selected').click();
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 3, () => page.keyboard.press('ControlOrMeta+D'));
      assert.equal(images().length, 3);
      assert.equal(state.slidesByDevice.watchos.length, 2);
      // Copy, open another screen, paste.
      await page.keyboard.press('ControlOrMeta+C');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      await watchSave(page, deck => (deck[1].imageElements?.length ?? 0) === 1, () => page.keyboard.press('ControlOrMeta+V'));
      assert.equal(images(1).length, 1);
      assert.equal(images(1)[0].transform.rotation, 30);
      assert.ok(!images().some((image) => image.id === images(1)[0].id), 'the pasted copy has its own id');
      assert.equal(images().length, 3, 'copying leaves the original');
      // Cut takes it off this screen, as one undoable step.
      await watchSave(page, deck => (deck[1].imageElements?.length ?? 0) === 0, () => page.keyboard.press('ControlOrMeta+X'));
      assert.equal(images(1).length, 0);
      await watchSave(page, deck => (deck[1].imageElements?.length ?? 0) === 1, () => page.getByRole('button', { name: 'Undo', exact: true }).click());
      assert.equal(images(1).length, 1);
      await watchSave(page, deck => (deck[1].imageElements?.length ?? 0) === 0, () => page.getByRole('button', { name: 'Redo', exact: true }).click());
      assert.equal(images(1).length, 0);
      // Pasting on another device scales it to that canvas.
      await page.getByRole('tab', { name: 'Android', exact: true }).click();
      await pause(400);
      await afterSave(page, p => p.slidesByDevice.android[0].imageElements?.length === 1, () => page.keyboard.press('ControlOrMeta+V'));
      assert.equal(images(0, 'android').length, 1);
      assert.ok(images(0, 'android')[0].transform.width !== first.transform.width, 'scaled to the Android canvas');
      // In a text field the clipboard is the browser's: pasting there adds no element.
      const name = page.getByRole('textbox', { name: 'App name', exact: true });
      await name.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+V');
      await pause(800);
      assert.equal(images(0, 'android').length, 1);
      await context.close();
    });
    await check('a duplicate of an overlay resting on the next screen stays beside it', async () => {
      // Watch screens are 422px wide: this image belongs to the first screen and sits wholly on the second.
      const far = { id: 'far', src: '', transform: { x: 470, y: 200, width: 120, height: 90, zIndex: 6 } };
      const { page, latest } = await open(
        fixture({ slidesByDevice: { watchos: [slide('First', { imageElements: [far] }), slide('Second'), slide('Third')] } }),
      );
      await page
        .locator('main .rnd-editable:not(:has([contenteditable]))')
        .getByRole('button', { name: 'Rotate element', exact: true })
        .focus();
      await watchSave(page, deck => (deck[0].imageElements?.length ?? 0) === 2, () => page.getByRole('button', { name: 'Duplicate image element', exact: true }).click());
      const [original, copy] = latest().slidesByDevice.watchos[0].imageElements;
      assert.deepEqual(original.transform, far.transform);
      // One step (3% of the screen's width) down and to the right of the original, not pulled back to the first screen.
      assert.ok(Math.abs(copy.transform.x - 483) < 1 && Math.abs(copy.transform.y - 213) < 1, JSON.stringify(copy.transform));
      await page.close();
    });
    await check('the editor turns dark on request, remembers it, and follows the system when asked', async () => {
      const { page } = await open();
      const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
      const choose = async (name) => {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitemradio', { name, exact: true }).click();
        await pause(200);
      };
      const panel = () => page.locator('aside').first().evaluate((node) => getComputedStyle(node).backgroundColor);
      assert.equal(await dark(), false);
      const light = await panel();
      await choose('Dark');
      assert.equal(await dark(), true);
      assert.notEqual(await panel(), light);
      assert.equal(await page.evaluate(() => localStorage.getItem('app-store-screenshots:appearance')), 'dark');
      // Set before the first paint on the next visit, so there is no light flash.
      await page.addInitScript(() => {
        new MutationObserver((_, observer) => {
          if (!document.body) return;
          window.darkAtFirstBody = document.documentElement.classList.contains('dark');
          observer.disconnect();
        }).observe(document, { childList: true, subtree: true });
      });
      await page.reload();
      await page.getByRole('button', { name: 'Export bundle', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.darkAtFirstBody), true);
      assert.equal(await dark(), true);
      await page.getByRole('button', { name: 'More', exact: true }).click();
      assert.equal(await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).getAttribute('aria-checked'), 'true');
      await page.keyboard.press('Escape');
      await choose('Match system');
      assert.equal(await dark(), false);
      await page.emulateMedia({ colorScheme: 'dark' });
      await pause(200);
      assert.equal(await dark(), true);
      await choose('Light');
      assert.equal(await dark(), false);
      await page.close();
    });
    assert.deepEqual(errors, [], 'Uncaught browser errors');
    assert.ok(passed + failures > 0, 'No matching checks');
    assert.equal(failures, 0, `${failures} UI checks failed`);
    console.log(`${passed} UI interaction groups passed in Google Chrome.`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
