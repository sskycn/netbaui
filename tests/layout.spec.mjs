import { test, expect } from '@playwright/test';

const root = '/examples/applications/';
const widths = [320, 360, 390, 768, 1024, 1280, 1440, 1920];

test('native shells and navigation without scripts', async ({ page }) => {
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(root);
    await expect(page.locator('.nb-sidebar a').first()).toBeVisible();
    await expect(page.locator('[data-nb-sidebar-toggle]')).toBeHidden();
    await page.getByText('Agri', { exact: true }).click();
    await expect(page).toHaveURL(/agri\/index.html/);
    await page.getByRole('link', { name: '农场管理' }).click();
    await expect(page.locator('h1')).toHaveText('农场管理');
    await page.goto(root + 'patterns.html');
    await expect(page.locator('.nb-app')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test.describe('application components', () => {
  test.use({ javaScriptEnabled: true });

  for (const width of widths) test('demo pages at ' + width, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 860 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
    const pages = {
      agri: 'index farms farm plots devices device members settings',
      admin: 'index users organizations roles apps settings login register recover 403 404'
    };
    for (const [brand, routes] of Object.entries(pages)) {
      for (const route of routes.split(' ')) {
        await page.goto(root + brand + '/' + route + '.html');
        expect(errors).toEqual([]);
        await expect(page.locator('h1')).toBeVisible();
        if (route === 'index') {
          await expect(page.locator('.nb-metric[aria-busy=true]')).toHaveCount(0);
          await expect(page.locator('.nb-sidebar')).toBeVisible({ visible: width >= 1024 });
          await expect(page.locator('[aria-current="page"].nb-menu-item')).toHaveCount(1);
          if (width === 390 || width === 1440) {
            await page.locator('#theme').click();
            await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished)));
          }
          await page.screenshot({ path: info.outputPath(brand + '.png') });
        }
        if (route === 'farms' || route === 'users') {
          await expect(page.locator('tbody tr')).toHaveCount(5);
          if ([320, 768, 1280].includes(width)) await page.screenshot({ path: info.outputPath(route + '.png') });
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(overflow, brand + '/' + route).toBeLessThanOrEqual(1);
      }
    }
    expect(errors).toEqual([]);
  });

  test('responsive drawer, active links, focus, state, backdrop and scrolling', async ({ page }) => {
    await page.goto(root + 'agri/farms.html');
    const button = page.locator('[data-nb-sidebar-toggle]');
    const side = page.locator('.nb-sidebar');
    const search = page.locator('input[type=search]');
    await search.fill('农场');
    await page.evaluate(() => { window.field = document.querySelector('input[type=search]'); });
    await button.click();
    await expect(side).toHaveCSS('width', '64px');
    await expect(side.locator('nav')).toBeHidden();
    await side.locator('[data-nb-expand]').click();
    await expect(side).toHaveCSS('width', '224px');
    await page.setViewportSize({ width: 360, height: 650 });
    await expect(side).toBeHidden();
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog[open] .nb-sidebar')).toHaveCount(1);
    await expect(page.locator('[data-nb-close]')).toBeFocused();
    await expect(side.locator('[aria-current=page]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
    await button.click();
    await page.mouse.click(355, 220);
    await expect(side).toBeHidden();
    await button.click();
    await page.setViewportSize({ width: 1280, height: 840 });
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(side).toBeVisible();
    await expect(search).toHaveValue('农场');
    expect(await page.evaluate(() => field.isConnected && document.documentElement.style.overflow === '')).toBe(true);
  });

  test('independent shell dimensions, reinitialization and teardown', async ({ page }) => {
    await page.goto(root + 'patterns.html');
    expect(await page.evaluate(async () => {
      const { createAppLayout } = await import('/dist/components/app-layout.js');
      const [one, two, , four] = document.querySelectorAll('.nb-app');
      one.style.setProperty('--nb-sidebar-width', '186px');
      const a = createAppLayout(one), b = createAppLayout(two), c = createAppLayout(four);
      const width = one.querySelector('aside').offsetWidth;
      a.toggle();
      const result = [width, a === createAppLayout(one), a.getState().collapsed, b.getState().collapsed];
      a.destroy(); a.destroy(); b.destroy(); c.destroy();
      return [...result, one.querySelectorAll('dialog,button').length, one.hasAttribute('data-nb-ready')];
    })).toEqual([186, true, true, false, 0, false]);
  });

  test('lazy menu paths, accordion, interception, updates and URL policy', async ({ page }) => {
    await page.goto('/examples/minimal/');
    const values = await page.evaluate(async () => {
      const { createMenu, createBreadcrumb } = await import('/dist/netbaui-layout.min.js');
      const nav = document.createElement('nav'), crumbs = document.createElement('nav');
      document.body.append(nav, crumbs);
      const items = ['A','B'].map(id => ({ id, label: id, children: [
        { id: id + 1, label: '<b>Data</b>', href: '#detail', badge: 0 },
        { id: id + 2, label: 'Unavailable', disabled: true }
      ] }));
      items.push({ id: 'web', label: 'Web', href: 'https://example.org/', target: '_blank' });
      window.visits = [];
      const menu = window.menu = createMenu(nav, { items, active: 'A1', accordion: true,
        onNavigate(item, e) { e.preventDefault(); visits.push(item.id); } });
      const breadcrumb = createBreadcrumb(crumbs, { items: menu.getPath('A1') });
      const before = nav.querySelectorAll('a').length;
      const cyclic = { id: 'x', label: 'X' };
      cyclic.children = [cyclic];
      let rejected = 0;
      for (const test of [[items[0], items[0]], [cyclic], [{ id: 'x', label: 'X', children: 1 }],
        [{ id: 'x', label: 'X', href: ' java\nscript:alert(1)' }]]) {
        try { menu.setItems(test); } catch { rejected++; }
      }
      nav.querySelector('a').dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
      return [before, rejected, nav.querySelector('a[target]').rel, nav.querySelectorAll('b').length,
        crumbs.querySelector('[aria-current]').textContent, nav.querySelector('.nb-badge').textContent,
        menu.setActive('A2'), menu.getActive(), visits.length];
    });
    expect(values).toEqual([3, 4, 'noopener noreferrer', 0, '<b>Data</b>', '0', false, 'A1', 0]);
    await page.getByRole('button', { name: 'B', exact: true }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'A', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Tab');
    // WebKit on macOS can skip links with the default Tab preference.
    const link = page.locator('a.nb-menu-item[href="#detail"]:visible');
    if (!await link.evaluate(node => node.matches(':focus'))) await link.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => {
      menu.setItems([{ id: 0, label: 'Updated', href: './' }]);
      menu.setActive(0);
      const current = menu.getActive();
      menu.clearActive();
      menu.destroy();
      return [visits, current, document.querySelectorAll('.nb-menu-item').length];
    })).toEqual([['B1'], 0, 0]);
  });

  test('native anchors, active synchronization and history', async ({ page }) => {
    await page.goto(root);
    await page.evaluate(async () => {
      const { createMenu } = await import('/dist/components/menu.js');
      createMenu('.nb-menu').setActive('admin/index.html');
    });
    await page.locator('.nb-menu a[aria-current]').click();
    await expect(page).toHaveURL(/admin\/index.html$/);
    await page.goBack();
    await expect(page.locator('#main h1')).toHaveText('Sites');
  });
});

test.describe('compositions', () => {
  test.use({ javaScriptEnabled: true });
  test('list requests once, preserves caller-owned instances and cancels owned work', async ({ page }) => {
    await page.goto('/examples/minimal/');
    expect(await page.evaluate(async () => {
      const { createListPage } = await import('/dist/components/list-page.js');
      const { createTable } = await import('/dist/components/table.js');
      const host = document.createElement('div'), before = document.createElement('p');
      document.body.append(before, host);
      let count = 0, pending, resolve;
      const columns = [{ field: 'id', title: 'Identifier' }];
      const loaded = new Promise(done => host.addEventListener('nb:load', done, { once: true }));
      const instance = createListPage(host, { title: 'Jobs', before, after: 'End',
        table: { columns, rowKey: 'id', search: {}, dataSource(query, { signal }) {
          count++;
          if (count === 1) return { rows: [{ id: 1 }], total: 1 };
          pending = signal;
          return new Promise(done => { resolve = done; });
        } } });
      await loaded;
      const heading = host.querySelector('h1');
      const result = [count, instance.getState().total, instance === createListPage(host)];
      instance.refresh();
      result.push(count, host.querySelector('h1') === heading);
      instance.destroy(); instance.destroy();
      resolve({ rows: [{ id: 2 }], total: 1 });
      await Promise.resolve();
      result.push(pending.aborted, host.childNodes.length, before.nextSibling === host);
      const node = document.createElement('table');
      host.append(node);
      const table = createTable(node, { columns, data: [{ id: 3 }] });
      createListPage(host, { title: 'Table', tableInstance: table }).destroy();
      result.push(table.getState().total, node.isConnected);
      table.destroy();
      return result;
    })).toEqual([1, 1, true, 2, true, true, 0, true, 1, true]);
  });

  test('detail values, dashboard identity, form validation and cancellation', async ({ page }) => {
    await page.goto('/examples/minimal/');
    expect(await page.evaluate(async () => {
      const { createDetailPage, createDashboard, createFormPage } = await import('/dist/netbaui-pages-core.js');
      const { createForm } = await import('/dist/components/form.js');
      const host = document.createElement('div');
      document.body.append(host);
      const p = createDetailPage(host, { sections: [{ fields: ['a','b','c','d'].map(field => ({ label: field, field })) }] });
      p.setData({ a: 0, b: false, c: '<b>Text</b>' });
      const result = [...host.querySelectorAll('dd')].map(node => node.textContent);
      p.destroy();
      const d = createDashboard(host, { metrics: [{ value: 0 }, { value: 12 }] });
      const other = host.querySelectorAll('.nb-metric')[1];
      d.update(0, { value: 55, trend: '-2%', status: 'success' });
      result.push(other.isConnected, host.querySelector('strong').textContent);
      d.destroy();
      let cancelled;
      const editor = createFormPage(host, { onCancel(form) { cancelled = form.isDirty(); },
        form: { fields: [{ name: 'title', label: 'Title', required: true }], onSubmit() {} } });
      result.push(await editor.form.validate());
      editor.load({ title: 'Record' });
      editor.form.setValue('title', 'Draft');
      host.querySelector('button[type=button]').click();
      result.push(cancelled, editor.form.getValue('title'));
      editor.reset();
      result.push(editor.form.getValue('title'));
      editor.destroy();
      const node = document.querySelector('form');
      const form = createForm(node);
      createFormPage(node, { formInstance: form }).destroy();
      result.push(form.isDirty(), node.querySelectorAll('button').length);
      form.destroy();
      return result;
    })).toEqual(['0','false','<b>Text</b>','—',true,'55',false,true,'Draft','Record',false,1]);
  });

  test('Agri local create, read, update, delete and confirmation', async ({ page }) => {
    await page.goto(root + 'agri/farms.html');
    await page.getByText('新增农场').click();
    const form = page.locator('dialog[open] form');
    await form.getByText('保存').click();
    await expect(form.locator('[name=name]')).toHaveAttribute('aria-invalid', 'true');
    await form.locator('[name=name]').fill('青石岭');
    await form.locator('[name=group]').fill('桐庐');
    await form.locator('[name=area]').fill('0');
    await form.getByText('保存').click();
    await expect(form).toHaveCount(0);
    await expect(page.getByText('本地记录已更新')).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('example.farms'))[0].area)).toBe(0);
    await page.getByText('青石岭').click();
    await expect(page.locator('dd', { hasText: /^0$/ })).toBeVisible();
    await page.getByText('返回列表').click();
    await page.locator('tbody tr').first().getByRole('button').click();
    await page.getByRole('menuitem', { name: '编辑' }).click();
    await form.locator('[name=name]').fill('新青石岭');
    await form.getByText('保存').click();
    await expect(page.getByText('新青石岭')).toBeVisible();
    await page.locator('tbody tr').first().getByRole('button').click();
    await page.getByRole('menuitem', { name: '删除' }).click();
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await expect(page.getByText('新青石岭')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('新青石岭')).toHaveCount(0);
  });

  test('settings, small master detail, preview-only forms and zoomed text', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(root + 'admin/settings.html');
    await page.locator('[name=display]').fill('Draft');
    await page.locator('a[href="#updates"]').click();
    await page.locator('[name=digest]').check();
    await page.locator('#updates button[type=submit]').click();
    await expect(page.locator('[name=display]')).toHaveValue('Draft');
    await page.goto(root + 'admin/organizations.html');
    await page.locator('.nb-tree-item').first().click();
    await expect(page.locator('dd').first()).toHaveText('Product');
    await page.getByText('← All teams').click();
    await expect(page.locator('[data-nb-master]')).toBeVisible();
    await page.goto(root + 'admin/login.html');
    await page.locator('input[type=email]').fill('demo@example.org');
    await page.locator('input[type=password]').fill('sample');
    await page.locator('[type=submit]').click();
    await expect(page.locator('output')).toContainText('Nothing');
    await page.goto(root + 'agri/settings.html');
    expect(await page.evaluate(() => {
      document.documentElement.style.fontSize = '150%';
      document.body.style.zoom = '1.25';
      document.querySelector('h1').textContent = '跨区域农场与传感器设备管理'.repeat(10);
      return document.documentElement.scrollWidth <= innerWidth + 1;
    })).toBe(true);
  });

  test('split pointer, constraints, keyboard, cancellation, resize, vertical and RTL', async ({ page }) => {
    await page.goto(root + 'patterns.html');
    const bar = page.getByRole('separator');
    await bar.focus();
    await bar.press('Home');
    await expect(bar).toHaveAttribute('aria-valuenow', '96');
    await bar.press('ArrowRight');
    await expect(bar).toHaveAttribute('aria-valuenow', '106');
    const box = await bar.boundingBox();
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 55, box.y + 5);
    await expect(bar).toHaveAttribute('aria-valuenow', '156');
    await bar.evaluate(node => node.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
    await page.mouse.up();
    await bar.press('End');
    expect(await bar.getAttribute('aria-valuenow')).toBe(await bar.getAttribute('aria-valuemax'));
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(bar).toHaveCount(0);
    await page.setViewportSize({ width: 1150, height: 900 });
    await expect(bar).toBeVisible();
    expect(await page.evaluate(async () => {
      const { createSplitPane } = await import('/dist/netbaui-layout.min.js');
      const host = document.querySelector('.nb-split');
      createSplitPane(host).destroy();
      const pane = createSplitPane(host, { direction: 'vertical', max: 140 });
      pane.setSize(900);
      const top = pane.getSizes().start;
      pane.destroy();
      host.dir = 'rtl';
      const other = window.pane = createSplitPane(host);
      const initial = other.getSizes().start;
      host.children[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      return [top, other.getSizes().start - initial];
    })).toEqual([140,-10]);
    await bar.scrollIntoViewIfNeeded();
    await bar.hover();
    await page.mouse.down();
    await page.evaluate(() => window.pane.destroy());
    await page.mouse.up();
    await expect(bar).toHaveCount(0);
  });
});

test.describe('layout resource ownership', () => {
  test.use({ javaScriptEnabled: true });
  test('1000 component lifecycles restore navigation, panes, overlays and observers', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/examples/minimal/');
    const result = await page.evaluate(async () => {
      const { createAppLayout, createSplitPane, createMenu } = await import('/dist/netbaui-layout.min.js');
      const { createDetailPage } = await import('/dist/components/detail-page.js');
      const app = document.createElement('div'), side = document.createElement('aside');
      const nav = document.createElement('nav'), content = document.createElement('div');
      const panes = document.createElement('div');
      app.className = 'nb-app';
      app.style.inlineSize = '320px';
      app.dataset.nbHeight = 'content';
      content.className = 'nb-app-content';
      side.className = 'nb-sidebar';
      panes.className = 'nb-split';
      panes.append(document.createElement('div'), document.createElement('div'));
      side.append(nav);
      app.append(side, content);
      document.body.append(app, panes);
      let opens = 0;
      app.addEventListener('nb:open', () => opens++);
      const before = document.querySelectorAll('*').length;
      const observers = new Set(), listeners = new Set();
      for (const name of ['ResizeObserver', 'MutationObserver']) {
        window[name] = class extends window[name] {
          observe(...args) { observers.add(this); super.observe(...args); }
          disconnect() { observers.delete(this); super.disconnect(); }
        };
      }
      const listen = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function(type, callback, options) {
        if (options?.signal || this === document || this === window || type.startsWith('pointer')) {
          const token = {};
          listeners.add(token);
          if (options?.signal) listen.call(options.signal, 'abort', () => listeners.delete(token), { once: true });
        }
        return listen.call(this, type, callback, options);
      };
      for (let i = 0; i < 250; i++) {
        const layout = createAppLayout(app);
        const menu = createMenu(nav, { items: [{ id: 'one', label: 'One', href: '#one' }] });
        const split = createSplitPane(panes);
        const detail = createDetailPage(content, { title: 'Detail', sections: [{ fields: [{ field: 'id', label: 'ID' }] }] });
        if (layout !== createAppLayout(app) || split !== createSplitPane(panes)) throw Error('Reinitialized');
        layout.openMobileMenu();
        if (i % 2) layout.closeMobileMenu();
        for (const component of [layout, menu, detail, split]) {
          component.destroy();
          component.destroy();
        }
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      return [opens, observers.size, listeners.size, document.querySelectorAll('*').length - before,
        app.querySelectorAll('dialog').length, document.documentElement.style.overflow, nav.isConnected];
    });
    expect(result).toEqual([250, 0, 0, 0, 0, '', true]);
  });
});

test.describe('responsive boundaries', () => {
  test.use({ javaScriptEnabled: true });
  test('isolated shell below desktop width, long titles and native fallback mode', async ({ page }) => {
    await page.goto('/examples/minimal/');
    await page.evaluate(async () => {
      const { createAppLayout } = await import('/dist/components/app-layout.js');
      const app = document.createElement('div');
      app.className = 'nb-app';
      app.id = 'sample';
      app.style.width = '300px';
      app.dataset.nbDensity = 'comfortable';
      app.dataset.nbTheme = 'dark';
      const side = document.createElement('aside');
      side.className = 'nb-sidebar';
      const content = document.createElement('div');
      content.className = 'nb-app-content nb-page';
      const title = document.createElement('h2');
      title.textContent = '非常长的标题'.repeat(50);
      content.append(title);
      app.append(side, content);
      document.body.append(app);
      const api = createAppLayout(app, { mobileDrawer: false });
      if (api.openMobileMenu()) throw Error('Unexpected drawer');
    });
    await expect(page.locator('#sample aside')).toBeVisible();
    await expect(page.locator('#sample [data-nb-sidebar-toggle]')).toBeHidden();
    expect(await page.locator('#sample').evaluate(node => node.scrollWidth)).toBe(300);
  });

  test('1000 collapsed links stay unmounted until expanded and a rejected update leaves navigation live', async ({ page }) => {
    await page.goto('/examples/minimal/');
    expect(await page.evaluate(async () => {
      const { createMenu } = await import('/dist/components/menu.js');
      const nav = document.createElement('nav');
      document.body.append(nav);
      const children = Array.from({ length: 1000 }, (_, id) => ({ id, label: String(id), href: '#' + id }));
      const items = [{ id: 'group', label: 'Group', children }];
      const menu = createMenu(nav, { items });
      const counts = [nav.querySelectorAll('a').length];
      try { menu.setItems([...items, { id: 1, label: 'Duplicate', href: '/' }]); } catch (error) {
        counts.push(error instanceof TypeError);
      }
      nav.querySelector('button').click();
      counts.push(nav.querySelectorAll('a').length);
      menu.setActive(0);
      menu.setItems(items);
      counts.push(menu.getActive(), nav.querySelector('[aria-current]').textContent);
      menu.destroy();
      return counts;
    })).toEqual([0, true, 1000, 0, '0']);
  });

  test('split constraints and pointer cancel remain stable through host changes', async ({ page }) => {
    await page.goto(root + 'patterns.html');
    await page.evaluate(async () => {
      const { createSplitPane } = await import('/dist/netbaui-layout.min.js');
      const host = document.querySelector('.nb-split');
      createSplitPane(host).destroy();
      host.style.width = '512px';
      window.panel = createSplitPane(host, { min: 300, minEnd: 300, ratio: .3 });
      host.addEventListener('pointerdown', event => { window.lastPointer = event.pointerId; });
    });
    const split = page.locator('.nb-split');
    const bar = page.getByRole('separator');
    await expect(bar).toHaveAttribute('aria-valuenow', '250');
    await split.evaluate(node => { node.style.width = '400px'; });
    await expect(bar).toHaveCount(0);
    await split.evaluate(node => { node.style.width = '1012px'; });
    await expect(bar).toHaveAttribute('aria-valuenow', '300');
    await bar.hover();
    await page.mouse.down();
    await bar.evaluate(node => node.dispatchEvent(new PointerEvent('pointercancel', { pointerId: window.lastPointer })));
    const box = await bar.boundingBox();
    await page.mouse.move(box.x + 80, box.y + 5);
    await page.mouse.up();
    await expect(bar).toHaveAttribute('aria-valuenow', '300');
    await bar.press('End');
    await expect(bar).toHaveAttribute('aria-valuenow', '700');
    await page.evaluate(() => panel.reset());
    await expect(bar).toHaveAttribute('aria-valuenow', '300');
  });
});
