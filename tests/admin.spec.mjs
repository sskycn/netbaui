import { test, expect } from '@playwright/test';

const root = process.env.NETBA_ADMIN_SITE || '/examples/applications/console/site/';
const key = 'netbaui.console.demo.v1';
const open = (page, path) => page.goto(root + path + '.html');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const menu = (page, id) => page.locator('.nb-menu [data-nb-id="' + id + '"]');

test('native navigation stays usable without scripts on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, 'index');
  await menu(page, 'devices').click();
  await expect(page.locator('h1')).toHaveText('设备列表');
  await expect(page.locator('[data-nb-sidebar-toggle]')).toBeHidden();
  await expect(page.locator('noscript')).toBeVisible();
  await menu(page, 'members').click();
  await expect(page.locator('h1')).toHaveText('团队成员');
});

test.describe('console', () => {
  test.use({ javaScriptEnabled: true, colorScheme: 'light' });

  test('all entry points load independently at each side of the breakpoint', async ({ page }, info) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (!response.ok()) errors.push(response.url()); });
    for (const name of ['devices', 'device', 'edit', 'create', 'index', 'alerts', 'members', 'profile', 'settings']) {
      const record = name === 'device' || name === 'edit';
      await page.goto(root + name + '.html' + (record ? '?id=17' : ''));
      expect(errors).toEqual([]);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('#theme')).toBeVisible();
      for (const width of [320, 390, 1023, 1024, 1440]) {
        await page.setViewportSize({ width, height: 860 });
        await expect(page.locator('.nb-sidebar')).toBeVisible({ visible: width >= 1024 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, name + ' at ' + width).toBeLessThanOrEqual(0);
        if (name === 'devices' && [390, 1440].includes(width)) {
          await page.screenshot({ path: info.outputPath(name + '-' + width + '.png'), fullPage: true });
        }
      }
    }
    expect(errors).toEqual([]);
  });

  test('desktop collapse, keyboard navigation and the mobile drawer share one sidebar', async ({ page }) => {
    await open(page, 'devices');
    const app = page.locator('.nb-app');
    const toggle = page.locator('[data-nb-sidebar-toggle]');
    const drawer = page.getByRole('dialog', { name: '主导航' });
    const group = menu(page, 'equipment-group');
    await expect(menu(page, 'devices')).toHaveAttribute('aria-current', 'page');
    await group.press('Space');
    await expect(menu(page, 'devices')).toBeHidden();
    await group.press('Enter');
    await expect(menu(page, 'devices')).toBeVisible();
    await toggle.click();
    await page.reload();
    await expect(app).toHaveAttribute('data-nb-collapsed', '');
    await page.setViewportSize({ width: 390, height: 820 });
    await expect(app).toHaveAttribute('data-nb-mobile', '');
    await toggle.press('Enter');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.nb-sidebar')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await toggle.click();
    await menu(page, 'alerts').click();
    await expect(page.locator('h1')).toHaveText('告警记录');
    await expect(drawer).toBeHidden();
    await page.setViewportSize({ width: 1024, height: 820 });
    await expect(app).toHaveAttribute('data-nb-collapsed', '');
    await page.locator('[data-nb-expand]').click();
    await expect(menu(page, 'alerts')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.nb-sidebar')).toHaveCount(1);
  });

  test('a draft survives a resize and a cancelled navigation inside the drawer', async ({ page }) => {
    await page.goto(root + 'edit.html?id=17');
    const field = page.locator('[name=name]');
    await field.fill('北区网关 · 草稿');
    await page.locator('.nb-app').evaluate(host => { host.style.inlineSize = '360px'; });
    await expect(page.locator('.nb-sidebar')).toBeHidden();
    await page.locator('[data-nb-sidebar-toggle]').click();
    await menu(page, 'members').click();
    await button(page, '继续编辑').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.nb-sidebar')).toBeHidden();
    await expect(field).toHaveValue('北区网关 · 草稿');
    await page.locator('.nb-app').evaluate(host => { host.style.inlineSize = ''; });
    await expect(menu(page, 'devices')).toBeVisible();
    await expect(field).toHaveValue('北区网关 · 草稿');
  });

  test('search, sort and filter survive detail, edit, refresh and back', async ({ page }) => {
    await open(page, 'devices');
    await page.locator('[data-state=offline]').click();
    const query = page.getByRole('searchbox');
    await query.fill('GW');
    await query.press('Enter');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await page.locator('#sort').click();
    const suffix = '?state=offline&q=GW&sort=asc';
    await expect(page).toHaveURL(root + 'devices.html' + suffix);
    await page.getByRole('cell', { name: '北区机房' }).click();
    await expect(page).toHaveURL(root + 'device.html' + suffix + '&id=17');
    await page.reload();
    await expect(page.locator('h1')).toHaveText('北区网关');
    await expect(menu(page, 'devices')).toHaveAttribute('aria-current', 'page');
    await page.locator('#edit').click();
    await expect(page.locator('.nb-breadcrumb li')).toHaveText(['设备列表', '北区网关', '编辑设备']);
    const name = page.locator('[name=name]');
    await name.fill('北区网关 B');
    await menu(page, 'members').click();
    await button(page, '继续编辑').click();
    await expect(name).toHaveValue('北区网关 B');
    await button(page, '保存').click();
    await expect(page.locator('h1')).toHaveText('北区网关 B');
    await page.locator('[data-list]').click();
    await expect(page).toHaveURL(root + 'devices.html' + suffix);
    await expect(query).toHaveValue('GW');
    await expect(page.locator('tbody tr')).toContainText('北区网关 B');
    await page.goBack();
    await expect(page.locator('h1')).toHaveText('北区网关 B');
    await page.locator('#edit').click();
    await name.fill('放弃');
    await page.locator('#cancel').click();
    await button(page, '放弃修改').click();
    await expect(page.locator('h1')).toHaveText('北区网关 B');
  });

  test('validate, add, paginate and delete a device', async ({ page }) => {
    await open(page, 'devices');
    await page.locator('#new').click();
    await button(page, '保存').click();
    await expect(page.locator('[name=name]')).toHaveAttribute('aria-invalid', 'true');
    await page.locator('[name=name]').fill('<b>试验网关</b>');
    await page.locator('[name=code]').fill('gw-017');
    await page.locator('[name=area]').fill('东区');
    await button(page, '保存').click();
    await expect(page.getByText('该设备编号已存在。').first()).toBeVisible();
    await page.locator('[name=code]').fill('gw-999');
    await button(page, '保存').click();
    await expect(page.locator('h1')).toHaveText('<b>试验网关</b>');
    await expect(page.locator('h1 b')).toHaveCount(0);
    await expect(page.locator('#record')).toContainText('GW-999');
    await expect(page.locator('#unread')).toHaveText('3');
    await page.locator('[data-list]').click();
    await button(page, '下一页').click();
    await expect(page).toHaveURL(root + 'devices.html?page=2');
    await page.locator('.device-link').click();
    await page.locator('.nb-breadcrumb a').click();
    await expect(page).toHaveURL(root + 'devices.html?page=2');
    await button(page, '上一页').click();
    await page.locator('.device-link').filter({ hasText: 'GW-999' }).click();
    await button(page, '删除设备').click();
    await button(page, '取消').click();
    await expect(page.locator('#remove')).toBeFocused();
    await button(page, '删除设备').click();
    await button(page, '删除').click();
    await expect(page).toHaveURL(root + 'devices.html');
    await expect(page.locator('tbody')).not.toContainText('GW-999');
    await expect(page.locator('#pages')).toBeHidden();
    await expect(page.locator('#unread')).toHaveText('2');
  });

  test('acknowledgements update the header and dashboard, leaving device state intact', async ({ page }) => {
    await open(page, 'index');
    await expect(page.locator('#pending .device-link')).toHaveCount(2);
    await page.locator('#bell').click();
    await button(page, '确认告警 · 北区网关').click();
    await expect(page.locator('#unread')).toHaveText('1');
    await page.reload();
    await expect(button(page, '已确认 · 北区网关')).toBeDisabled();
    await button(page, '确认告警 · 水压监测仪').click();
    await expect(page.locator('#unread')).toBeHidden();
    await menu(page, 'home').click();
    await expect(page.locator('#pending')).toContainText('暂无待处理告警');
    await page.getByText('查看离线设备').click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
  });

  test('manage members and change the signed-in profile', async ({ page }) => {
    await open(page, 'members');
    await expect(page.locator('[data-id=owner] button')).toHaveCount(0);
    await button(page, '添加成员').click();
    await page.locator('#member [name=name]').fill('小明');
    await button(page, '保存').click();
    await expect(page.locator('#members li')).toHaveCount(4);
    await button(page, '编辑 小明').click();
    await page.locator('#member select').selectOption('运维工程师');
    await button(page, '保存').click();
    await page.reload();
    await expect(page.locator('#members li').last()).toContainText('运维工程师');
    await button(page, '移除 小明').click();
    await button(page, '移除').click();
    await expect(page.locator('#members li')).toHaveCount(3);
    await page.locator('.account').click();
    await page.locator('[name=name]').fill('小李');
    await button(page, '保存资料').click();
    await expect(page.locator('.account')).toContainText('小李');
    await menu(page, 'members').click();
    await expect(page.locator('[data-id=owner]')).toContainText('小李');
  });

  test('preferences persist and reset affects only this demo', async ({ page }) => {
    await open(page, 'settings');
    await page.evaluate(() => localStorage.setItem('other', 'keep'));
    const workspace = page.locator('[name=workspace]');
    await workspace.fill('测试园区');
    await page.locator('#theme').click();
    await expect(workspace).toHaveValue('测试园区');
    await expect(page.locator('[name=theme]')).toHaveValue('dark');
    await button(page, '取消修改').click();
    await expect(workspace).toHaveValue('云栖产业园');
    await expect(page.locator('[name=theme]')).toHaveValue('dark');
    await workspace.fill('新园区');
    await page.locator('[name=density]').selectOption('compact');
    await button(page, '保存设置').click();
    await expect(page.locator('#feedback')).toBeVisible();
    await menu(page, 'home').click();
    await expect(page.locator('html')).toHaveAttribute('data-nb-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-nb-density', 'compact');
    await expect(page.locator('.workspace')).toHaveText('新园区');
    await menu(page, 'settings').click();
    await button(page, '恢复示例数据').click();
    await button(page, '恢复').click();
    await expect(workspace).toHaveValue('云栖产业园');
    expect(await page.evaluate(() => localStorage.getItem('other'))).toBe('keep');
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
  });

  test('invalid links, stale writes and corrupt browser data have a way back', async ({ page }) => {
    await page.goto(root + 'device.html?id=missing&state=offline&page=99&extra=ignored');
    await expect(page.locator('h1')).toHaveText('找不到这台设备');
    await page.getByRole('link', { name: '返回列表' }).click();
    await expect(page).toHaveURL(root + 'devices.html?state=offline');
    await page.getByRole('searchbox').fill('not-found');
    await button(page, '搜索').click();
    await page.getByText('清除筛选').click();
    await expect(page.locator('tbody tr')).toHaveCount(6);
    await page.evaluate(key => localStorage.setItem(key, '{'), key);
    await page.locator('#theme').click();
    await expect(page.locator('#problem')).toContainText('其他页面更新');
    await menu(page, 'settings').click();
    await expect(page.locator('#problem')).toContainText('本地数据不可用');
    await button(page, '恢复示例数据').click();
    await button(page, '恢复').click();
    await expect(page.locator('#problem')).toBeHidden();
  });
});
