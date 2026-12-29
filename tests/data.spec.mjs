import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });

async function fixture(page) {
  await page.goto('/examples/minimal/');
  await page.evaluate(async () => {
    document.body.innerHTML = '<table class="nb-table" aria-busy="false"><caption>Inventory</caption><tbody><tr><td>Original</td></tr></tbody></table><table id="other"></table>';
    window.node = document.querySelector('table');
    window.original = node.outerHTML;
    window.create = (await import('/dist/components/table.js')).createTable;
    window.data = Array.from({ length: 7 }, (_, id) => ({ id, name: 'Row ' + id, active: id % 2 === 0 }));
    window.config = { data, rowKey: 'id', pagination: { pageSize: 3 },
      columns: [{ field: 'name', searchable: true, sortable: true }, { field: 'active', filter: { type: 'boolean' } }] };
  });
}

test('pagination is independent, bounded, keyboard accessible and silent on sync', async ({ page }) => {
  const paths = [];
  page.on('request', request => paths.push(request.url()));
  await page.goto('/examples/minimal/');
  await page.evaluate(async () => {
    const { createPagination } = await import('/dist/components/pagination.js');
    const nav = document.createElement('nav');
    document.body.append(nav);
    window.log = [];
    window.api = createPagination(nav, { total: 0, jump: true, onChange: s => log.push([s.page, s.pageSize, s.source]) });
    if (api !== createPagination(nav)) throw Error('Duplicate');
  });
  expect(paths.some(url => url.includes('/table.js'))).toBe(false);
  const nav = page.locator('nav');
  await expect(nav).toContainText('0–0 of 0');
  await expect(nav.getByLabel('Next page')).toBeDisabled();
  await page.evaluate(() => api.update({ total: Number.MAX_SAFE_INTEGER, page: 12345, pageSize: 1 }, { silent: true }));
  expect(await nav.locator('button').count()).toBeLessThanOrEqual(9);
  await expect(nav).toContainText('…');
  await nav.getByLabel('Next page').focus();
  await page.keyboard.press('Enter');
  await expect(nav.locator('[aria-current]')).toHaveText('12,346');
  await nav.locator('select').selectOption('50');
  await nav.locator('input').fill('7');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => {
    api.setPage(7);
    api.update({ total: 51 });
    api.setPage(500);
    return log;
  })).toEqual([[12346, 1, 'user'], [1, 50, 'user'], [7, 50, 'user'], [2, 50, 'api']]);
  await expect(nav).toContainText('51–51 of 51');
  await page.evaluate(() => { api.destroy(); api.destroy(); });
  await expect(nav).toBeEmpty();
});

test('native markup, stable controls, sorting, visibility and exact teardown', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(() => {
    window.api = create(node, { ...config, toolbar: { columns: true }, search: true, rowNumbers: true });
    window.other = create('#other', config);
    window.log = [];
    for (const type of ['sortchange', 'querychange', 'load']) node.addEventListener('nb:' + type, e => log.push([type, e.detail.source]));
    return [api === create(node), node.getAttribute('role'), node.querySelectorAll('th[scope=col]').length];
  })).toEqual([true, null, 3]);
  const table = page.locator('table').first();
  await expect(table.locator('caption')).toHaveText('Inventory');
  const sort = table.locator('th button');
  await sort.focus();
  await page.keyboard.press('Space');
  await expect(sort).toBeFocused();
  await expect(table.locator('th[aria-sort]')).toHaveAttribute('aria-sort', 'ascending');
  expect(await page.evaluate(() => log)).toEqual([['sortchange', 'user'], ['querychange', 'user'], ['load', 'user']]);
  await page.keyboard.press('Enter');
  await expect(table.locator('tbody tr').first()).toContainText('Row 6');
  await expect(page.locator('#other tbody tr').first()).toContainText('Row 0');
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('checkbox', { name: 'name' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'active' })).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => [api.getState().sort.direction, api.setColumnVisible('active', false)])).toEqual(['desc', false]);
  await page.evaluate(() => api.setSearch('missing'));
  await expect(table.locator('td')).toHaveAttribute('colspan', '2');
  await page.evaluate(() => api.reset());
  await expect(table.locator('tbody tr').first()).toContainText('Row 0');
  expect(await page.evaluate(() => {
    api.destroy(); api.destroy(); other.destroy();
    const same = node.outerHTML === original;
    const fresh = create(node, config);
    fresh.destroy();
    return [same, fresh !== api, api.setPage(2), document.querySelectorAll('.nb-datatable').length];
  })).toEqual([true, true, false, 0]);
});

test('selection scope, disabled rows, typed keys and replacement', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    window.events = 0;
    node.addEventListener('nb:selectionchange', () => events++);
    window.api = create(node, { ...config, selection: { mode: 'multiple', disabled: r => r.id === 1, crossPage: true } });
    node.querySelector('tbody input').click();
    const half = node.querySelector('thead input').indeterminate;
    node.querySelector('thead input').click();
    await api.setPage(2);
    node.querySelector('tbody input').click();
    const keys = api.getSelectedKeys();
    await api.setSort('name', 'desc');
    await api.setFilter('active', false);
    const selected = api.getSelectedRows().map(r => r.id);
    api.clearSelection();
    api.clearSelection();
    return [half, keys, selected, events];
  })).toEqual([true, [0, 2, 3], [0, 2, 3], 4]);
  expect(await page.evaluate(() => {
    api.destroy();
    window.api = create(node, { ...config, selection: 'single' });
    const radios = node.querySelectorAll('tbody input');
    radios[0].click();
    radios[2].click();
    const id = api.getSelectedKeys();
    api.setPage(2);
    const cleared = api.getSelectedKeys();
    node.querySelector('input').click();
    api.setData([{ id: 3, name: 'Replacement' }]);
    return [id, cleared, api.getSelectedKeys()];
  })).toEqual([[2], [], []]);
});

test('typed filters, ranges, clear, no matches and invalid configuration', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(() => {
    let rejected = 0;
    for (const patch of [{ dataSource: () => {} }, { data: [...data, data[0]] }, { data: [{}] }, { pagination: { pageSize: -1 } }]) {
      try { create(node, { ...config, ...patch }); } catch { rejected++; }
    }
    window.api = create(node, { rowKey: 'id', data: [0, false, ''].map((v, id) => ({ id, v, day: '2024-02-0' + (id + 1) })),
      columns: [{ field: 'v', filter: { type: 'select', options: [0, false, ''].map(value => ({ value, label: String(value) })) } },
        { field: 'id', filter: { type: 'number' } }, { field: 'day', filter: { type: 'date' } }] });
    return rejected;
  })).toBe(4);
  for (const [i, val] of [0, false, ''].entries()) {
    await page.locator('.nb-data-toolbar select').selectOption(String(i));
    expect(await page.evaluate(() => api.getState().filters.v)).toBe(val);
    await expect(page.locator('tbody tr')).toHaveCount(1);
  }
  await page.getByLabel('id from').fill('1');
  await page.getByLabel('id to').fill('0');
  await page.getByLabel('id to').blur();
  await expect.poll(() => page.getByLabel('id to').evaluate(e => e.validity.valid)).toBe(false);
  await page.getByLabel('id to').fill('2');
  await page.getByLabel('id to').blur();
  await page.getByLabel('day to').fill('2024-02-01');
  await page.getByLabel('day to').blur();
  await expect(page.locator('tbody')).toContainText('No matching records');
  await page.getByText('Clear filters').click();
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.evaluate(() => api.setData([]));
  await expect(page.locator('tbody')).toHaveText('No data');
});

test('text stays inert, custom nodes clean up, current action and focus recovery', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    window.disposed = 0;
    const text = '<img src=x onerror=alert(1)>';
    window.api = create(node, { ...config, columns: [
      { field: 'name', sortable: true }, { field: 'html', format: () => text }, { field: 'text', render: () => text },
      { field: 'id', render(value, row, dispose) {
        const tag = document.createElement('strong');
        tag.textContent = value;
        dispose(() => disposed++);
        return tag;
      } }
    ], actions: [{ label: 'Inspect', onClick: row => { window.clicked = row.id; } },
      { label: 'Hidden', visible: () => false, onClick() {} },
      { label: 'Disabled', disabled: () => true, onClick() {} }] });
    api.setSort('name', 'desc');
    api.setPage(2);
  });
  await expect(page.locator('tbody img')).toHaveCount(0);
  await expect(page.locator('tbody strong').first()).toHaveText('3');
  await expect(page.locator('tbody')).toContainText('<img');
  const trigger = page.getByLabel('Actions 3');
  await expect(trigger).toHaveText('⋯');
  expect(await trigger.evaluate(el=>el.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(el).minHeight)))).toBe(true);
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Disabled' })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: 'Hidden' })).toHaveCount(0);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.clicked)).toBe(3);
  await page.evaluate(() => api.refresh());
  await expect(page.locator('.nb-table-scroll')).toBeFocused();
  expect(await page.evaluate(() => { api.destroy(); return disposed; })).toBe(12);
});
async function deferred(page) {
  await fixture(page);
  await page.evaluate(() => {
    window.calls = [];
    window.log = [];
    for (const type of ['load', 'error', 'querychange']) node.addEventListener('nb:' + type, e => log.push(type));
    const { data, ...opts } = config;
    window.source = (query, { signal }) => new Promise((resolve, reject) => calls.push({ query, signal, resolve, reject }));
    window.api = create(node, { ...opts, dataSource: source, search: { debounce: 30 },
      selection: { mode: 'multiple', crossPage: true } });
    window.one = (id, name) => ({ total: 1, rows: [{ id, name }] });
  });
}

test('deferred requests, ignored abort, stale success, stale rejection and frozen snapshots', async ({ page }) => {
  await deferred(page);
  expect(await page.evaluate(async () => {
    api.setSearch(' B ');
    api.setSearch('B');
    const b = calls[1];
    b.resolve(one(2, 'Newest'));
    await Promise.resolve();
    calls[0].resolve(one(1, 'Older'));
    await Promise.resolve();
    return [calls.length, calls[0].signal.aborted, Object.isFrozen(b.query), b.query.search,
      node.tBodies[0].textContent, log, api.getState().status];
  })).toEqual([2, true, true, 'B', 'Newest—', ['querychange', 'load'], 'ready']);
  expect(await page.evaluate(async () => {
    api.setSort('name', 'asc');
    api.setFilter('active', false);
    calls[2].reject(new Error('old'));
    await Promise.resolve();
    const busy = node.getAttribute('aria-busy');
    calls[3].resolve(one(4, 'Ignores local criteria'));
    await Promise.resolve();
    return [busy, calls.length, calls[3].query.filters.active, node.tBodies[0].textContent, log.includes('error')];
  })).toEqual(['true', 4, false, 'Ignores local criteria—', false]);
});

test('remote page correction is bounded, selection keeps only remote keys', async ({ page }) => {
  await deferred(page);
  expect(await page.evaluate(async () => {
    calls[0].resolve({ rows: data.slice(0, 3), total: 7 });
    await Promise.resolve();
    node.querySelector('tbody input').click();
    api.setPage(3);
    calls[1].resolve({ rows: [], total: 4 });
    await Promise.resolve();
    calls[2].resolve({ rows: [data[3]], total: 4 });
    await Promise.resolve();
    const result = [api.getState().page, api.getSelectedKeys(), api.getSelectedRows().length];
    api.refresh();
    calls[3].resolve({ rows: [], total: 0 });
    await Promise.resolve();
    calls[4].resolve({ rows: [], total: 0 });
    await Promise.resolve();
    return [...result, calls.map(c => c.query.page), api.getState().status];
  })).toEqual([2, [0], 0, [1, 3, 2, 2, 1], 'empty']);
  expect(await page.evaluate(async () => {
    api.setDataSource(source);
    calls[5].resolve({ rows: data.slice(0, 3), total: 10 });
    await Promise.resolve();
    api.setPage(4);
    calls[6].resolve({ rows: [], total: 7 });
    await Promise.resolve();
    calls[7].resolve({ rows: [], total: 1 });
    await Promise.resolve();
    return [calls.length, api.getState().status];
  })).toEqual([8, 'error']);
});

test('controlled errors, failed refresh, retry, identity change and destruction', async ({ page }) => {
  await deferred(page);
  await page.evaluate(() => calls[0].resolve(one(1, 'Previous')));
  await page.locator('tbody input').click();
  await page.evaluate(() => { api.refresh(); });
  await expect(page.locator('tbody')).toContainText('Refreshing');
  await page.evaluate(() => calls[1].reject(new Error('<private error>')));
  await expect(page.locator('tbody')).not.toContainText('private');
  await page.getByText('Retry').click();
  await page.evaluate(() => calls[2].resolve(one(1, 'Previous')));
  await expect(page.locator('tbody')).toContainText('Previous');
  expect(await page.evaluate(async () => {
    api.refresh();
    api.setDataSource(source);
    const stale = node.textContent.includes('Previous');
    calls[3].resolve(one(1, 'stale'));
    await Promise.resolve();
    const result = [stale, api.getSelectedKeys(), calls[3].signal.aborted, api.getState().status];
    for (const bad of [null, { total: -1 }, { rows: [], total: NaN }, { total: 2, rows: [data[0], data[0]] }, { total: 4, rows: [] }]) {
      calls.at(-1).resolve(bad);
      await Promise.resolve();
      if (api.getState().status !== 'error') throw Error('Accepted invalid response');
      api.refresh();
    }
    await api.setDataSource(() => { throw Error('sensitive'); });
    result.push(api.getState().status);
    api.setDataSource(source);
    const pending = calls.at(-1);
    api.setData(data);
    pending.resolve(one(7, 'Stale'));
    await Promise.resolve();
    result.push(node.textContent.includes('Row 0'), pending.signal.aborted);
    api.setDataSource(source);
    api.destroy();
    calls.at(-1).resolve(one(7, 'Late'));
    await Promise.resolve();
    return [...result, calls.at(-1).signal.aborted, original === node.outerHTML];
  })).toEqual([false, [], true, 'loading', 'error', true, true, true, true]);
});

test('IME composition, debounced search, keyboard focus and pending teardown', async ({ page }) => {
  await deferred(page);
  const input = page.getByRole('searchbox');
  await input.focus();
  await input.dispatchEvent('compositionstart');
  // Firefox fill() commits its own IME sequence. Keep this composition open explicitly.
  await input.evaluate(node => {
    node.value = '深圳';
    node.dispatchEvent(new InputEvent('input', { bubbles: true, data: '深圳', isComposing: true }));
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(65);
  expect(await page.evaluate(() => calls.length)).toBe(1);
  await input.dispatchEvent('compositionend');
  await expect.poll(() => page.evaluate(() => calls.length)).toBe(2);
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => calls[1].query.search)).toBe('深圳');
  // Destroy before the 30 ms debounce can fire, even on a busy browser host.
  await input.evaluate(node => {
    node.value = 'pending';
    node.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'pending' }));
    api.destroy();
  });
  await page.waitForTimeout(65);
  expect(await page.evaluate(() => calls.length)).toBe(2);
});

test('isolated standalone assets and example workflows', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/examples/data/basic/');
  await page.getByLabel('Next page').click();
  await expect(page.locator('tbody tr').first()).toContainText('Drives');
  await page.getByText('Replace data').click();
  await expect(page.locator('tbody tr').first().locator('td').last()).toHaveText('3');
  await page.goto('/examples/data/agri/');
  await page.getByLabel('Select 2', { exact: true }).click();
  await page.getByText('Activate selected').click();
  await expect(page.locator('tbody tr').nth(1)).toContainText('Active');
  await page.getByText('+ Add farm').click();
  const form = page.locator('#add');
  await form.getByLabel('Farm name').fill('Test farm');
  await form.getByLabel('Location').fill('Hills');
  await form.getByLabel('Area').fill('9');
  await form.getByText('Save farm').click();
  await expect(page.locator('tbody tr').first()).toContainText('Test farm');
  await page.getByLabel('Actions 36').click();
  await page.getByRole('menuitem', { name: 'Edit farm' }).click();
  await page.locator('#edit').getByLabel('Farm name').fill('Edited farm');
  await page.locator('#edit').getByText('Save farm').click();
  await expect(page.locator('tbody tr').first()).toContainText('Edited farm');
  await page.getByLabel('Actions 36').click();
  await page.getByRole('menuitem', { name: 'Delete farm' }).click();
  await page.locator('.nb-confirm [value=accept]').click();
  await expect(page.locator('tbody')).not.toContainText('Edited farm');
  await page.goto('/examples/data/users/');
  await page.getByLabel('Actions 1', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'View details' }).click();
  await expect(page.locator('dialog')).toContainText('Ada Chen');
  await page.keyboard.press('Escape');
  await page.getByLabel('Actions 1', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'Disable' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Inactive');
  await page.goto('/examples/data/remote/');
  await page.getByText('Fail once').click();
  await page.getByText('Retry').click();
  await expect(page.locator('tbody')).toContainText('North');
  await page.getByText('Slow refresh').click();
  await page.getByRole('button', { name: 'Switch dataset' }).click();
  await expect(page.locator('tbody')).toContainText('South');
  await page.getByText('Out-of-order responses').click();
  await expect(page.locator('output')).toContainText('Ignored late response');
  await expect(page.locator('tbody')).not.toContainText('Standard');
  await page.goto('/examples/data/large/');
  await page.getByText('100,000 rows').click();
  await expect(page.locator('tbody tr')).toHaveCount(20);
  expect(errors).toEqual([]);
});

for (const width of [360, 768, 1280, 1920]) {
  test('data examples at ' + width, async ({ page, browserName }, info) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const name of ['agri', 'users', 'remote', 'large', 'basic', 'showcase']) {
      await page.goto(name === 'showcase' ? '/examples/showcase/#data-table' : '/examples/data/' + name + '/');
      const root = page.locator('.nb-datatable');
      await expect(root).toHaveCount(1);
      await root.evaluate((el, w) => {
        el.dataset.nbDensity = w === 768 ? 'comfortable' : 'compact';
        if (w === 768) el.dataset.nbTheme = 'dark';
        if (w === 1920) el.dir = 'rtl';
      }, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
      if (name === 'agri') {
        const scroller = root.locator('.nb-table-scroll');
        await scroller.evaluate(el => { el.style.maxHeight = '220px'; el.scrollTop = 120; });
        await expect.poll(() => scroller.evaluate(el => Math.abs(el.querySelector('thead').getBoundingClientRect().top - el.getBoundingClientRect().top))).toBeLessThan(3);
        if (width === 360) expect(await scroller.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
        await scroller.evaluate(el => { el.style.maxHeight = '30rem'; el.scrollTop = 0; });
        await root.locator('tbody input').first().check();
        await root.getByLabel('Actions 1', { exact: true }).click();
        const box = await root.locator('[role=menu]:visible').boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(box.x).toBeGreaterThanOrEqual(0);
      }
      if (name === 'remote') {
        await page.getByText('Slow refresh').click();
        await expect(root.locator('.nb-loading')).toBeVisible();
      }
      if (name === 'users' && width === 360) {
        await root.getByRole('searchbox').fill('zzzz');
        await expect(root.locator('tbody')).toContainText('No matching');
        const scroller = root.locator('.nb-table-scroll');
        for (const left of [0, 400]) {
          await scroller.evaluate((el, left) => { el.scrollLeft = left; }, left);
          await expect.poll(async () => {
            const message = await root.locator('.nb-data-message').boundingBox();
            return message.x >= 0 && message.width > 200 && message.x + message.width <= width;
          }).toBe(true);
        }
      }
      if (name === 'showcase') await root.scrollIntoViewIfNeeded();
      if (browserName === 'chromium') await page.screenshot({ path: info.outputPath(name + '.png') });
    }
  });
}
test('1000 independent table lifecycles release requests, listeners, cells, timers and observers', async ({ page }) => {
  test.setTimeout(90000);
  await fixture(page);
  const result = await page.evaluate(async () => {
    const before = document.querySelectorAll('*').length;
    const listeners = new Set(), observers = new Set(), timers = new Set();
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, fn, opts) {
      if (opts?.signal) {
        const item = { type };
        listeners.add(item);
        add.call(opts.signal, 'abort', () => listeners.delete(item), { once: true });
      }
      return add.call(this, type, fn, opts);
    };
    for (const name of ['MutationObserver', 'ResizeObserver']) {
      window[name] = class extends window[name] {
        observe(...args) { observers.add(this); super.observe(...args); }
        disconnect() { observers.delete(this); super.disconnect(); }
      };
    }
    const schedule = window.setTimeout.bind(window), cancel = window.clearTimeout.bind(window);
    window.setTimeout = (fn, ms) => {
      const timer = schedule(() => { timers.delete(timer); fn(); }, ms);
      timers.add(timer);
      return timer;
    };
    window.clearTimeout = timer => { timers.delete(timer); cancel(timer); };
    let rendered = 0, disposed = 0, requests = 0, canceled = 0, loads = 0;
    node.addEventListener('nb:load', () => loads++);
    const opts = { ...config, search: true, selection: 'multiple', actions: [{ label: 'View', onClick() {} }],
      columns: [...config.columns, { field: 'id', render(v, row, cleanup) {
        rendered++;
        cleanup(() => disposed++);
        return v;
      } }] };
    function provider(query, { signal }) {
      requests++;
      add.call(signal, 'abort', () => canceled++, { once: true });
      return Promise.resolve({ rows: data.slice(0, 3), total: data.length });
    }
    for (let i = 0; i < 1000; i++) {
      const instance = create(node, opts);
      if (create(node, opts) !== instance) throw Error('Duplicate');
      instance.setPage(2);
      instance.setSort('name', 'desc');
      instance.setFilter('active', false);
      node.querySelector('tbody input').click();
      instance.setData(data.slice(0, 4));
      document.querySelector('.nb-data-toolbar input').dispatchEvent(new Event('input'));
      instance.setDataSource(provider);
      instance.refresh();
      document.querySelector('.nb-data-toolbar input').dispatchEvent(new Event('input'));
      instance.destroy();
      instance.destroy();
      if (node.outerHTML !== original) throw Error('Markup changed');
      if (i % 20 === 0) await Promise.resolve();
    }
    await Promise.resolve();
    return { listeners: listeners.size, timers: timers.size, observers: observers.size, requests, canceled,
      loads, cells: rendered - disposed, growth: document.querySelectorAll('*').length - before };
  });
  expect(result).toEqual({ listeners: 0, timers: 0, observers: 0, requests: 2000, canceled: 2000,
    loads: 5000, cells: 0, growth: 0 });
});
test('Chinese labels, shared scroll wrapper, locale, pagination off and empty renderer', async ({ page }) => {
  await fixture(page);
  const result = await page.evaluate(() => {
    const parent = document.createElement('div');
    parent.className = 'nb-table-scroll';
    parent.tabIndex = -1;
    node.before(parent);
    parent.append(node);
    const before = parent.outerHTML;
    let disposed = 0;
    const api = create(node, {
      ...config, rowKey: r => r.id, selection: 'none', pagination: false, locale: 'zh-CN',
      labels: { search: '搜索' }, search: true, renderEmpty(state, query, cleanup) {
        cleanup(() => disposed++);
        return '没有结果 ' + query.search;
      }
    });
    const values = [node.parentElement === parent, node.tBodies[0].rows.length, api.setPage(2), document.querySelector('nav') === null,
      document.querySelector('.nb-data-toolbar label').textContent];
    api.setSearch('中文');
    values.push(node.tBodies[0].textContent);
    api.destroy();
    return [...values, disposed, parent.outerHTML === before];
  });
  expect(result).toEqual([true, 7, false, true, '搜索', '没有结果 中文', 1, true]);
});

test('rapid initial remote paging, user synchronization and one request per change', async ({ page }) => {
  await deferred(page);
  await page.evaluate(() => {
    api.setPage(2);
    calls[1].resolve({ total: 7, rows: data.slice(3, 6) });
  });
  await page.getByLabel('Next page').click();
  expect(await page.evaluate(() => calls.map(c => c.query.page))).toEqual([1, 2, 3]);
  await page.evaluate(() => calls[2].resolve({ total: 7, rows: data.slice(6) }));
  await expect(page.locator('tbody')).toContainText('Row 6');
  await page.locator('nav select').selectOption('20');
  expect(await page.evaluate(() => [calls.length, calls.at(-1).query.page, calls.at(-1).query.pageSize])).toEqual([4, 1, 20]);
});

test('local refresh validates changed keys and drops removed cross-page selection', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    const api = create(node, { ...config, selection: { mode: 'multiple', crossPage: true } });
    node.querySelector('tbody input').click();
    api.setPage(3);
    data.shift();
    await api.refresh();
    const state = api.getState();
    data.push(data[0]);
    const success = await api.refresh();
    return [state.page, state.selectedKeys, success, api.getState().status];
  })).toEqual([2, [], false, 'error']);
});

test('initial criteria restore one remote request and reset without stale controls', async ({ page }) => {
  await fixture(page);
  const calls = await page.evaluate(() => {
    const calls = [];
    const { data, ...options } = config;
    window.api = create(node, {
      ...options, search:true, pagination:{ page:2, pageSize:1 },
      initialQuery:{ search:' Row ', filters:{ active:false }, sort:{ field:'name',direction:'desc' } },
      dataSource: async query => { calls.push(query); return { rows:[data[1]], total:3 }; }
    });
    return calls;
  });
  expect(calls).toEqual([{page:2,pageSize:1,search:'Row',filters:{active:false},sort:{field:'name',direction:'desc'}}]);
  await expect(page.getByRole('searchbox')).toHaveValue('Row');
  await expect(page.locator('.nb-data-toolbar select')).toHaveValue('1');
  await expect(page.locator('[aria-sort="descending"]')).toHaveCount(1);
  await page.evaluate(() => api.reset());
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.locator('.nb-data-toolbar select')).toHaveValue('');
  await page.evaluate(() => api.destroy());
  expect(await page.evaluate(() => node.outerHTML === original)).toBe(true);
});

test('invalid initial filters and sort fail before mounting', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(() => {
    for (const initialQuery of [{ filters:{ active:0 } }, { sort:{field:'active',direction:'asc'} }]) {
      try { create(node, { ...config, initialQuery }); return false; }
      catch (error) { if (!(error instanceof TypeError) || node.outerHTML !== original) return false; }
    }
    const api = create(node, { ...config, initialQuery:{ filters:{active:true} } });
    const count = api.getState().total;
    api.destroy();
    return count;
  })).toBe(4);
});

test('local refresh reconciles off-page and filtered disabled rows in a single selection event', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    const changes = [];
    const api = create(node, { ...config, selection: { mode: 'multiple', crossPage: true, disabled: row => row.locked } });
    node.addEventListener('nb:selectionchange', () => changes.push(api.getSelectedKeys()));
    const boxes = node.querySelectorAll('tbody input');
    boxes[0].click();
    boxes[1].click();
    await api.setPage(2);
    data[0].locked = true;
    await api.refresh();
    const offPage = [api.getState().page, api.getSelectedRows().map(row => row.id)];
    await api.setSearch('Row 6');
    data[1].locked = true;
    await api.refresh();
    await api.refresh();
    return [offPage, api.getSelectedRows(), api.getState().selectedKeys, changes];
  })).toEqual([[2, [1]], [], [], [[0], [0, 1], [1], []]]);
});

test('single-selection radio navigation stays local to each table and out of the enclosing form', async ({ page }) => {
  await fixture(page);
  await page.evaluate(async () => {
    const { createForm } = await import('/dist/netbaui-form.min.js');
    document.body.innerHTML = '<form><input name="title" value="Order"><table></table><table></table></form>';
    window.tables = [...document.querySelectorAll('table')].map(table =>
      create(table, { ...config, selection: 'single' }));
    window.order = createForm('form');
  });
  const radios = page.getByRole('radio');
  await radios.nth(3).check();
  await radios.first().check();
  await radios.first().press('ArrowDown');
  await expect(radios.nth(1)).toBeChecked();
  await expect(radios.nth(3)).toBeChecked();
  expect(await page.evaluate(() => [tables.map(table => table.getSelectedKeys()), [...order.getFormData()],
    order.getValues(), order.isDirty()])).toEqual([[[1], [0]], [['title', 'Order']], { title: 'Order' }, false]);
  await page.evaluate(() => order.reset());
  await expect(radios.nth(1)).toBeChecked();
});
