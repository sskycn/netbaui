// Playwright serializes this function into an isolated browser page.
export async function scenarios(rounds) {
  const { dialog, dropdown, tooltip, notification } = await import('/dist/netbaui-core.js');
  const { createMenu, createAppLayout } = await import('/dist/netbaui-layout-core.js');
  const { createDashboard, createListPage, createFormPage, createDetailPage } = await import('/dist/netbaui-pages-core.js');
  const { createTree } = await import('/dist/components/tree.js');
  const { createSelect } = await import('/dist/components/select.js');
  const { createTable } = await import('/dist/components/table.js');
  const { createForm } = await import('/dist/components/form.js');
  const { localProcessor } = await import('/dist/data/local.js');
  const { columnsFor } = await import('/dist/data/query.js');
  const { generate, columns } = await import('/examples/data/large/rows.js');
  const samples = {};
  const evidence = {};
  const api = {};
  const body = document.body;
  body.replaceChildren();
  const host = (tag = 'div', parent = body, cls = '') => {
    const node = document.createElement(tag);
    node.className = cls;
    parent.append(node);
    return node;
  };
  const flush = () => body.offsetHeight;
  function record(name, start) {
    const elapsed = performance.now() - start;
    (samples[name] ??= []).push(elapsed);
  }
  function measure(name, run, layout = true) {
    const start = performance.now();
    const value = run();
    if (layout) flush();
    record(name, start);
    return value;
  }
  async function repeat(name, sizes, scenario) {
    for (const size of sizes) {
      const run = scenario(size);
      const time = (step, fn, layout) => measure([name, size, step].join('/'), fn, layout);
      for (let i = 0; i < rounds + 3; i++) await run(time);
      body.replaceChildren();
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  }
  function methods(name, handle) {
    api[name] ??= Object.keys(handle).filter(key => typeof handle[key] === 'function').sort();
  }
  function changes(name, node, work) {
    const observer = new MutationObserver(() => {});
    observer.observe(node, { childList: true, attributes: true, subtree: true });
    work();
    const records = observer.takeRecords();
    observer.disconnect();
    evidence[name] = { writes: records.length,
      removed: records.reduce((n, r) => n + r.removedNodes.length, 0) };
  }

  await repeat('Interaction', [10], count => {
    const modal = dialog.init(host('dialog'));
    const trigger = host('button');
    const target = host('div', body, 'nb-dropdown');
    host('button', target).setAttribute('role', 'menuitem');
    const menu = dropdown.init(trigger, { target });
    const batch = fn => { for (let i = 0; i < count; i++) fn(); };
    return time => {
      time('dialog', () => batch(() => { modal.open(trigger); modal.close(); }));
      time('dropdown', () => batch(() => { menu.open(); menu.close(); }));
      time('tooltip', () => batch(() => {
        const tip = tooltip.init(trigger, { text: 'Help' });
        tip.show();
        tip.destroy();
      }));
      time('notifications', () => {
        batch(() => notification.show({ description: 'Ready' }));
        notification.clear();
      });
    };
  });
  await repeat('Table', [1000, 10000, 100000], size => {
    const data = generate(size), replacement = data.slice().reverse();
    const process = localProcessor(columnsFor(columns));
    const node = host('table');
    const query = { search: '', filters: {}, sort: null };
    return time => {
      const table = time('init', () => createTable(node, { data, columns, rowKey: 'id', selection: 'multiple' }), false);
      time('first layout', flush);
      methods('table', table);
      if (node.tBodies[0].rows.length !== 20) throw Error('Expected bounded page');
      time('page', () => table.setPage(2));
      const row = node.querySelector('tbody tr');
      time('select', () => row.querySelector('input').click());
      if (!row.isConnected) throw Error('Row replacement');
      time('replace', () => table.setData(replacement));
      for (const field of ['value', 'name']) {
        time(field + ' sort CPU', () => process(data, { ...query, sort: { field, direction: 'asc' } }), false);
      }
      time('search CPU', () => process(data, { ...query, search: 'Sensor 1' }), false);
      time('filter CPU', () => process(data, { ...query, filters: { active: true } }), false);
      time('destroy', table.destroy);
    };
  });
  await repeat('Form', [10, 100, 500], size => {
    const node = host('form');
    const data = {};
    for (let i = 0; i < size; i++) {
      const input = host('input', node);
      input.name = 'value' + i;
      input.required = true;
      input.type = i % 2 ? 'number' : 'text';
      data[input.name] = i;
    }
    return async time => {
      node.reset();
      flush();
      const form = time('init', () => createForm(node));
      methods('form', form);
      time('load', () => form.load(data));
      time('read', form.getValues);
      time('edit', () => form.setValue('value' + (size - 1), 7));
      time('dirty', form.isDirty);
      const start = performance.now();
      if (!await form.validate()) throw Error('Invalid form');
      flush();
      record('Form/' + size + '/validate', start);
      time('reset', form.reset);
      time('destroy', form.destroy);
    };
  });
  await repeat('Select', [100, 1000, 10000], size => {
    const options = Array.from({ length: size }, (_, value) => ({ value, label: 'Device ' + value }));
    const node = host('select');
    return time => {
      const select = time('init', () => createSelect(node, { options, searchable: true }));
      methods('select', select);
      time('open', select.open);
      time('search', () => {
        select.target.value = 'Device 1';
        select.target.dispatchEvent(new Event('input', { bubbles: true }));
      });
      time('select', () => select.setValue(size - 1));
      time('update', () => select.update({ options }));
      time('destroy', select.destroy);
    };
  });
  await repeat('Tree', [1000, 10000], size => {
    const nodes = Array.from({ length: size / 100 }, (_, id) => ({ id, label: 'Group ' + id,
      children: Array.from({ length: 99 }, (_, j) => ({ id: id + '-' + j, label: 'Site ' + id + '-' + j })) }));
    const node = host();
    return time => {
      const tree = time('init', () => createTree(node, { nodes, checkable: true }));
      methods('tree', tree);
      time('expand', () => tree.expand(0));
      time('check', () => node.children[1].click());
      time('collapse', () => tree.collapse(0));
      time('search', () => tree.search('Site 0-1'));
      time('replace', () => tree.update({ nodes }));
      if (!evidence.tree) changes('tree', node, () => node.children[0].click());
      tree.destroy();
    };
  });
  await repeat('Navigation', [100, 1000], size => {
    const app = host('div', body, 'nb-app');
    const nav = host('nav', host('aside', app, 'nb-sidebar'), 'nb-menu');
    host('main', app, 'nb-app-content');
    const layout = createAppLayout(app);
    const links = Array.from({ length: size }, (_, id) => ({ id, label: 'Page ' + id, href: '#' + id }));
    const items = [{ id: 'g', label: 'Group', children: links }];
    return time => {
      const menu = time('init', () => createMenu(nav, { items }));
      methods('menu', menu);
      time('expand', () => menu.expand('g'));
      time('100 active', () => { for (let i = 0; i < 100; i++) menu.setActive(i); });
      if (!evidence.menu) changes('menu', nav, () => menu.setActive(99));
      time('replace', () => menu.setItems(items));
      time('sidebar', () => { layout.collapse(); flush(); layout.expand(); });
      menu.destroy();
    };
  });
  await repeat('Page', [1], () => {
    const chart = host(), list = host(), detail = host(), editor = host();
    const data = generate(100);
    return time => {
      const dashboard = time('dashboard', () => createDashboard(chart, { metrics: data.slice(0, 4) }));
      time('metric', () => dashboard.update(0, { value: 1 }));
      if (!evidence.metric) changes('metric', chart, () => dashboard.update(0, { value: 2 }));
      const page = time('list', () => createListPage(list, { table: { columns, data } }));
      const form = createFormPage(editor, { form: { fields: [{ name: 'name' }] } });
      const record = createDetailPage(detail, { sections: [{ fields: [{ field: 'name', label: 'Name' }] }] });
      flush();
      time('detail', () => record.setData(data[0]));
      time('form', () => form.load(data[0]));
      time('destroy', () => { for (const child of [form, record, page, dashboard]) child.destroy(); });
    };
  });
  return { samples: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, values.slice(3)])), evidence, api };
}
