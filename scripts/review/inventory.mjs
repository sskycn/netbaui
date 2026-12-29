import { resolve, posix, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { bundle } from '../compiler.mjs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
import catalog from './catalog.mjs';

const root = resolve(process.argv[2] || '.');
const out = resolve(process.argv[3] || 'test-results/review');
mkdirSync(out, { recursive: true });
const read = path => readFileSync(resolve(root, path), 'utf8');
const pkg = JSON.parse(read('package.json'));
const files = readdirSync(resolve(root, 'src'), { recursive: true }).map(f => f.split(sep).join('/')).sort();
const unique = items => [...new Set(items)].sort();
const matches = (text, re) => unique(Array.from(text.matchAll(re), m => m[1]));
const css = files.filter(f => f.endsWith('.css'));
const js = files.filter(f => f.endsWith('.js'));
const styles = read('dist/netbaui.css');
const classes = matches(styles, /\.(nb-[\w-]+)/g);
const properties = matches(styles, /(--nb-[\w-]+)/g);
const tokens = matches(css.filter(f => /^(themes|tokens)\//.test(f)).map(f => read('src/' + f)).join('\n'), /(--nb-[\w-]+)\s*:/g);
const graph = {}, listeners = {}, exports = {};
const attributes = new Set(matches(styles, /\[(data-[\w-]+)/g));
for (const file of js) {
  const code = read('src/' + file);
  const imports = matches(code, /\bfrom ['"]([^'"]+)['"]/g);
  assert(imports.every(path => path.startsWith('.')), file);
  graph[file] = imports.map(path => posix.join(posix.dirname(file), path));
  listeners[file] = matches(code, /addEventListener\(([^,]+)/g);
  for (const attr of matches(code, /['"\[](data-nb-[\w-]+)/g)) attributes.add(attr);
  for (const key of matches(code, /dataset\.(\w+)/g)) attributes.add('data-' + key.replace(/[A-Z]/g, m => '-' + m.toLowerCase()));
  if (file === 'auto.js') continue;
  const mod = await import(pathToFileURL(resolve(root, 'dist', file)));
  exports[file] = Object.keys(mod);
}
exports['auto.js'] = [...exports['netbaui-core.js'], 'bindings'];
function closure(file, stack = []) {
  if (stack.includes(file)) throw Error('Cyclic dependency ' + [...stack,file].join(' -> '));
  return unique([file, ...graph[file].flatMap(dep => closure(dep, [...stack, file]))]);
}
for (const file of js) closure(file);
const packageExports = pkg.exports;
const components = [];
// Include optional work (form reset timers, observers, lazy data and child pages).
const synchronous = new Set(['tabs','accordion','collapse','pagination','repeat','menu','breadcrumb',
  'master-detail','detail-page','dashboard']);
const noBindings = new Set(['collapse','repeat','breadcrumb']);
for (const item of catalog) {
  const file = 'components/' + item.name + '.js';
  const controller = js.includes(file);
  const hooks = classes.filter(name => item.styles.some(key => name === 'nb-' + key || name.startsWith('nb-' + key + '-')));
  const stylesheets = css.filter(path => hooks.some(name => read('src/' + path).includes('.' + name)));
  const paths = controller ? closure(file) : [];
  const { styles: prefixes, ...record } = item;
  record.classes = hooks;
  record.apiCount = item.methods.length;
  record.dom = controller;
  record.eventsBound = controller && !noBindings.has(item.name);
  record.async = controller && !synchronous.has(item.name);
  if (['container','grid','flex','stack'].includes(item.name)) record.doc = 'docs/layout.md';
  if (item.name === 'form-layout') {
    record.doc = 'docs/forms.md';
    record.example = 'examples/form-system/basic';
    record.test = 'tests/forms.spec.mjs';
  }
  if (item.name === 'table') record.columnOptions = ['field','title','value','format','render','searchable','sortable',
    'align','width','minWidth','visible','compare','filter'];
  if (item.name === 'table') record.filterTypes = ['text','boolean','number','date','select'];
  record.lifecycle = controller ? ['toast','notification'].includes(item.name) ? 'dismiss or clear' :
    item.name === 'confirm' ? 'settles on close, destroyAll cancels' : item.name === 'loading' ? 'hide or clear' :
      'destroy once per owned instance, repeated destroy is safe' : 'Native HTML';
  record.optional = ['dataSource','resolveValues','loadChildren','upload','resolvePath','onSubmit',
    'controls','formInstance','tableInstance'].filter(key => item.options.includes(key));
  record.stylesheets = stylesheets;
  record.entry = '.';
  record.ownership ??= controller ? 'Own generated UI and listeners, restore host on destroy' : 'Author markup';
  if (controller) {
    const mod = await import(pathToFileURL(resolve(root, 'dist', file)));
    const [name] = exports[file];
    const value = mod[name];
    const {min} = bundle({entry:'dist/'+file,cwd:root});
    record.entry = packageExports['./' + item.name] ? './' + item.name : './components/' + item.name;
    record.export = name;
    record.kind = typeof value;
    record.staticMethods = Object.keys(value);
    record.source = file;
    record.dependencies = paths.filter(f => f !== file);
    record.apiCount += record.staticMethods.length;
    record.destroy = item.methods.includes('destroy');
    record.init = record.staticMethods.includes('init') ? name + '.init' :
      ({ toast:'toast.info', notification:'notification.show', loading:'loading.show' }[item.name] ?? name);
    record.transitiveBytes = paths.reduce((sum, path) => sum + Buffer.byteLength(read('dist/' + path)), 0);
    record.minBundle = min.length;
    record.brotliBundle = brotliCompressSync(min).length;
    record.directBytes = Buffer.byteLength(read('dist/' + file));
    record.gzipBundle = gzipSync(min).length;
    record.errors = item.name === 'pagination' ? 'Invalid numbers or options throw. No-op updates return false.' :
      item.name === 'confirm' ? 'Cancellation resolves false. Invalid options reject.' :
      item.group === 'data' ? 'Invalid data or options throw. Query and column rendering errors use the error row and optional retry.' :
      item.name === 'repeat' ? 'Duplicate fields throw. Removing an unknown group returns false.' :
      item.group === 'form' ? 'Invalid configuration throws. Validation and submission resolve boolean.' :
        'Invalid hosts or configuration may throw. See linked guide for method failures.';
  } else record.stylesheetBytes = Buffer.byteLength(read('dist/netbaui.min.css'));
  assert(existsSync(resolve(root, record.test)), record.test);
  assert(existsSync(resolve(root, record.example)), record.example);
  components.push(record);
}
assert.equal(components.filter(c => c.export).length, js.filter(f => f.startsWith('components/')).length);
const methods = components.reduce((n,c) => n + c.methods.length, 0);
const staticMethods = components.reduce((n,c) => n + (c.staticMethods?.length ?? 0), 0);
const exportsCount = unique(js.filter(f => f.startsWith('components/') || f === 'auto.js').flatMap(file => exports[file])).length;
const adapterHooks = components.reduce((n,c) => n + c.methods.filter(key => ['own','sync'].includes(key)).length, 0);
const metrics = { components: components.length, controllers: components.filter(c => c.export).length,
  entries: Object.keys(packageExports).length, exportsCount, methods, adapterHooks, staticMethods, classes: classes.length, properties: properties.length,
  tokens: tokens.length, modules: js.length, edges: Object.values(graph).flat().length };
const utilities = js.filter(f => !f.startsWith('components/') && !f.startsWith('netbaui-'));
const development = readdirSync(resolve(root, 'scripts'), { recursive: true }).filter(f => f.endsWith('.mjs')).map(f => f.split(sep).join('/')).sort();
const initialization = {
  core: { entry: './core', export: 'init', arguments: ['root = document'], returns: ['scan','destroy'],
    errors: 'Invalid roots throw. Invalid declarative bindings warn and skip.' },
  auto: { entry: './auto', export: 'bindings', effects: 'init(document)' }
};
// Read the actual compiler definitions in the inspected checkout, never in the runtime.
const { definitions } = await import(pathToFileURL(resolve(root, 'compiler/src/components.mjs')));
const compiler = {
  definitions, examples: 'compiler/tests/mappings.json',
  commands: ['init','compile','build','check','test','analyze','watch','dev','serve','preview','release','dist','embed','openapi','studio','deploy','rollback','upgrade'],
  options: matches(read('compiler/rust/src/main.rs') + '\n' + read('compiler/rust/src/dev/studio/openapi.rs'), /--([a-z][a-z-]*)/g)
};
const data = { compiler, version: pkg.version, metrics, initialization, packageExports, components, classes, properties, tokens,
  attributes: [...attributes].sort(), exports, graph, listeners, utilities, development };
const compact = JSON.stringify(data, (k,v) => v, 2).replace(/\[\n(\s+"[^"\n]*",?\n)+\s*\]/g, list => JSON.stringify(JSON.parse(list)));
writeFileSync(out + '/public-api.json', compact + '\n');

// Keep the human-readable size column on exactly the same entry projections.
const sizes = new Map(components.filter(c => c.export).map(c => [c.export, c.gzipBundle]));
const cssGzip = gzipSync(read('dist/netbaui.min.css')).length.toLocaleString('en-US');
const markdown = read('docs/public-api.md')
  .replace(/[\d,]+-byte gzip core stylesheet/, cssGzip + '-byte gzip core stylesheet')
  .replace(/^(\| \[\x60(\w+)\x60\].+\| )\d+ \|$/gm, (_, row, name) => {
    const bytes = sizes.get(name);
    assert(sizes.delete(name), 'Unknown or duplicate API size row ' + name);
    return row + bytes + ' |';
  });
assert.equal(sizes.size, 0, 'Missing API size rows for ' + [...sizes.keys()]);
writeFileSync(out + '/public-api.md', markdown);
console.log(metrics);
