import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const pages = ['showcase', 'minimal', 'forms', 'dashboard', 'agri'];
const visit = (page, name) => page.goto('/examples/' + name + '/');
const css = readFileSync('dist/netbaui.min.css', 'utf8');

for (const width of [360, 768, 1280, 1920]) {
  test('static examples at ' + width, async ({ page, browserName }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const failures = [];
    page.on('response', response => {
      if (response.status() >= 400) failures.push(response.url());
    });
    for (const name of pages) {
      await visit(page, name);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('body.nb-body')).toHaveCSS('font-size', '14px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
      const issues = await page.evaluate(() => {
        const bad = [];
        for (const input of document.querySelectorAll('input, select, textarea, button')) {
          if (!input.labels?.length && !input.getAttribute('aria-label') && !input.textContent.trim()) bad.push(input.outerHTML);
          if (input.getAttribute('aria-describedby')?.split(' ').some(id => !document.getElementById(id))) bad.push(input.id);
        }
        for (const table of document.querySelectorAll('table')) {
          if (!table.caption || table.querySelector('th:not([scope])')) bad.push('table');
        }
        for (const a of document.querySelectorAll('a[href^="#"]')) {
          if (!document.getElementById(a.hash.slice(1))) bad.push(a.hash);
        }
        return bad;
      });
      expect(issues, name).toEqual([]);
      if (name === 'showcase') await expect(page.locator('.tools')).toBeHidden();
      if (width === 360 && ['showcase', 'dashboard', 'agri'].includes(name)) {
        const region = page.locator('.nb-table-scroll');
        expect(await region.evaluate(el => el.scrollWidth > el.clientWidth)).toBeTruthy();
        await region.focus();
        await expect(region).toBeFocused();
        if (browserName === 'webkit') {
          await region.hover();
          await page.mouse.wheel(120, 0);
        } else {
          await page.keyboard.press('ArrowRight');
        }
        await expect.poll(() => region.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
      }
      if (browserName === 'chromium' && width !== 1920) {
        await page.evaluate(() => {
          document.activeElement.blur();
          document.querySelector('.nb-table-scroll')?.scrollTo(0, 0);
          window.scrollTo(0, 0);
        });
        await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: name !== 'showcase' });
      }
    }
    expect(failures).toEqual([]);
  });
}

test('native validation, selection, keyboard, reset and submission', async ({ page }) => {
  await visit(page, 'forms');
  const submit = page.getByRole('button', { name: 'Submit' });
  await submit.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#name')).toBeFocused();
  await page.locator('#name').fill('Alex');
  await page.keyboard.press('Tab');
  await expect(page.locator('#email')).toBeFocused();
  await expect(page.locator('#email')).toHaveCSS('outline-style', 'solid');
  await page.locator('#email').fill('alex@example.com');
  await page.locator('#password').pressSequentially('fictional');
  await page.locator('select').selectOption({ label: 'Engineering' });
  await expect(page.locator('select')).toHaveValue('Engineering');
  const box = page.getByRole('checkbox');
  await box.check();
  await expect(box).toBeChecked();
  const toggle = page.getByRole('switch');
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(toggle).toBeChecked();
  await expect(box).not.toBeChecked();
  await page.locator('#name').fill('Alex');
  await page.locator('#email').fill('alex@example.com');
  await page.locator('#password').pressSequentially('fictional');
  await page.getByLabel('Daily').press('ArrowRight');
  await expect(page.getByLabel('Weekly')).toBeChecked();
  await expect(page.getByLabel('Daily')).not.toBeChecked();
  await submit.press('Enter');
  await expect(page).toHaveURL(/\?frequency=weekly#validated$/);
});

test('standalone copy, host isolation, default sizes and disabled controls', async ({ page, browserName }) => {
  await page.setContent('<!doctype html><style>button { margin: 7px } p { color: teal }</style><p>Host</p><button>Host</button><input>');
  const snapshot = () => page.evaluate(() => [...document.body.children].map(el => {
    const s = getComputedStyle(el);
    return [s.color, s.margin, s.backgroundColor, s.boxSizing, s.font, s.colorScheme, el.offsetHeight];
  }));
  const before = await snapshot();
  await page.evaluate(style => {
    document.head.appendChild(document.createElement('style')).textContent = style;
  }, css);
  expect(await snapshot()).toEqual(before);
  await visit(page, 'showcase');
  for (const control of await page.locator(':disabled').all()) {
    await expect(control).toBeDisabled();
    await control.focus();
    await expect(control).not.toBeFocused();
  }
  const box = page.locator('.nb-checkbox').first();
  await box.evaluate(input => { input.indeterminate = true; });
  await expect(page.locator('.nb-checkbox:indeterminate')).toHaveCount(1);
  await box.click();
  await expect(page.locator('.nb-checkbox:indeterminate')).toHaveCount(0);
  const buttons = page.locator('#buttons .nb-flex').last().locator('button');
  for (const [i, height] of [30, 36, 44].entries()) await expect(buttons.nth(i)).toHaveCSS('height', height + 'px');
  const selects = page.locator('#select select');
  for (const [i, height] of [30, 36, 44].entries()) await expect(selects.nth(i)).toHaveCSS('height', height + 'px');
  await buttons.nth(0).focus();
  // macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
  await expect(buttons.nth(1)).toBeFocused();
  await expect(buttons.nth(1)).toHaveCSS('outline-style', 'solid');
});

test('nested schemes, native colors, brand, motion and density', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setContent(`<!doctype html><style>${css}</style>
    <div class="nb-card" id="default">Default</div>
    <div class="nb-card" data-nb-theme="system" data-nb-density="compact" id="outer">
      <button class="nb-button">Compact</button>
      <div class="nb-card" data-nb-theme="light" data-nb-density="comfortable" id="inner">
        <input class="nb-input">
        <div class="nb-card" data-nb-theme="dark" data-nb-density="normal" id="deep"><input class="nb-input"></div>
      </div>
    </div>`);
  const light = 'rgb(255, 255, 255)';
  const dark = 'rgb(25, 34, 51)';
  await expect(page.locator('#default')).toHaveCSS('background-color', light);
  await expect(page.locator('#outer')).toHaveCSS('background-color', dark);
  await expect(page.locator('#inner')).toHaveCSS('background-color', light);
  await expect(page.locator('#deep')).toHaveCSS('background-color', dark);
  await expect(page.locator('#deep input')).toHaveCSS('color-scheme', 'dark');
  await expect(page.locator('button')).toHaveCSS('height', '30px');
  await expect(page.locator('button')).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('#inner > input')).toHaveCSS('height', '44px');
  await expect(page.locator('#deep input')).toHaveCSS('height', '36px');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('#outer')).toHaveCSS('background-color', light);
  await visit(page, 'agri');
  await expect(page.locator('.nb-button-primary')).toHaveCSS('background-color', 'rgb(19, 116, 76)');
  await page.getByRole('combobox', { name: 'Status' }).selectOption('review');
  await expect(page.locator('tbody tr:visible')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('tbody tr:visible')).toHaveCount(4);
});

test('text scaling and viewport reflow at 200%', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 450 });
  for (const name of pages) {
    await visit(page, name);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(640);
  }
});

test('text, boundary and focus contrast in both themes', async ({ page }) => {
  // Apply the preference before first paint so WebKit never samples a
  // partly transitioned button when measuring foreground/background contrast.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await visit(page, 'showcase');
  for (const theme of ['light', 'dark']) {
    const failures = await page.evaluate(scheme => {
      document.documentElement.dataset.nbTheme = scheme;
      const ctx = document.createElement('canvas').getContext('2d');
      function luminance(value) {
        ctx.fillStyle = value;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, c => {
          const x = c / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return r * .2126 + g * .7152 + b * .0722;
      }
      const issues = [];
      const surface = getComputedStyle(document.body).backgroundColor;
      function check(name, fg, bg, threshold) {
        const a = luminance(fg), b = luminance(bg);
        const ratio = (Math.max(a,b) + .05) / (Math.min(a,b) + .05);
        if (ratio < threshold) issues.push({ name, scheme, fg, bg, ratio });
      }
      for (const node of document.querySelectorAll('#buttons button:enabled, .nb-tag, .nb-badge, .nb-alert, .nb-secondary, .nb-help, .nb-error, .nb-link')) {
        const s = getComputedStyle(node);
        check(node.className, s.color, s.backgroundColor === 'rgba(0, 0, 0, 0)' ? surface : s.backgroundColor, 4.5);
      }
      const field = document.querySelector('#input input');
      check('border', getComputedStyle(field).borderTopColor, surface, 3);
      field.focus();
      check('focus', getComputedStyle(field).outlineColor, surface, 3);
      return issues;
    }, theme);
    expect(failures).toEqual([]);
  }
});

test.describe('optional showcase controls', () => {
  test.use({ javaScriptEnabled: true });
  test('switch theme, density and inspect native examples', async ({ page }, info) => {
    await visit(page, 'showcase');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.getByLabel('Density').selectOption('compact');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(25, 34, 51)');
    await expect(page.locator('#buttons button').first()).toHaveCSS('height', '30px');
    await page.screenshot({ path: info.outputPath('dark.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.locator('header')).toHaveCSS('height', '60px');
    await page.screenshot({ path: info.outputPath('mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.locator('nav a[href="#buttons"]').click();
    await page.locator('#buttons summary').click();
    await expect(page.locator('#buttons pre')).toBeVisible();
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await page.getByLabel('Density').selectOption('comfortable');
    await expect(page.locator('#buttons button').first()).toHaveCSS('height', '44px');
  });
});

test('forced colors keep switch position and focus visible', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium forced-colors emulation');
  await page.emulateMedia({ forcedColors: 'active' });
  await visit(page, 'forms');
  const toggle = page.getByRole('switch');
  await expect(toggle).toHaveCSS('justify-content', 'flex-end');
  await toggle.press('Space');
  await expect(toggle).toHaveCSS('outline-style', 'solid');
  await expect(toggle).not.toHaveCSS('justify-content', 'flex-end');
  expect(await toggle.evaluate(input => getComputedStyle(input, '::before').backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
});

test('keyboard focus contrasts with the adjacent App Shell surface and selected option', async ({ page, browserName }) => {
  await visit(page, 'minimal');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setContent('<link rel="stylesheet" href="/dist/netbaui.min.css">' +
    '<div class="nb-app"><button class="nb-button nb-button-primary">Save</button>' +
    '<div role="option" class="nb-option" aria-selected="true" data-active>Saved</div></div>');
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('button')).toBeFocused();
  for (const theme of ['light', 'dark']) {
    const ratios = await page.evaluate(theme => {
      document.documentElement.dataset.nbTheme = theme;
      const style = selector => getComputedStyle(document.querySelector(selector));
      function luminance(color) {
        const [r, g, b] = color.match(/\d+/g).map(channel => {
          const x = Number(channel) / 255;
          return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
      }
      function contrast(style, background) {
        const a = luminance(style.outlineColor), b = luminance(background);
        return (Math.max(a,b) + .05) / (Math.min(a,b) + .05);
      }
      const button = style('button'), option = style('.nb-option');
      return [parseFloat(button.outlineOffset), parseFloat(button.outlineWidth), parseFloat(option.outlineWidth),
        contrast(button, style('.nb-app').backgroundColor), contrast(option, option.backgroundColor)];
    }, theme);
    expect(ratios.slice(0, 3)).toEqual([2, 2, 2]);
    for (const ratio of ratios.slice(3)) expect(ratio).toBeGreaterThanOrEqual(3);
  }
  if (browserName === 'chromium') {
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(page.locator('.nb-option')).toHaveCSS('outline-style', 'dashed');
    await expect(page.getByRole('button')).toHaveCSS('outline-style', 'solid');
  }
});
