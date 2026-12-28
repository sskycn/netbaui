import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: true });

test.beforeEach(async ({ page }) => {
  await page.goto('/examples/minimal/');
  await page.evaluate(() => {
    document.body.replaceChildren(document.createElement('main'));
    document.body.dataset.nbTheme = 'dark';
  });
});

test('standalone cursor controls expose only localized directions and size', async ({ page }) => {
  await page.evaluate(async () => {
    const { createPagination } = await import('/dist/netbaui-pagination.min.js');
    const host = document.querySelector('main');
    host.dir = 'rtl';
    window.changes = [];
    window.pager = createPagination(host, {
      mode: 'cursor', pageSize: 10, jump: true, hasNext: true,
      labels: { previous: '上一页', next: '下一页', pageSize: '每页条数' },
      onChange: detail => changes.push([detail.direction ?? null, detail.pageSize, Object.isFrozen(detail)])
    });
    if (pager !== createPagination(host)) throw Error('Duplicate pager');
  });
  const nav = page.getByRole('navigation');
  const back = nav.getByRole('button', { name: '上一页' });
  const next = nav.getByRole('button', { name: '下一页' });
  await expect(nav.locator('button')).toHaveText(['上一页', '下一页']);
  await expect(nav.locator('input, .nb-secondary, [aria-current]')).toHaveCount(0);
  await expect(next).toHaveCSS('transform', 'none');
  await expect(back).toBeDisabled();
  await next.press('Enter');
  await page.evaluate(() => pager.update({ hasPrevious: true, hasNext: false }));
  await expect(back).toBeFocused();
  await back.press('Space');
  await nav.getByLabel('每页条数').selectOption('50');
  await expect(back).toBeDisabled();
  await expect(next).toBeDisabled();
  expect(await page.evaluate(() => [changes, pager.setPage(2), pager.getState()])).toEqual([
    [['next', 10, true], ['previous', 10, true], [null, 50, true]], false,
    { mode: 'cursor', pageSize: 50, hasPrevious: false, hasNext: false }
  ]);
  await page.evaluate(() => { pager.destroy(); pager.destroy(); });
  await expect(page.locator('main')).toBeEmpty();
});

test('only an omitted initial cursor inherits the pagination cursor', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTable } = await import('/dist/netbaui-data.min.js');
    const host = document.querySelector('main').appendChild(document.createElement('table'));
    const requests = [];
    for (const initialQuery of [undefined, {}, { cursor: null }, { cursor: undefined }, { cursor: '' }, { cursor: ' 0 ' }]) {
      const api = createTable(host, {
        columns: [{ field: 'id' }], initialQuery, pagination: { mode: 'cursor', cursor: 'saved' },
        dataSource({ cursor }) { requests.push(cursor ?? null); return { rows: [] }; }
      });
      await Promise.resolve();
      if (api.getState().cursor !== (requests.at(-1) ?? undefined)) throw Error('Cursor state mismatch');
      api.destroy();
    }
    return requests;
  })).toEqual(['saved', 'saved', null, null, null, ' 0 ']);
});

test('ListPage restores a bidirectional query, emits loaded state and refreshes in place', async ({ page }) => {
  await page.evaluate(async () => {
    const { createListPage } = await import('/dist/netbaui-pages.min.js');
    const host = document.querySelector('main');
    window.requests = [];
    window.loaded = [];
    host.addEventListener('nb:load', ({ detail }) => {
      loaded.push(detail.cursor);
      const url = new URL(location.href);
      url.searchParams.set('cursor', detail.cursor);
      history.replaceState(null, '', url);
    });
    window.list = createListPage(host, { title: 'Items', table: {
      columns: [{ field: 'name', filter: 'text', sortable: true }], rowNumbers: true,
      pagination: { mode: 'cursor', cursor: ' +/=?&中文 ', pageSize: 10, jump: true },
      initialQuery: { search: ' a ', filters: { name: 'b' }, sort: { field: 'name', direction: 'asc' } },
      dataSource(query) {
        requests.push(query);
        if (query.cursor === 'last') return { rows: [{ name: 'C' }], previousCursor: 'server-back' };
        if (query.cursor === 'server-back') return { rows: [], previousCursor: 'first', nextCursor: 'last' };
        if (query.cursor === 'first') return { rows: [{ name: 'A' }] };
        return { rows: [{ name: 'B' }], nextCursor: 'last', previousCursor: 'first' };
      }
    } });
  });
  const previous = page.getByRole('button', { name: 'Previous page' });
  const next = page.getByRole('button', { name: 'Next page' });
  await expect(previous).toBeEnabled();
  expect(await page.evaluate(() => requests)).toEqual([{ cursor: ' +/=?&中文 ', pageSize: 10, search: 'a',
    filters: { name: 'b' }, sort: { field: 'name', direction: 'asc' } }]);
  expect(new URL(page.url()).searchParams.get('cursor')).toBe(' +/=?&中文 ');
  await next.press('Enter');
  await expect(next).toBeDisabled();
  await expect(previous).toBeFocused();
  await expect(page.locator('tbody td')).toHaveText(['1', 'C']);
  await page.evaluate(() => list.refresh());
  await previous.click();
  await expect(page.locator('tbody')).toContainText('No matching records');
  await previous.click();
  await expect(previous).toBeDisabled();
  expect(await page.evaluate(() => [loaded, list.getState().cursor, 'total' in list.getState()])).toEqual([
    [' +/=?&中文 ', 'last', 'last', 'server-back', 'first'], 'first', false
  ]);
  await page.evaluate(() => list.destroy());
  await expect(page.locator('main')).toBeEmpty();
});

async function remote(page) {
  await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const node = document.querySelector('main').appendChild(document.createElement('table'));
    window.jobs = [];
    window.loads = [];
    node.addEventListener('nb:load', e => loads.push(e.detail.cursor ?? null));
    window.tableApi = createTable(node, {
      pagination: { mode: 'cursor', pageSize: 10 }, rowKey: 'id',
      columns: [{ field: 'id', sortable: true, filter: 'boolean' }],
      dataSource: (query, { signal }) => new Promise((resolve, reject) => jobs.push({ query, signal, resolve, reject }))
    });
    window.respond = (nextCursor, id = 'OK') => jobs.at(-1).resolve({ rows: [{ id }], nextCursor });
    respond('B');
  });
}

test('forward-only history survives retry, refresh and a superseded move exactly once', async ({ page }) => {
  await remote(page);
  const previous = page.getByLabel('Previous page');
  const next = page.getByLabel('Next page');
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(next).toBeDisabled();
  await page.evaluate(() => jobs.at(-1).reject(Error('private failure')));
  await expect(page.locator('tbody')).not.toContainText('private failure');
  await page.getByText('Retry').click();
  await page.evaluate(() => respond('C'));
  await next.click();
  await page.evaluate(() => {
    tableApi.refresh();
    jobs.at(-2).resolve({ rows: [{ id: 'late' }], previousCursor: 'wrong' });
    respond(null);
  });
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await previous.click();
  await page.evaluate(() => jobs.at(-1).resolve({ rows: [], nextCursor: 42 }));
  await page.getByText('Retry').click();
  await page.evaluate(() => respond('C'));
  await previous.click();
  await page.evaluate(() => respond('B'));
  await expect(previous).toBeDisabled();
  expect(await page.evaluate(() => [jobs.map(j => j.query.cursor ?? null), jobs[3].signal.aborted, loads])).toEqual([
    [null, 'B', 'B', 'C', 'C', 'B', 'B', null], true, [null, 'B', 'C', 'B', null]
  ]);
});

test('a column toggle error disables cursor moves until retry restores the same position', async ({ page }) => {
  await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const node = document.querySelector('main').appendChild(document.createElement('table'));
    window.requests = [];
    window.errors = [];
    node.addEventListener('nb:error', ({ detail }) => errors.push([detail.source, detail.cursor, detail.hasNext, detail.hasPrevious]));
    let broken = true;
    createTable(node, {
      toolbar: { columns: true }, pagination: { mode: 'cursor' },
      columns: [{ field: 'name' }, { field: 'detail', visible: false, format(value) {
        if (broken) {
          broken = false;
          throw Error('Private failure');
        }
        return value;
      } }],
      dataSource({ cursor }) {
        requests.push(cursor ?? null);
        return { rows: [{ name: cursor ?? 'A', detail: 'OK' }], nextCursor: cursor ? 'C' : 'B' };
      }
    });
  });
  const previous = page.getByLabel('Previous page');
  const next = page.getByLabel('Next page');
  await next.click();
  await expect(previous).toBeEnabled();
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('checkbox', { name: 'detail' }).press('Space');
  await page.keyboard.press('Escape');
  await expect(previous).toBeDisabled();
  await expect(next).toBeDisabled();
  expect(await page.evaluate(() => [requests, errors])).toEqual([[null,'B'], [['user','B',false,false]]]);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('tbody td')).toHaveText(['B','OK']);
  await expect(next).toBeEnabled();
  await previous.click();
  await expect(previous).toBeDisabled();
  expect(await page.evaluate(() => requests)).toEqual([null, 'B', 'B', null]);
});

test('new criteria, size, reset and replacement clear the cursor and history', async ({ page }) => {
  await remote(page);
  const state = await page.evaluate(async () => {
    const result = [];
    const next = document.querySelector('[data-page=next]');
    const previous = document.querySelector('[data-page=previous]');
    for (const change of [
      () => tableApi.setSearch('term'), () => tableApi.setFilter('id', false), () => tableApi.clearFilters(),
      () => tableApi.setSort('id', 'desc'), () => tableApi.clearSort(), () => tableApi.setPageSize(50),
      () => tableApi.reset()
    ]) {
      next.click();
      respond('C');
      await Promise.resolve();
      if (previous.disabled || tableApi.getState().cursor !== 'B') throw Error('Expected second page');
      const done = change();
      respond('B');
      await done;
      result.push([tableApi.getState().cursor ?? null, previous.disabled, jobs.at(-1).query.pageSize]);
    }
    next.click();
    const stale = jobs.at(-1);
    await tableApi.setDataSource(query => ({ rows: [{ id: query.cursor ?? 'fresh' }] }));
    stale.resolve({ rows: [{ id: 'late' }], nextCursor: 'late' });
    await Promise.resolve();
    return [result, stale.signal.aborted, previous.disabled, next.disabled, tableApi.setPage(2)];
  });
  expect(state).toEqual([[10, 10, 10, 10, 10, 50, 10].map(size => [null, true, size]), true, true, true, false]);
  await expect(page.locator('tbody')).toHaveText('fresh');
});

test('invalid cursor inputs, concurrent instances and pending ListPage teardown', async ({ page }) => {
  await remote(page);
  expect(await page.evaluate(async () => {
    const { createListPage } = await import('/dist/components/list-page.js');
    const host = document.body.appendChild(document.createElement('div'));
    const config = { columns: [{ field: 'name' }], pagination: { mode: 'cursor' } };
    for (const options of [{ data: [] }, { dataSource() {}, initialQuery: { cursor: 3 } }]) {
      try { createListPage(host, { table: { ...config, ...options } }); return false; }
      catch (e) { if (!(e instanceof TypeError) || host.childNodes.length) throw e; }
    }
    let signal, finish, cursor;
    const list = createListPage(host, { table: { ...config, initialQuery: { cursor: 'resume' },
      dataSource(query, context) {
        cursor = query.cursor;
        signal = context.signal;
        return new Promise(resolve => { finish = resolve; });
      }
    } });
    list.destroy();
    list.destroy();
    finish({ rows: [{ name: 'late' }] });
    await Promise.resolve();
    return [cursor, signal.aborted, list.refresh(), host.childNodes.length, tableApi.getState().hasNext];
  })).toEqual(['resume', true, false, 0, true]);
});
