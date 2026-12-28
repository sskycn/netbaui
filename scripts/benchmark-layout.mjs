import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { arch, cpus, platform } from 'node:os';
import { chromium } from '@playwright/test';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: { ...process.env, PORT: '4201' }, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  console.log(platform(), arch(), cpus()[0].model, 'Chromium', browser.version());
  await page.goto('http://127.0.0.1:4201/examples/minimal/');
  const results = await page.evaluate(async () => {
    const { createAppLayout, createMenu, createSplitPane } = await import('/dist/netbaui-layout-core.js');
    const { createDetailPage, createListPage, createDashboard, createFormPage } = await import('/dist/netbaui-pages-core.js');
    const output = [];
    function host(className, tag = 'div', parent = document.body) {
      const node = document.createElement(tag);
      node.className = className;
      parent.append(node);
      return node;
    }
    async function measure(name, size, run) {
      const samples = [];
      let rendered;
      for (let i = -2; i < 9; i++) {
        const start = performance.now();
        const result = await run();
        void document.body.offsetHeight;
        const elapsed = performance.now() - start;
        if (i >= 0) samples.push(elapsed);
        rendered = result?.count;
        result?.dispose?.();
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      output.push({ name, size, medianMs: Number(samples.sort((a,b) => a - b)[4].toFixed(2)), rendered });
    }
    const shell = host('nb-app');
    host('nb-app-header', 'header', shell);
    const nav = host('nb-menu', 'nav', host('nb-sidebar', 'aside', shell));
    const content = host('nb-app-content', 'main', shell);
    await measure('Shell initialization', 1, () => ({ dispose: createAppLayout(shell).destroy }));
    const layout = createAppLayout(shell);
    await measure('Collapse + expand', 20, () => {
      for (let i = 0; i < 20; i++) {
        layout.collapse();
        void shell.offsetWidth;
        layout.expand();
        void shell.offsetWidth;
      }
    });
    function items(length) {
      return Array.from({ length }, (_, id) => ({ id, label: 'Item ' + id, href: '#' + id }));
    }
    for (const size of [20,100,1000]) {
      const rows = items(size);
      await measure('Flat menu', size, () => {
        const menu = createMenu(nav, { items: rows });
        return { count: nav.children.length, dispose: menu.destroy };
      });
    }
    const nested = [ { id: 'root', label: 'Group', children: items(1000) } ];
    await measure('Collapsed menu', 1000, () => {
      const menu = createMenu(nav, { items: nested });
      return { count: nav.querySelectorAll('a').length, dispose: menu.destroy };
    });
    const rows = items(100);
    const menu = createMenu(nav, { items: rows });
    await measure('Active changes', 100, () => {
      for (const item of rows) menu.setActive(item.id);
    });
    await measure('Replace menu', 100, () => menu.setItems(rows));
    const detail = { title: 'Detail', sections: [{ fields: rows.slice(0, 10).map(row => ({ label: row.label, field: 'id' })) }], data: { id: 0 } };
    for (const [label, initialize] of [
      ['Detail', () => createDetailPage(content, detail)],
      ['Dashboard', () => createDashboard(content, { metrics: rows.slice(0, 4) })],
      ['Form', () => createFormPage(content, { form: { fields: [{ name: 'item', required: true }] } })],
      ['List', () => createListPage(content, { table: { columns: [{ field: 'id', title: 'ID' }], data: rows } })]
    ]) await measure(label + ' initialization', 1, () => ({ dispose: initialize().destroy }));
    await measure('Detail mount + destroy', 100, () => {
      for (let i = 0; i < 100; i++) createDetailPage(content, detail).destroy();
    });
    const split = host('nb-split', 'div', content);
    split.append(document.createElement('div'), document.createElement('div'));
    const pane = createSplitPane(split);
    await measure('Split resize', 100, () => {
      for (let i = 0; i < 100; i++) {
        pane.setSize(200 + i);
        void split.offsetWidth;
      }
    });
    pane.destroy();
    menu.destroy();
    layout.destroy();
    return output;
  });
  console.table(results);
} finally {
  server.kill();
  await browser?.close();
}

// Compare against a single tree-shaken bundle of the same existing dependencies.
const { build } = await import('esbuild');
const { gzipSync, brotliCompressSync } = await import('node:zlib');
for (const [name, entry] of [
  ['Existing table + form + data-form', ['table', 'form', 'data-form']],
  ['Pages', 'netbaui-pages-core'], ['Layout', 'netbaui-layout-core'],
  ...['app-layout', 'menu', 'breadcrumb', 'master-detail', 'split-pane', 'list-page', 'detail-page', 'form-page', 'dashboard']
    .map(name => [name, 'components/' + name])
]) {
  const input = Array.isArray(entry) ? {
    stdin: { contents: entry.map(path => "export * from './dist/components/" + path + ".js';").join('\n'), resolveDir: process.cwd() }
  } : { entryPoints: ['dist/' + entry + '.js'] };
  const result = await build({ ...input, bundle: true, format: 'esm', target: 'es2022', write: false, minify: true });
  const bytes = result.outputFiles[0].contents;
  console.log(name, bytes.length, 'bytes | gzip', gzipSync(bytes).length, '| Brotli', brotliCompressSync(bytes).length);
}
