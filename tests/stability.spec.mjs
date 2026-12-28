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

test('accept retires late cascader writes and keeps the committed baseline', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { createCascader } = await import('/dist/components/cascader.js');
    const { createForm } = await import('/dist/components/form.js');
    const results = [];
    for (const method of ['setValue', 'load']) {
      const el = make('form');
      const host = el.appendChild(document.createElement('select'));
      host.name = 'site';
      let finish, signal;
      const site = createCascader(host, { options: [{ id: 1 }, { id: 3, leaf: true }],
        loadChildren(node, context) {
          signal = context.signal;
          return new Promise(resolve => { finish = resolve; });
        }
      });
      const form = createForm(el, { controls: { site } });
      const changes = [];
      el.addEventListener('nb:dirtychange', e => changes.push(e.detail.dirty));
      const pending = method === 'load' ? form.load({ site: [1, 2] }) : form.setValue('site', [1, 2]);
      form.accept();
      finish([{ id: 2, leaf: true }]);
      await pending;
      results.push([signal.aborted, form.getValue('site'), form.getFormData().getAll('site'),
        form.isDirty(), changes.slice(), el.textContent.includes('Loading'), site.target.value]);
      form.setValue('site', [3]);
      await form.reset();
      results.push(form.getValue('site'));
      form.destroy();
    }
    return results;
  });
  expect(results).toEqual([[true, [], [], false, [], false, ''], [], [true, [], [], false, [], false, ''], []]);
});

test('tree refresh removes ineligible IDs and re-evaluates check state', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const snapshots = [];
    for (const strategy of ['independent', 'cascade']) {
      const root = make();
      const tree = createTree(root, { checkable: true, strategy, leafOnly: true, expanded: [1],
        nodes: [{ id: 1, children: [2, 3, 4].map(id => ({ id, leaf: true })) }], value: [2, 3, 4],
        loadChildren: () => [{ id: 2, children: [{ id: 5, leaf: true }] },
          { id: 3, disabled: true, leaf: true }, { id: 4, leaf: true }]
      });
      await tree.refresh(1);
      snapshots.push([tree.getValues(), ...Array.from(root.children, row => row.getAttribute('aria-checked'))]);
      tree.update({ checkable: false, multiple: false, strategy: 'independent', value: 4 });
      snapshots.push([root.getAttribute('aria-multiselectable'), root.children[0].getAttribute('aria-selected')]);
      tree.destroy();
    }
    return snapshots;
  });
  expect(results).toEqual([[[4], 'false', 'false', 'false', 'true'], ['false', 'false'],
    [[4], 'mixed', 'false', 'false', 'true'], ['false', 'false']]);
});

test('concurrent expansions share success, error and cancellation', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const snapshots = [];
    for (const mode of ['success', 'error', 'collapse', 'destroy']) {
      let resolve, reject, calls = 0;
      const tree = createTree(make(), { nodes: [{ id: 1 }], loadChildren() {
        calls++;
        return new Promise((yes, no) => { resolve = yes; reject = no; });
      } });
      const first = tree.expand(1), second = tree.expand(1);
      if (mode === 'collapse') tree.collapse(1);
      if (mode === 'destroy') tree.destroy();
      if (mode === 'success') resolve([{ id: 2, leaf: true }]);
      if (mode === 'error') reject(new Error('offline'));
      const outcomes = await Promise.all([first, second]);
      resolve([{ id: 2, leaf: true }]);
      await Promise.resolve();
      snapshots.push([calls, first === second, ...outcomes, mode === 'destroy' ? 0 : tree.getPath(2).length]);
      tree.destroy();
    }
    return snapshots;
  });
  expect(results).toEqual([[1, true, true, true, 2], ...Array(3).fill([1, true, false, false, 0])]);
});

test('select mode is fixed, search is mutable and conditional required follows the source', async ({ page }) => {
  const values = await page.evaluate(async () => {
    const { createSelect } = await import('/dist/components/select.js');
    const { createTreeSelect } = await import('/dist/components/tree-select.js');
    const { createCascader } = await import('/dist/components/cascader.js');
    const { createForm } = await import('/dist/components/form.js');
    const el = make('form');
    const field = (name, tag = 'select') => {
      const node = el.appendChild(document.createElement(tag));
      node.name = name;
      return node;
    };
    field('state', 'input');
    const choice = createSelect(field('choice'), { multiple: false, value: 'a', options: [{ value: 'a' }] });
    const tree = createTreeSelect(field('tree'), { nodes: [{ id: 1 }], value: 1 });
    const path = createCascader(field('path'), { options: [{ id: 1 }] });
    const controls = { choice, tree, path };
    const conditions = Object.fromEntries(Object.keys(controls).map(key => [key, { required: v => v.state === 'yes' }]));
    const form = createForm(el, { controls, conditions });
    const snapshots = [];
    for (const state of ['yes', 'no']) {
      form.setValue('state', state);
      snapshots.push(Object.values(controls).map(c => [c.element.required, c.target.getAttribute('aria-required')]));
    }
    for (const api of [choice, tree]) {
      try { api.update({ multiple: true, value: [] }); }
      catch (error) { snapshots.push([error.name, api.getValue()]); }
    }
    for (const searchable of [true, false]) {
      choice.update({ searchable });
      snapshots.push([choice.target.readOnly, choice.target.getAttribute('aria-autocomplete')]);
    }
    form.destroy();
    return snapshots;
  });
  expect(values).toEqual([Array(3).fill([true, 'true']), Array(3).fill([false, 'false']),
    ['TypeError', 'a'], ['TypeError', 1], [false, 'list'], [true, 'none']]);
});

test('upload patches validate before clearing, update native constraints and restore originals', async ({ page }) => {
  const values = await page.evaluate(async () => {
    const { createUpload } = await import('/dist/components/upload.js');
    const input = make('input');
    input.type = 'file';
    input.accept = '.pdf';
    const upload = createUpload(input, { accept: '.txt' });
    upload.add([new File(['a'], 'a.txt')]);
    const result = [];
    try { upload.update({ concurrency: 0 }); } catch (error) { result.push(error.name, input.files.length); }
    let calls = 0;
    upload.update({ multiple: true, accept: ['.png', '.jpg'], concurrency: 1,
      upload() { calls++; return new Promise(() => {}); } });
    result.push(input.accept, input.multiple, upload.add([new File([], 'a.png'), new File([], 'b.jpg')]));
    upload.start();
    result.push(input.files.length, calls);
    upload.destroy();
    return [...result, input.accept, input.multiple];
  });
  expect(values).toEqual(['RangeError', 1, '.png,.jpg', true, true, 2, 1, '.pdf', false]);
});

test('submission snapshots freeze array fields and leave editable copies independent', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createForm } = await import('/dist/components/form.js');
    const el = make('form');
    const host = el.appendChild(document.createElement('select'));
    host.multiple = true;
    host.name = 'site';
    host.add(new Option('A', 'a', true, true));
    const result = [];
    const form = createForm(el, { onSubmit(values) {
      result.push(Object.isFrozen(values), Object.isFrozen(values.site), [...values.site, 'b']);
    } });
    await form.submit();
    result.push(form.getValue('site'));
    form.destroy();
    return result;
  });
  expect(result).toEqual([true, true, ['a', 'b'], ['a']]);
});
