// Build with no previous output. Serve only the resulting distribution and a fresh HTML file.
import { mkdtempSync, cpSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import catalog from './catalog.mjs';
import { binary } from '../../compiler/src/native.mjs';

const root = resolve(process.argv[2] || '.');
const dir = mkdtempSync(resolve(tmpdir(), 'netbaui-consumer-'));
let server, browser;
try {
  cpSync(resolve(root, 'src'), dir + '/src', { recursive: true });
  execFileSync(binary, ['dist'], { cwd: dir, env: { ...process.env, PATH: '' } });
  rmSync(dir + '/src', { recursive: true });
  const files = path => readdirSync(path, { recursive: true }).filter(file => /\.(css|js|ts)$/.test(file)).sort();
  const assets = files(dir + '/dist');
  assert.deepEqual(assets, files(root + '/dist'));
  for (const file of assets) assert.deepEqual(readFileSync(dir + '/dist/' + file), readFileSync(root + '/dist/' + file), file);
  mkdirSync(dir + '/examples');
  writeFileSync(dir + '/examples/index.html', `<!doctype html><meta charset="utf-8">
    <link rel="stylesheet" href="/dist/netbaui.min.css">
    <button class="nb-button" data-nb-toggle="dialog" data-nb-target="#box">Open</button>
    <dialog class="nb-dialog" id="box"><button data-nb-close>Close</button></dialog>`);
  server = spawn(process.execPath, [resolve(root, 'scripts/serve.mjs')], { cwd: dir,
    env: { ...process.env, PORT: '4220' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:4220/examples/');
  assert.deepEqual(await page.evaluate(() => [
    performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('.js')).length,
    getComputedStyle(document.querySelector('button')).getPropertyValue('--nb-color-text') !== ''
  ]), [0, true]);
  const standalone = assets.filter(file => file.startsWith('netbaui') && !file.endsWith('-core.js') && file.endsWith('.js'));
  assert.equal(standalone.length, 24);
  await page.route('**/dist/*/*.js', route => route.abort());
  for (const file of standalone) {
    const names = await page.evaluate(async name => {
      const module = await import('/dist/' + name);
      if (module.bindings) {
        document.querySelector('button').click();
        if (!document.querySelector('dialog').open) throw Error('Unbound trigger');
        document.querySelector('[data-nb-close]').click();
        module.bindings.destroy();
      }
      return Object.keys(module);
    }, file);
    assert(names.length > 0, file);
  }
  await page.unrouteAll();
  const controllers = catalog.filter(c => assets.includes('components/' + c.name + '.js'));
  for (const { name, methods } of controllers) {
    const actual = await page.evaluate(async name => {
      document.body.replaceChildren();
      const make = (tag = 'div', parent = document.body) => parent.appendChild(document.createElement(tag));
      const [factory] = Object.values(await import('/dist/components/' + name + '.js'));
      const tags = { dialog: 'dialog', drawer: 'dialog', dropdown: 'button', collapse: 'details', form: 'form',
        menu: 'nav', breadcrumb: 'nav', table: 'table', select: 'select', 'tree-select': 'select', cascader: 'select' };
      const types = { 'auto-complete': 'text', 'date-picker': 'date', 'date-range-picker': 'date',
        'time-picker': 'time', 'date-time-picker': 'datetime-local', upload: 'file', 'image-upload': 'file' };
      const host = make(types[name] ? 'input' : tags[name]);
      if (types[name]) host.type = types[name];
      if (name === 'confirm') {
        const decision = factory();
        factory.destroyAll();
        if (await decision !== false) throw Error('Dialog cancellation');
        return [];
      }
      const config = {};
      if (name === 'accordion') make('details', host);
      if (name === 'tooltip') config.text = 'Help';
      if (name === 'tabs') {
        const list = make('div', host);
        list.dataset.nbTablist = '';
        make('button', list).dataset.nbTab = 'first';
        make('div', host).id = 'first';
      }
      if (['popover', 'dropdown'].includes(name)) config.target = make();
      if (name === 'app-layout') host.className = 'nb-app';
      if (name === 'master-detail') host.className = 'nb-master-detail';
      if (name === 'split-pane') {
        host.className = 'nb-split';
        make('section', host);
        make('section', host);
      }
      if (name === 'date-range-picker') {
        config.end = make('input');
        config.end.type = 'date';
      }
      if (name === 'table' || name === 'list-page') {
        const table = { columns: [{ field: 'id' }], data: [{ id: 0 }] };
        if (name === 'list-page') config.table = table;
        else Object.assign(config, table);
      }
      if (name === 'detail-page') config.sections = [];
      if (name === 'data-form' || name === 'repeat') config.fields = [{ name: 'v' }];
      if (name === 'repeat') config.form = (await import('/dist/components/form.js')).createForm(make('form'));
      const api = name === 'loading' ? factory.show(host) : name === 'toast' ? factory.info('Ready') :
        name === 'notification' ? factory.show({ description: 'Ready' }) : (factory.init ?? factory)(host, config);
      const keys = Object.keys(api).filter(key => typeof api[key] === 'function').sort();
      if (api.destroy) {
        const init = factory.init ?? factory;
        if (init(host, config) !== api) throw Error('Duplicate ' + name);
        api.destroy();
        api.destroy();
        const next = init(host, config);
        api.destroy();
        if (api === next || init(host, config) !== next) throw Error('Stale ' + name);
        next.destroy();
      } else if (api.dismiss) {
        api.dismiss();
        api.dismiss();
      } else {
        api.hide();
        api.hide();
      }
      config.form?.destroy();
      return keys;
    }, name);
    assert.deepEqual(actual, methods.slice().sort(), name);
  }
  assert.deepEqual(errors, []);
  console.log(assets.length, 'reproducible files,', standalone.length, 'standalone entries,', controllers.length, 'controller contracts');
} finally {
  server?.kill();
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
