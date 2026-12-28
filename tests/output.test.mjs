import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bundle, transform } from 'lightningcss';

test('CSS distribution remains self-contained and reproducible', () => {
  const outputs = readdirSync('dist').filter(file => file.endsWith('.css'));
  assert.equal(outputs.length, 4);
  for (const file of outputs) {
    assert.match(file, /^netbaui(-reset)?(\.min)?\.css$/);
    const code = readFileSync('dist/' + file);
    assert.deepEqual(transform({ code, filename: file }).warnings, []);
    assert.doesNotMatch(code.toString(), /@import|url\(|https?:|!important/i);
    const filename = file.includes('reset') ? 'src/base/reset.css' : 'src/netbaui.css';
    assert.deepEqual(code, bundle({ filename, minify: file.includes('.min') }).code);
  }
  assert.deepEqual(JSON.parse(readFileSync('package.json')).dependencies ?? {}, {});
});

test('all showcase and example classes exist, resources stay local', () => {
  const core = readFileSync('dist/netbaui.css', 'utf8');
  const classes = new Set(core.match(/\.nb-[\w-]+/g));
  const showcase = readFileSync('examples/showcase/index.html', 'utf8');
  for (const name of classes) assert.ok(showcase.includes(name.slice(1)), name);
  for (const file of readdirSync('examples', { recursive: true })) {
    if (!/\.(html|css)$/.test(file)) continue;
    const content = readFileSync('examples/' + file, 'utf8');
    assert.doesNotMatch(content, /(?:src|href)="(?:https?:)?\/\/|@import|url\(https?:/i);
    if (!/^(showcase|users|farms|settings|data|form-system)\//.test(file)) assert.doesNotMatch(content, /<script/i);
    for (const [, names] of content.matchAll(/class="([^"]+)"/g)) {
      for (const name of names.split(/\s+/)) {
        if (name.startsWith('nb-')) assert.ok(classes.has('.' + name), name);
      }
    }
  }
});

test('distribution has only the expected ESM and CSS files with resolvable imports', async () => {
  const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter(file => file.isFile());
  const paths = files.map(file => file.parentPath + '/' + file.name);
  const source = readdirSync('src', { recursive: true }).filter(name => name.endsWith('.js') && name !== 'auto.js');
  const modules = paths.filter(file => file.endsWith('.js'));
  const standalone = ['netbaui', 'netbaui-data', 'netbaui-pagination', 'netbaui-form', 'netbaui-data-form', 'netbaui-repeat'].flatMap(name =>
    ['.js', '.min.js'].map(suffix => 'dist/' + name + suffix));
  assert.deepEqual(modules.sort(), [...source.map(file => 'dist/' + file), ...standalone].sort());
  assert.equal(paths.length, modules.length + 4);
  for (const file of modules) {
    const js = readFileSync(file, 'utf8');
    assert.doesNotMatch(js, /\beval\(|new Function\(|innerHTML|insertAdjacentHTML|https?:\/\/|\bfetch\(/);
    if (standalone.includes(file)) {
      assert.doesNotMatch(js, /\bimport\b/);
    } else {
      assert.equal(js, readFileSync(file.replace(/^dist/, 'src'), 'utf8'));
      await import('../' + file);
    }
  }
  const core = await import('@netba/ui/core');
  for (const name of Object.keys(core).filter(key => key !== 'init')) {
    assert.equal(core[name], (await import('@netba/ui/components/' + name))[name]);
  }
  assert.equal(Object.keys(core).length, 13);
});

test('data entries share modular identities and stay out of the interaction bundle', async () => {
  for (const name of ['pagination', 'table']) {
    assert.equal(await import('@netba/ui/' + name), await import('@netba/ui/components/' + name));
  }
  assert.deepEqual(Object.keys(await import('../dist/netbaui-pagination.min.js')), ['createPagination']);
  assert.deepEqual(Object.keys(await import('../dist/netbaui-data.min.js')), ['createPagination', 'createTable']);
  assert.doesNotMatch(readFileSync('dist/netbaui.js', 'utf8'), /createTable|createPagination|nb-datatable/);
});
test('form entry points are independent and preserve CSS and interaction contracts', async () => {
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.equal(pkg.exports['.'], './dist/netbaui.css');
  for (const [name, api] of [['form','createForm'], ['data-form','createDataForm'], ['repeat','createRepeat']]) {
    assert.equal(await import('@netba/ui/' + name), await import('@netba/ui/components/' + name));
    for (const suffix of ['.js', '.min.js']) {
      const path = 'dist/netbaui-' + name + suffix;
      assert.deepEqual(Object.keys(await import('../' + path)), [api]);
      assert.doesNotMatch(readFileSync(path, 'utf8'), /createTable|createPagination|nb-datatable/);
    }
  }
  assert.doesNotMatch(readFileSync('dist/netbaui-form.js', 'utf8'), /createDataForm|createRepeat|src\/form\/render/);
  assert.doesNotMatch(readFileSync('dist/netbaui.js', 'utf8'), /createForm|createDataForm|createRepeat/);
});
