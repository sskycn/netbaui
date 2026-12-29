import { test, expect } from '@playwright/test';

const root = process.env.NETBA_SHELL_SITE || '/examples/applications/shell/site/';
const home = page => page.getByRole('link', { name: '工作台', exact: true });
const picker = page => page.getByRole('combobox', { name: '界面主题' });

test('the blank workbench has native navigation and no inactive controls without scripts', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(root);
  await expect(page.getByRole('main')).toHaveText('工作台');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('工作台');
  await expect(page.locator('[data-nb-sidebar-toggle]')).toBeHidden();
  await expect(page.locator('#theme')).toBeHidden();
  await home(page).click();
  await expect(page).toHaveURL(/\/index\.html$/);
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
});

test.describe('blank App Shell', () => {
  test.use({ javaScriptEnabled: true, colorScheme: 'light' });

  test('one sidebar supports desktop collapse, mobile keyboard focus and teardown', async ({ page }, info) => {
    await page.goto(root);
    const app = page.locator('.nb-app');
    const toggle = page.getByRole('button', { name: '切换导航' });
    const drawer = page.getByRole('dialog', { name: '主导航' });
    await expect(page).toHaveTitle('工作台 · 管理后台');
    await expect(page.locator('.nb-menu a')).toHaveCount(1);
    await expect(home(page)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('main > *')).toHaveCount(1);
    await page.screenshot({ path: info.outputPath('workbench.png') });
    await page.locator('.nb-skip').press('Enter');
    await expect(page.locator('main')).toBeFocused();
    await toggle.press('Space');
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(home(page)).toBeHidden();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(app).toHaveAttribute('data-nb-mobile', '');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await toggle.press('Enter');
    await expect(drawer).toBeVisible();
    await expect(home(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.setViewportSize({ width: 1024, height: 720 });
    await expect(app).toHaveAttribute('data-nb-collapsed', '');
    await page.locator('[data-nb-expand]').press('Enter');
    await expect(toggle).toBeFocused();
    await expect(home(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await expect(page.locator('.nb-sidebar')).toHaveCount(1);
    await expect(page.locator('dialog, [data-nb-ready]')).toHaveCount(0);
  });

  test('system colors follow the OS and explicit preferences survive navigation', async ({ page }, info) => {
    await page.goto(root);
    const theme = picker(page);
    const html = page.locator('html');
    await expect(theme).toHaveValue('system');
    await expect(html).toHaveCSS('color-scheme', 'light');
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveCSS('color-scheme', 'dark');
    await theme.selectOption('light');
    await home(page).click();
    await expect(theme).toHaveValue('light');
    await expect(html).toHaveCSS('color-scheme', 'light');
    await theme.selectOption('dark');
    await page.goBack();
    await expect(theme).toHaveValue('dark');
    await expect(html).toHaveAttribute('data-nb-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    await expect(html).toHaveCSS('color-scheme', 'dark');
    await page.setViewportSize({ width: 390, height: 820 });
    await expect(page.locator('.nb-sidebar')).toBeHidden();
    await page.screenshot({ path: info.outputPath('mobile-dark.png') });
    await theme.selectOption('system');
    await expect(html).toHaveCSS('color-scheme', 'light');
    expect(await page.evaluate(() => Object.values(localStorage).map(value => JSON.parse(value))))
      .toEqual([{ theme: 'system', collapsed: false }]);
  });

  test('blocked storage still allows theme changes and navigation', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
    });
    await page.goto(root);
    await picker(page).selectOption('dark');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await page.locator('[data-nb-sidebar-toggle]').click();
    await expect(home(page)).toBeHidden();
    await page.reload();
    await expect(picker(page)).toHaveValue('system');
    await expect(home(page)).toBeVisible();
    expect(errors).toEqual([]);
  });
});
