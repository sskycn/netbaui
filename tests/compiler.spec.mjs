import { test, expect } from '@playwright/test';

const site = process.env.NETBA_SITE || 'http://127.0.0.1:4187/';
const issues = new WeakMap();
test.beforeEach(({ page }) => {
  const errors = [];
  issues.set(page,errors);
  page.on('pageerror',error => errors.push(error.message));
  page.on('console',entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  page.on('response',response => { if (response.status() >= 400) errors.push(response.url()); });
  page.on('requestfailed',request => {
    if (!/abort|cancel/i.test(request.failure()?.errorText ?? '')) errors.push(request.url());
  });
});
test.afterEach(({ page }) => expect(issues.get(page)).toEqual([]));

test('compiled static page and handwritten controls match with scripts disabled', async ({ page }) => {
  const requests = [];
  page.on('request',r => { if (r.resourceType() === 'script') requests.push(r.url()); });
  const controls = [];
  await page.emulateMedia({reducedMotion:'reduce'});
  for (const path of ['native.html','index.html']) {
    await page.mouse.move(0,0);
    await page.goto(site + path);
    const field = page.getByLabel('Farm name');
    await page.getByText('Farm name',{exact:true}).click();
    await expect(field).toBeFocused();
    await page.getByRole('button').click();
    await expect(field).toBeFocused();
    expect(await field.evaluate(n => n.validity.valueMissing)).toBe(true);
    controls.push(await page.evaluate(() => ['input','button','.nb-card'].map(selector => {
      const node = document.querySelector(selector);
      const rect = node.getBoundingClientRect();
      return [node.tagName, node.type, node.required, node.className, rect.x, rect.width, rect.height,
        getComputedStyle(node).backgroundColor];
    })));
    await field.fill('Green');
    await page.getByRole('button').click();
    await expect(page).toHaveURL(/\?farm=Green$/);
  }
  expect(controls[0]).toEqual(controls[1]);
  await page.goto(site + 'static/index.html');
  await expect(page.getByText('120 ha')).toBeVisible();
  await expect(page.locator('footer.nb-app-footer')).toHaveText('Updated in June');
  await page.getByText('Learn more').click();
  await expect(page.locator('footer')).toHaveText('Field guide · 2026');
  expect(requests).toEqual([]);
});

test.describe('standalone compiler output', () => {
  test.use({ javaScriptEnabled:true });
  test('native modules bind once, support keyboard navigation and retain scoped styling', async ({ page }) => {
    await page.goto(site + 'interactive.html');
    await page.evaluate(() => {
      window.transitions = [];
      for (const type of ['nb:open','nb:close']) document.addEventListener(type, e => {
        if (e.target.id === 'edit') window.transitions.push(type);
      });
    });
    const trigger = page.getByText('Add site',{exact:true}).first();
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog',{name:'Add site'});
    const field = page.getByLabel('Site name');
    await expect(dialog).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription('Choose a unique name');
    expect(await field.evaluate(n => getComputedStyle(n).getPropertyValue('--nb-scheme').trim())).toBe('dark');
    await page.getByText('Save',{exact:true}).click();
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => window.transitions)).toEqual(['nb:open','nb:close']);
    await page.getByRole('tab',{name:'Overview'}).press('ArrowRight');
    await expect(page.getByText('Last update')).toBeVisible();
    await page.getByText('Details',{exact:true}).click();
    await page.getByText('Notes',{exact:true}).click();
    await expect(page.locator('details[open]')).toHaveCount(1);
    await page.getByText('Help',{exact:true}).click();
    await expect(page.getByText('Choose a site.')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByText('Filters',{exact:true}).first().click();
    await page.getByText('Done',{exact:true}).click();
    await page.getByText('Actions',{exact:true}).press('ArrowDown');
    await expect(page.getByRole('menuitem')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/static\/index.html$/);
  });

  test('searchable options enhance a native select through the application API', async ({ page }) => {
    await page.goto(site + 'select.html');
    const combo = page.getByRole('combobox',{name:'Crop'});
    await expect(combo).toHaveAttribute('aria-autocomplete','list');
    await combo.fill('Ri');
    await page.getByRole('option',{name:'Rice'}).click();
    await expect(page.locator('select')).toHaveValue('rice');
    await page.getByRole('button',{name:'Save'}).click();
    await expect(page).toHaveURL(/\?crop=rice$/);
  });

  test('fictional Agri pages consume real table options, form, list and detail adapters', async ({ page }) => {
    await page.goto(site + 'agri/');
    await expect(page.locator('.nb-metric')).toHaveCount(4);
    await page.getByRole('link',{name:'农场管理'}).click();
    const rows = page.locator('tbody tr');
    await expect(rows).toHaveCount(3);
    await page.getByRole('button',{name:/面积/}).click();
    await expect(rows.first()).toContainText('白露茶园');
    await page.getByRole('link',{name:'白露茶园'}).click();
    await expect(page.locator('dd').first()).toHaveText('42');
    await page.getByRole('link',{name:'设备管理'}).click();
    await page.getByRole('searchbox').fill('水泵');
    await page.getByRole('searchbox').press('Enter');
    await expect(rows).toHaveCount(1);
    await page.getByRole('link',{name:'工作区设置'}).click();
    await expect(page.getByRole('button',{name:'保存'})).toBeVisible();
    await page.getByLabel('工作区名称').fill('山谷');
    await expect(page.getByLabel('工作区名称')).toHaveValue('山谷');
    await page.getByRole('button',{name:'保存'}).click();
    await expect(page.locator('#result')).toContainText('已保存');
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('example.preferences')).name)).toBe('山谷');
    await page.reload();
    await expect(page.getByLabel('工作区名称')).toHaveValue('山谷');
  });

  for (const width of [360,768,1280,1920]) test('responsive compiler pages ' + width, async ({ page },info) => {
    await page.setViewportSize({width,height:900});
    for (const path of ['agri/farms.html','interactive.html','agri/index.html']) {
      await page.goto(site + path);
      if (path.includes('farms')) await expect(page.locator('tbody tr')).toHaveCount(3);
      if (path.includes('index')) await expect(page.locator('.nb-metric')).toHaveCount(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth),path).toBeLessThanOrEqual(width + 1);
    }
    await page.screenshot({path:info.outputPath('agri-' + width + '.png'),animations:'disabled'});
    if (width < 1024) {
      await page.locator('[data-nb-sidebar-toggle]').click();
      await expect(page.getByRole('dialog').getByText('农场管理')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-nb-sidebar-toggle]')).toBeFocused();
    }
  });
});
