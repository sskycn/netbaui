import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { bundle as compile } from '../compiler.mjs';
import { binary } from '../../compiler/src/native.mjs';
import { chromium } from '@playwright/test';

const root = resolve(process.argv[2] || '.');
const output = resolve(process.argv[3] || 'test-results/review');
mkdirSync(output, { recursive: true });
const read = name => readFileSync(resolve(root, name));
const files = dir => readdirSync(resolve(root, dir), { recursive: true, withFileTypes: true })
  .filter(file => file.isFile() && file.name !== '.DS_Store')
  .map(file => file.parentPath.slice(root.length + 1) + '/' + file.name).sort();
function count(paths) {
  let bytes = 0, lines = 0;
  for (const name of paths) {
    const data = read(name);
    bytes += data.length;
    lines += data.toString().split('\n').length - 1;
  }
  return { files: paths.length, bytes, lines };
}
function sizes(data) {
  return { raw: data.length, gzip: gzipSync(data).length, brotli: brotliCompressSync(data).length };
}
const sources = files('src');
const counts = Object.fromEntries(['src','dist','tests','examples','docs','scripts'].map(dir => [dir, count(files(dir))]));
for (const ext of ['css', 'js']) counts[ext] = count(sources.filter(p => p.endsWith('.' + ext)));
const assets = Object.fromEntries(files('dist').map(name => [name, sizes(read(name))]));
const pkg = JSON.parse(read('package.json'));
const durations = [];
// Existing dist is rebuilt without package-manager startup. Report fresh builds separately.
for (let i = -1; i < 9; i++) {
  const start = performance.now();
  const run = spawnSync(binary, ['dist'], { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) throw Error(run.stderr);
  if (i >= 0) durations.push(Math.round(performance.now() - start));
}
const profiles = {
  interactions: ['dist/netbaui-core.js'],
  dialog: ['dist/components/dialog.js'],
  auto: [pkg.exports['./auto'].slice(2)],
  autoAndDialog: [pkg.exports['./auto'].slice(2),'dist/components/dialog.js'],
  tableAndForm: ['dist/components/table.js','dist/components/form.js'],
  dialogToast: ['dist/components/dialog.js', 'dist/components/toast.js'],
  ...Object.fromEntries(['pagination','table','form','data-form','select','tree','date-picker','upload',
    'app-layout','list-page'].map(name => [name, ['dist/components/' + name + '.js']])),
  agri: ['dashboard','directory','detail','settings'].map(name => 'examples/applications/' + name + '.js')
};
const bundles = new Map();
function bundle(paths, minify) {
  const key = JSON.stringify(paths);
  if (!bundles.has(key)) {
    const source = paths.map(path => {
      const names = path === 'dist/components/dialog.js' && paths.includes('dist/netbaui.js')
        ? '{dialog as modularDialog}' : '*';
      return "export " + names + " from './" + path + "';";
    }).join('\n');
    bundles.set(key, compile(paths.length === 1 ? { entry: paths[0], cwd: root } : { source, cwd: root }));
  }
  const { min, code, inputs } = bundles.get(key);
  return { ...sizes(minify ? min : code), inputs };
}
const server = spawn(process.execPath, ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, PORT: '4219' },
  stdio: ['ignore','pipe','inherit'] });
let browser;
const results = {};
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const shared = ['dist/core/dom.js'];
  const base = bundle(shared, true);
  const origin = 'http://127.0.0.1:4219/';
  for (const [name, paths] of Object.entries({ css: [], ...profiles })) {
    const page = await browser.newPage();
    const unique = new Map();
    const routes = name === 'agri' ? ['index','farms','farm','plots','devices','device','members','settings'] : ['minimal'];
    for (const route of routes) {
      await page.goto(origin + (route === 'minimal' ? 'examples/minimal/' : 'examples/applications/agri/' + route + '.html'));
      if (route === 'minimal') await page.evaluate(paths => Promise.all(paths.map(p => import('/' + p))), paths);
      for (const [path, bytes] of await page.evaluate(() => performance.getEntriesByType('resource')
        .map(e => [new URL(e.name).pathname.slice(1), e.encodedBodySize]))) {
        if (name === 'css' ? path.endsWith('.css') : path.endsWith('.js')) unique.set(path, bytes);
      }
    }
    await page.close();
    const raw = paths.length ? bundle(paths, false) : assets['dist/netbaui.css'];
    const min = paths.length ? bundle(paths, true) : assets['dist/netbaui.min.css'];
    const incremental = paths.length ? bundle([...shared, ...paths], true).gzip - base.gzip : min.gzip;
    const transfer = [...unique.values()].reduce((a,b) => a+b, 0);
    if (!transfer || [...unique].some(([url,n]) => n !== read(url).length)) throw Error('Incomplete transfer ' + name);
    results[name] = { direct: paths.length ? count(paths).bytes : raw.raw, raw, min, incremental, transfer,
      resources: Object.fromEntries(unique) };
  }
} finally {
  server.kill();
  await browser?.close();
}
console.log(counts, durations);
console.table(Object.entries(results).map(([name,r]) => ({ name, bytes: r.transfer, gzip: r.min.gzip })));
writeFileSync(output + '/profile.json', JSON.stringify({ version: pkg.version, counts, assets, durations, results }, null, 2));
