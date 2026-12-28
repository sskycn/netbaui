import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, platform, arch } from 'node:os';
import { resolve } from 'node:path';
import { scenarios } from './scenarios.mjs';

const dir = resolve(process.argv[2] || '.');
const output = resolve(process.argv[3] || 'test-results/review');
const rounds = 21;
const base = 'http://127.0.0.1:4218';
mkdirSync(output, { recursive: true });
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: dir, env: { ...process.env, PORT: '4218' }, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(base + '/examples/minimal/');
  const results = await page.evaluate(scenarios, rounds);
  const summary = {};
  for (const [key, samples] of Object.entries(results.samples)) {
    const sorted = samples.slice().sort((a,b) => a - b);
    summary[key] = [sorted[10], sorted[19]].map(n => Number(n.toFixed(3)));
  }
  const environment = { node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0].model,
    cores: cpus().length, memory: totalmem(), chromium: browser.version(), rounds };
  console.log(environment, results.evidence);
  console.table(summary);

  // Separate allocation and GC probes from latency samples.
  await page.reload();
  const cdp = await page.context().newCDPSession(page);
  const heap = [];
  await page.evaluate(async () => {
    const { createTree } = await import('/dist/components/tree.js');
    const { createDashboard } = await import('/dist/components/dashboard.js');
    const { createMenu } = await import('/dist/components/menu.js');
    const { createSelect } = await import('/dist/components/select.js');
    const nav = document.createElement('nav');
    const root = document.createElement('div');
    const select = document.createElement('select');
    document.body.replaceChildren(root, nav, select);
    const nodes = Array.from({ length: 12 }, (_, id) => ({ id, label: 'Item ' + id, value: id, href: '#' + id }));
    window.exercise = count => {
      for (let i = 0; i < count; i++) {
        const tree = createTree(root, { nodes, checkable: true });
        tree.setValue(i % 12);
        tree.destroy();
        const chart = createDashboard(root, { metrics: nodes });
        chart.update(1, { value: i });
        chart.destroy();
        const control = createSelect(select, { options: nodes });
        control.setValue(0);
        control.destroy();
        const menu = createMenu(nav, { items: nodes });
        menu.setActive(0);
        menu.destroy();
      }
    };
  });
  for (const count of [25, 250, 250, 250]) {
    await page.evaluate(n => window.exercise(n), count);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    heap.push({ usedSize, ...await cdp.send('Memory.getDOMCounters') });
  }
  console.table(heap);
  writeFileSync(output + '/performance.json', JSON.stringify({ environment, ...results, summary, heap }, null, 2));

  for (const width of [320,360,390,768,1024,1280,1440,1920]) {
    await page.setViewportSize({ width, height: 860 });
    for (const route of ['agri/index','admin/users']) {
      await page.goto(base + '/examples/applications/' + route + '.html');
      if (route.includes('agri')) await page.locator('.nb-metric[aria-busy="false"]').first().waitFor();
      else await page.locator('tbody tr').first().waitFor();
      if (width === 390 || width === 1440) await page.locator('#theme').click();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map(a => a.finished));
        if (document.documentElement.scrollWidth > innerWidth + 1) throw Error('Unexpected overflow');
      });
      await page.screenshot({ path: output + '/' + route.split('/')[0] + '-' + width + '.png', animations: 'disabled' });
    }
  }
} finally {
  server.kill();
  await browser?.close();
}
