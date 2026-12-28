// Compare built checkouts with identical workloads. Keep GC out of the timing samples.
import { workflow } from '../../tests/workflow.mjs';
import { chromium } from '@playwright/test';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: resolve(process.argv[2] || '.'), env: { ...process.env, PORT: '4221' }, stdio: ['ignore','pipe','inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout,'data'), once(server,'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:4221/examples/minimal/');
  const summary = await page.evaluate(async () => {
    const component = name => import('/dist/components/' + name + '.js');
    const { createForm } = await component('form');
    const { createRepeat } = await component('repeat');
    const { createTable } = await component('table');
    const { createPagination } = await component('pagination');
    const { createSelect } = await component('select');
    const { createAutoComplete } = await component('auto-complete');
    const { generate, columns } = await import('/examples/data/large/rows.js');
    const { localProcessor } = await import('/dist/data/local.js');
    const { columnsFor } = await import('/dist/data/query.js');
    const host = tag => {
      const node = document.createElement(tag);
      document.body.append(node);
      return node;
    };
    const samples = {};
    async function sample(name, run) {
      for (let round = -3; round < 21; round++) {
        await run(async (step, fn, batch = 1) => {
          const start = performance.now();
          for (let i = 0; i < batch; i++) await fn(i);
          const ms = (performance.now() - start) / batch;
          if (round >= 0) (samples[name + '/' + step] ??= []).push(ms);
        });
      }
    }
    const input = node => node.dispatchEvent(new Event('input', { bubbles: true }));
    document.body.replaceChildren();
    const nav = host('nav');
    const pager = createPagination(nav, { total: 100000 });
    await sample('Pagination', time => time('move', i => pager.setPage(2 - i % 2), 100));
    pager.destroy();
    nav.remove();
    for (const size of [100,1000,10000,100000]) {
      const node = host('table');
      const data = generate(size);
      for (const row of data) row.day = row.id % 2 ? '2024-02-29' : '2025-02-28';
      const fields = [...columns, { field: 'day', filter: 'date' }];
      const range = { max: '2024-12-31' };
      const process = localProcessor(columnsFor(fields));
      await sample('Table/' + size, async time => {
        const table = createTable(node, { data, columns: fields, rowKey: 'id', selection: 'multiple' });
        await time('date', () => table.setFilter('day', range));
        await time('multi', () => table.setFilter('active', true));
        await time('multi CPU', () => process(data, { filters: { day: range, active: true } }), 5);
        await table.clearFilters();
        await time('size', i => table.setPageSize(i % 2 ? 20 : 10), 6);
        await time('select page', () => node.querySelector('thead input').click(), 10);
        await time('refresh', () => table.refresh());
        table.destroy();
      });
      node.remove();
    }
    for (const count of [10,50,100,500,1000]) {
      const form = host('form');
      const data = {};
      for (let i = 0; i < count; i++) {
        const field = document.createElement('input');
        field.name = 'f' + i;
        data[field.name] = 'ok';
        form.append(field);
      }
      const last = form.lastChild;
      await sample('Form/' + count, async time => {
        let api;
        await time('init', () => { api = createForm(form, { onSubmit: () => true }); });
        await time('load', () => api.load(data));
        await time('input', i => { last.value = String(i); input(last); }, 40);
        await time('one', () => api.validateField(last.name));
        await time('validate', () => api.validate());
        await time('submit', async () => { if (!await api.submit()) throw Error('Submit failed'); });
        await time('reset', () => api.reset());
        await time('destroy', api.destroy);
        const conditional = createForm(form, { conditions: { f0: { visible: values => !!values[last.name] } } });
        await time('condition', i => { last.value = i % 2 ? 'x' : ''; input(last); }, 10);
        conditional.destroy();
      });
      form.remove();
    }
    const form = host('form');
    const api = createForm(form);
    const repeat = createRepeat(form, { form: api, fields: [{ name: 'device' }] });
    const records = Array.from({ length: 100 }, (_, device) => ({ device }));
    await sample('Repeat/100', time => time('load', () => repeat.load(records)));
    repeat.destroy();
    api.destroy();
    form.remove();
    for (const size of [100,1000,10000]) {
      const options = Array.from({ length: size }, (_, value) => ({ value, label: 'Device ' + value }));
      for (const [tag, factory] of [['input', createAutoComplete], ['select', createSelect]]) {
        const node = host(tag);
        await sample(tag + '/' + size, async time => {
          let control;
          await time('init', () => { control = factory(node, { options, searchable: true, multiple: true }); });
          await time('open', control.open);
          await time('typing', i => { control.target.value = i % 2 ? 'Device' : 'Device 9'; input(control.target); }, 6);
          await time('keyboard', () => control.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })), 5);
          await time('choose', () => document.querySelector('.nb-option').click(), tag === 'select' ? 10 : 1);
          await time('close', control.close);
          await time('destroy', control.destroy);
        });
        node.remove();
      }
    }
    return Object.fromEntries(Object.entries(samples).map(([key, values]) => {
      values.sort((a,b) => a-b);
      return [key, [values[10], values[19]].map(ms => +ms.toFixed(4))];
    }));
  });
  await page.reload();
  const session = await page.context().newCDPSession(page);
  const checkpoints = [];
  async function collect() {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await session.send('HeapProfiler.collectGarbage');
  }
  for (const count of [10,100,200,200,200,200,200]) {
    const { saves, checks, ms } = await page.evaluate(workflow, count);
    await collect();
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    checkpoints.push({ saves, checks, perCycle:ms/count, usedSize, ...await session.send('Memory.getDOMCounters') });
  }
  // Hold the actual controllers while releasing the application's old records.
  await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const { createSelect } = await import('/dist/components/select.js');
    const { createTree } = await import('/dist/components/tree.js');
    const make = tag => document.body.appendChild(document.createElement(tag));
    const rows = () => Array.from({length:10000}, (_,id) => ({id,value:id}));
    const data = rows(), options = rows(), nodes = rows();
    const table = createTable(make('table'),{columns:[{field:'id'}],data});
    const select = createSelect(make('select'),{options});
    const tree = createTree(make('div'),{options:[{id:'root',children:nodes}]});
    select.open();
    select.close();
    await table.setData([]);
    select.update({context:1});
    tree.update({nodes:[]});
    window.handles = [table, select, tree];
    window.oldRows = [data, options, nodes].map(list => new WeakRef(list[0]));
  });
  const retained = [];
  for (const stage of ['replaced','destroyed']) {
    if (stage === 'destroyed') await page.evaluate(() => window.handles.forEach(api => api.destroy()));
    await collect();
    retained.push({ stage, alive:await page.evaluate(() => window.oldRows.map(ref => !!ref.deref())) });
  }
  console.log(JSON.stringify({summary,checkpoints,retained}, null, 2));
} finally {
  server.kill();
  await browser?.close();
}
