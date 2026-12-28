import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bundle, transform } from 'lightningcss';

test('release notes, package and API index describe the same version', () => {
  const read = file => readFileSync(file, 'utf8');
  const { version } = JSON.parse(read('package.json'));
  assert.equal(JSON.parse(read('docs/public-api.json')).version, version);
  assert.equal(read('CHANGELOG.md').match(/^## (\d+\.\d+\.\d+)$/m)?.[1], version);
  for (const file of ['README.md', 'README.zh-CN.md', 'docs/public-api.md']) {
    assert.equal(read(file).split(/\s+/)[2], version, file);
    assert.ok(read(file).includes('CHANGELOG.md'), file);
  }
  assert.ok(read('docs/compiler.md').includes('netba-ui-' + version + '.tgz'));
});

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
    if (!/^(showcase|users|farms|settings|data|form-system|advanced|applications)\//.test(file)) assert.doesNotMatch(content, /<script/i);
    for (const [, names] of content.matchAll(/class="([^"]+)"/g)) {
      for (const name of names.split(/\s+/)) {
        if (name.startsWith('nb-')) assert.ok(classes.has('.' + name), name);
      }
    }
  }
});

test('distribution has only the expected ESM, CSS and declaration files with resolvable imports', async () => {
  const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter(file => file.isFile());
  const paths = files.map(file => file.parentPath + '/' + file.name);
  const source = readdirSync('src', { recursive: true }).filter(name => name.endsWith('.js') && name !== 'auto.js');
  const modules = paths.filter(file => file.endsWith('.js'));
  const standalone = ['netbaui', 'netbaui-data', 'netbaui-pagination', 'netbaui-form', 'netbaui-data-form', 'netbaui-repeat',
    'netbaui-selection', 'netbaui-hierarchy', 'netbaui-calendar', 'netbaui-files', 'netbaui-layout', 'netbaui-pages'].flatMap(name =>
    ['.js', '.min.js'].map(suffix => 'dist/' + name + suffix));
  assert.deepEqual(modules.sort(), [...source.map(file => 'dist/' + file), ...standalone].sort());
  const declarations = readdirSync('src', { recursive: true })
    .filter(file => file.endsWith('.d.ts') && file !== 'auto.d.ts').map(file => 'dist/' + file);
  declarations.push(...standalone.map(file => file.replace(/\.js$/, '.d.ts')));
  const styles = paths.filter(file => file.endsWith('.css'));
  declarations.push(...styles.map(file => file.replace(/\.css$/, '.d.css.ts')));
  assert.deepEqual(paths.sort(), [...modules, ...styles, ...declarations].sort());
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
test('advanced entry points keep four independently deployable families', async () => {
  const families = {
    "selection": {
      "select": "createSelect",
      "auto-complete": "createAutoComplete"
    },
    "hierarchy": {
      "tree": "createTree",
      "tree-select": "createTreeSelect",
      "cascader": "createCascader"
    },
    "calendar": {
      "date-picker": "createDatePicker",
      "date-range-picker": "createDateRangePicker",
      "time-picker": "createTimePicker",
      "date-time-picker": "createDateTimePicker"
    },
    "files": {
      "upload": "createUpload",
      "image-upload": "createImageUpload",
      "image-preview": "createImagePreview"
    }
  };
  for (const [name, entries] of Object.entries(families)) {
    for (const [path, fn] of Object.entries(entries)) {
      const entry = await import('@netba/ui/' + path);
      assert.equal(entry[fn], (await import('@netba/ui/components/' + path))[fn]);
      assert.equal(entry[fn], (await import('../dist/netbaui-' + name + '-core.js'))[fn]);
    }
    for (const suffix of ['.js','.min.js']) {
      const module = await import('../dist/netbaui-' + name + suffix);
      assert.deepEqual(Object.keys(module).sort(), Object.values(entries).sort());
    }
  }
  for (const name of ['netbaui', 'netbaui-form', 'netbaui-data']) {
    assert.doesNotMatch(readFileSync('dist/' + name + '.js', 'utf8'), /src\/advanced\/|createSelect\b|createDatePicker|createUpload\b/);
  }
});

test('layout and page entries resolve independently with no unrequested families', async () => {
  const layout = ['app-layout', 'menu', 'breadcrumb', 'master-detail', 'split-pane'];
  const pages = ['list-page', 'detail-page', 'form-page', 'dashboard'];
  const { build } = await import('esbuild');
  for (const name of [...layout, ...pages]) {
    const api = 'create' + name.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join('');
    const entry = await import('@netba/ui/' + name);
    const family = layout.includes(name) ? 'layout' : 'pages';
    assert.equal(typeof entry[api], 'function');
    assert.equal(entry[api], (await import('../dist/netbaui-' + family + '-core.js'))[api]);
    assert.equal(typeof (await import('../dist/netbaui-' + family + '.min.js'))[api], 'function');
    const { metafile } = await build({ entryPoints: ['dist/components/' + name + '.js'], format: 'esm',
      bundle: true, write: false, metafile: true });
    const imports = Object.keys(metafile.inputs).join(' ');
    assert.doesNotMatch(imports, /advanced\/|upload\.js|select\.js/);
    if (name !== 'form-page') assert.doesNotMatch(imports, /form\/|form\.js/);
    if (name !== 'list-page') assert.doesNotMatch(imports, /data\/|table\.js/);
    if (layout.includes(name)) assert.doesNotMatch(imports, /-page\.js|dashboard\.js/);
  }
});

test('native time, file and tree imports do not pull in panel positioning', async () => {
  const { build } = await import('esbuild');
  for (const name of ['tree','cascader','upload','image-upload','image-preview','time-picker','date-time-picker']) {
    const { metafile } = await build({ entryPoints: ['dist/components/' + name + '.js'], format: 'esm',
      bundle: true, write: false, metafile: true });
    assert.doesNotMatch(Object.keys(metafile.inputs).join(' '), /core\/(floating|position)\.js/);
  }
  const { metafile } = await build({ entryPoints: ['dist/components/date-picker.js'], format: 'esm',
    bundle: true, write: false, metafile: true });
  assert.doesNotMatch(Object.keys(metafile.inputs).join(' '), /select-shell/);
  const legacy = await import('../dist/advanced/shared.js');
  const control = await import('../dist/advanced/control.js');
  for (const name of ['button','content','control','notify']) assert.equal(legacy[name], control[name]);
});
