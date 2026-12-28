import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });
test.beforeEach(async ({ page }) => {
  await page.goto('/examples/minimal/');
  await page.evaluate(() => {
    document.body.replaceChildren();
    window.make = (tag = 'div') => document.body.appendChild(document.createElement(tag));
  });
});

test('compatibility of the documented selection, menu, table and form handles', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createSelect } = await import('/dist/components/select.js');
    const { createMenu } = await import('/dist/components/menu.js');
    const { createForm } = await import('/dist/components/form.js');
    const { createTable } = await import('/dist/components/table.js');
    const node = make('form');
    const field = node.appendChild(document.createElement('select'));
    field.name = 'devices';
    const options = Array.from({ length: 102 }, (_, value) => ({ value, label: 'Device ' + value }));
    const select = createSelect(field, { options, multiple: true, value: [0,101], searchable: true });
    const form = createForm(node, { controls: { devices: select } });
    const before = [form.getValues(), form.getFormData().getAll('devices')];
    select.open();
    const rows = () => document.querySelectorAll('.nb-option').length;
    const counts = [rows()];
    select.loadMore();
    counts.push(rows());
    select.loadMore();
    counts.push(rows());
    select.target.value = 'DEVICE 10';
    select.target.dispatchEvent(new Event('input'));
    counts.push(rows());
    const order = [];
    for (const type of ['input','change']) field.addEventListener(type, () => order.push(type));
    document.querySelector('.nb-option').click();
    const after = form.getValues();
    form.destroy();
    const table = createTable(make('table'), { data: [{ id: 0 }], columns: [{ field: 'id' }], pagination: true });
    const state = [Object.isFrozen(table.getState()), table.setPage(1), await table.refresh()];
    const refresh = table.refresh;
    table.destroy();
    state.push(refresh(), form.isDirty());
    const menu = createMenu(make('nav'), { items: [{ id: 0, label: 'Group', children: [{ id: 1, href: '#x', label: 'X' }] }] });
    menu.setActive(1);
    menu.collapse(0);
    const ok = menu.setActive(1);
    return [before, counts, order, after, state, ok, document.querySelector('nav button').ariaExpanded];
  });
  expect(result).toEqual([[{ devices: [0,101] }, ['0','101']], [50,100,102,3], ['input','change'],
    { devices: [0,101,10] }, [true,false,true,false,false], true,'true']);
});

test('closed and destroyed galleries cannot revive object URLs', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createImagePreview } = await import('/dist/components/image-preview.js');
    const images = [new Blob(['one']),new Blob(['two'])];
    const gallery = createImagePreview(make('button'), { images });
    const urls = new Set();
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = value => { const url = create(value); urls.add(url); return url; };
    URL.revokeObjectURL = url => { urls.delete(url); revoke(url); };
    gallery.open();
    gallery.next();
    const counts = [urls.size];
    gallery.close();
    gallery.previous();
    counts.push(urls.size);
    gallery.destroy();
    gallery.update({ images });
    gallery.next();
    return [...counts, urls.size];
  })).toEqual([1,0,0]);
});

test('rejected TreeSelect setup leaves the native field usable and can retry', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTreeSelect } = await import('/dist/components/tree-select.js');
    const node = make('select');
    node.add(new Option('Original','1'));
    const original = node.outerHTML;
    let rejected = false;
    try { createTreeSelect(node, { nodes: [{ id: 1 }, { id: 1 }] }); } catch { rejected = true; }
    const before = [rejected, node.outerHTML === original, document.querySelectorAll('.nb-tree-select').length];
    const control = createTreeSelect(node, { nodes: [{ id: 1 }] });
    control.destroy();
    return [...before, node.outerHTML === original];
  })).toEqual([true,true,0,true]);
});

test('tree checks preserve focus, unchanged row identity and mixed state', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const node = make();
    const tree = createTree(node, { checkable: true, strategy: 'cascade',
      nodes: [{ id: 0, children: [{ id: 1 }, { id: 2 }] }], expanded: [0] });
    const [parent, first, next] = node.children;
    const events = [];
    node.addEventListener('nb:selectionchange', event => events.push(event.detail.values));
    first.click();
    const mixed = node.firstChild.getAttribute('aria-checked');
    const focus = first === document.activeElement;
    tree.setValue([0]);
    return [mixed, focus, parent.isConnected, next.isConnected, events, tree.getValues(), node.firstChild.getAttribute('aria-checked')];
  })).toEqual(['mixed', true, true, true, [[1]], [0,2,1], 'true']);
});

test('tree dataset replacement indexes using the new provider and accessors', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const tree = createTree(make(), { nodes: [{ id: 1 }] });
    tree.update({ context: 'next', nodes: [{ id: 1, key: 2 }], getId: node => node.key,
      loadChildren: () => [{ key: 3, leaf: true }] });
    const result = await tree.expand(2);
    return [result, tree.getPath(3).map(item => item.id)];
  })).toEqual([true,[2,3]]);
});

test('a delayed resolver cannot replace a newer remote option label', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSelect } = await import('/dist/components/select.js');
    let resolve;
    const field = make('select');
    const control = createSelect(field, { value: 0, resolveValues: () => new Promise(done => { resolve = done; }),
      dataSource: () => ({ options: [{ value: 0, label: 'Current' }], total: 1 }) });
    control.open();
    await Promise.resolve();
    resolve([{ value: 0, label: 'Obsolete' }]);
    await Promise.resolve();
    control.close();
    return [field.options[0].label, control.target.value];
  })).toEqual(['Current','Current']);
});

test('superseded adapter completions across record switches keep only the current baseline', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await import('/dist/components/form.js');
    const form = make('form');
    const input = form.appendChild(document.createElement('input'));
    input.name = 'region';
    let finish;
    const api = createForm(form, { controls: { region: {
      element: input, target: input, getValue: () => input.value, destroy() {},
      setValue(value) {
        input.value = value;
        if (value === 'old') return new Promise(resolve => { finish = resolve; });
      }
    } } });
    const old = api.load({ region: 'old' });
    api.load({ region: 'current' });
    api.setValue('region', 'draft');
    finish(true);
    await old;
    const dirty = api.isDirty();
    api.reset();
    return [dirty, api.getValues().region];
  })).toEqual([true, 'current']);
});

test('Agri search, paging, boolean filter, device and hierarchical resource replacement', async ({ page }) => {
  await page.goto('/examples/applications/agri/');
  await page.getByRole('link', { name: '农场管理' }).click();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(5);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(rows.first()).toContainText('石桥农场');
  const search = page.locator('.nb-data-toolbar input[type=search]');
  await search.fill('果园');
  await search.press('Enter');
  await expect(rows).toHaveCount(2);
  await page.locator('.nb-data-toolbar select').selectOption({ label: '暂停' });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('南山果园');
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(rows).toHaveCount(2);
  await expect(search).toHaveValue('果园');
  await search.fill('');
  await search.press('Enter');
  await expect(rows).toHaveCount(5);
  await page.goto('/examples/advanced/agri/');
  await page.locator('#records').selectOption('1');
  await expect(page.locator('#plot')).toHaveValue('s1');
  await page.locator('.nb-tree-select > button').first().click();
  await page.getByRole('treeitem', { name: '北区' }).click();
  await page.getByRole('treeitem', { name: '一号田' }).click();
  await expect(page.locator('#plot')).toHaveValue('n1');
  await page.locator('#records').selectOption('-1');
  await expect(page.locator('#plot')).toHaveValue('');
});

test('custom tree renderers refresh and rejected selection restores the original field', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const { createSelect } = await import('/dist/components/select.js');
    const host = make(), field = make('select');
    field.add(new Option('Keep', '0'));
    const before = field.outerHTML;
    let rejected = false;
    try { createSelect(field, { value: {} }); } catch { rejected = true; }
    let title = 'old';
    const tree = createTree(host, { nodes: [{ id: 0 }], render: () => title });
    title = 'new';
    tree.setValue(0);
    return [rejected, before === field.outerHTML, host.textContent, document.querySelectorAll('.nb-combobox').length];
  })).toEqual([true, true, 'new', 0]);
});

test('invalid gallery records do not leave a preview dialog behind', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createImageUpload } = await import('/dist/components/image-upload.js');
    const input = make('input');
    input.type = 'file';
    try { createImageUpload(input, { images: [null] }); } catch (error) {
      return [error.name, document.body.childElementCount];
    }
  })).toEqual(['TypeError', 1]);
});

test('overlapping page refreshes ignore obsolete rejection and late results after disposal', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createListPage } = await import('/dist/components/list-page.js');
    const host = make(), requests = [];
    const api = createListPage(host, { table: {
      columns: [{ field: 'label' }],
      dataSource: (_, { signal }) => new Promise((resolve, reject) => requests.push({ resolve, reject, signal }))
    } });
    const latest = api.refresh();
    requests[1].resolve({ rows: [{ label: 'current' }], total: 1 });
    await latest;
    requests[0].reject(Error('old'));
    await Promise.resolve();
    const before = [requests[0].signal.aborted, host.querySelector('td').textContent];
    const last = api.refresh();
    api.destroy();
    requests[2].resolve({ rows: [{ label: 'late' }], total: 1 });
    await last;
    return [...before, requests[2].signal.aborted, host.childNodes.length];
  })).toEqual([true, 'current', true, 0]);
});
