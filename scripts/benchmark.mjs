import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { arch, cpus, platform } from 'node:os';
import { chromium } from '@playwright/test';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: { ...process.env, PORT: '4198' }, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  console.log(platform(), arch(), cpus()[0].model, 'Chromium', browser.version());
  await page.goto('http://127.0.0.1:4198/examples/minimal/');
  const results = await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const { localProcessor } = await import('/dist/data/local.js');
    const { columnsFor } = await import('/dist/data/query.js');
    const { generate, columns } = await import('/examples/data/large/rows.js');
    const process = localProcessor(columnsFor(columns));
    const base = { search: '', filters: {}, sort: null };
    const host = document.createElement('table');
    document.body.replaceChildren(host);
    const output = [];
    for (const size of [100, 1000, 10000, 100000]) {
      const data = generate(size);
      const replacement = data.slice().reverse();
      const samples = {};
      for (let i = -2; i < 9; i++) {
        function time(name, run) {
          const start = performance.now();
          const result = run();
          if (name !== 'initialize' && !name.endsWith('CPU')) void document.body.offsetHeight;
          const duration = performance.now() - start;
          if (i >= 0) (samples[name] ??= []).push(duration);
          return result;
        }
        const opts = { data, columns, rowKey: 'id', selection: 'multiple', search: true };
        const table = time('initialize', () => createTable(host, opts));
        // Charge first layout separately. Include the synchronous style and
        // layout flush for subsequent UI operations, excluding paint.
        time('firstLayout', () => host.offsetHeight);
        const root = host.closest('.nb-datatable');
        const count = document.createTreeWalker(root, NodeFilter.SHOW_ALL);
        let nodes = 1;
        while (count.nextNode()) nodes++;
        if (host.tBodies[0].rows.length !== 20) throw Error('Unbounded first page');
        time('page', () => table.setPage(2));
        table.setPage(1);
        void host.offsetHeight;
        time('select', () => host.querySelector('thead input').click());
        table.clearSelection();
        void host.offsetHeight;
        time('search', () => table.setSearch('Sensor 1'));
        table.setSearch('');
        void host.offsetHeight;
        time('filter', () => table.setFilter('active', true));
        table.clearFilters();
        void host.offsetHeight;
        time('numeric', () => table.setSort('value', 'asc'));
        time('text', () => table.setSort('name', 'asc'));
        time('replace', () => table.setData(replacement));
        if (table.getState().status !== 'ready') throw Error('Bad result');
        time('destroy', () => table.destroy());
        time('searchCPU', () => process(data, { ...base, search: 'Sensor 1' }));
        time('filterCPU', () => process(data, { ...base, filters: { active: true } }));
        for (const field of ['value', 'name']) {
          time(field + 'CPU', () => process(data, { ...base, sort: { field, direction: 'asc' } }));
        }
        if (i === 8) output.push({ size, nodes, ...Object.fromEntries(Object.entries(samples).map(([name, values]) =>
          [name, Number(values.sort((a, b) => a - b)[4].toFixed(2))])) });
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    }
    return output;
  });
  console.table(results);
} finally {
  server.kill();
  await browser?.close();
}
