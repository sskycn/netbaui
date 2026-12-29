import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import assert from 'node:assert/strict';

const pkg = JSON.parse(readFileSync('package.json'));
const api = JSON.parse(readFileSync('docs/public-api.json'));
assert.equal(api.version, pkg.version);
const controllers = api.components.filter(item => item.export);

// Compare runtime value exports, factory helpers and controller methods with the public inventory.
const checks = [
  'type Equal<A, B> = [A, B] extends [B, A] ? true : false;',
  'type Check<T extends true> = T;',
  'type Keys<T> = T extends unknown ? keyof T : never;',
  'type Methods<T> = { [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never }[keyof T];'
];
const union = names => names.map(name => JSON.stringify(name)).join(' | ') || 'never';
function check(actual, names) {
  checks.push(`type Test${checks.length} = Check<Equal<${actual}, ${union(names)}>>;`);
}
function entry(path, names) {
  check(`keyof typeof import('@netba/ui/${path}')`, names);
}
for (const { name, entry: path, export: symbol, source, methods, staticMethods, options } of controllers) {
  for (const specifier of new Set([path.slice(2), 'components/' + name, 'src/' + source, 'dist/' + source])) {
    entry(specifier, [symbol]);
  }
  const factory = `typeof import('@netba/ui/components/${name}').${symbol}`;
  check(`Methods<${factory}>`, staticMethods);
  const helper = name === 'toast' ? 'success' : staticMethods[0];
  const call = helper && name !== 'confirm' ? factory + '.' + helper : factory;
  if (methods.length) check(`Methods<ReturnType<${call}>>`, methods);
  if (options.length) {
    const type = name.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join('') + 'Options';
    const module = `import('@netba/ui/components/${name}')`;
    const keys = [`Keys<${module}.${type}>`];
    if (name === 'pagination') keys.push(`keyof ${module}.CursorPaginationOptions`);
    // Toast helpers supply the status and take the description as their first argument.
    check(keys.join(' | '), options.filter(key => name !== 'toast' || !['status', 'description'].includes(key)));
  }
}
entry('core', api.exports['netbaui-core.js']);
entry('auto', api.exports['auto.js']);
for (const [file, names] of Object.entries(api.exports)) {
  if (file.includes('/')) continue;
  entry('src/' + file, names);
  if (file !== 'auto.js') entry('dist/' + file, names);
}
const bundles = {
  netbaui: api.exports['auto.js'],
  'netbaui-data': ['createTable', 'createPagination']
};
for (const name of ['form', 'data-form', 'repeat', 'pagination']) {
  bundles['netbaui-' + name] = api.exports['components/' + name + '.js'];
}
for (const name of ['selection', 'hierarchy', 'calendar', 'files', 'layout', 'pages']) {
  bundles['netbaui-' + name] = api.exports['netbaui-' + name + '-core.js'];
}
for (const [name, symbols] of Object.entries(bundles)) {
  for (const suffix of ['.js', '.min.js']) entry('dist/' + name + suffix, symbols);
}

// Resolve only the packed files, outside the workspace and its node_modules.
const root = mkdtempSync(join(tmpdir(), 'netbaui-types-'));
try {
  const installed = join(root, 'node_modules', pkg.name);
  mkdirSync(installed, { recursive: true });
  execFileSync('pnpm', ['pack', '--pack-destination', root], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('tar', ['-xzf', join(root, 'netba-ui-' + pkg.version + '.tgz'), '-C', installed, '--strip-components=1']);
  // A copied executable may lose its execute bit in the package archive.
  // Require the extracted CLI to launch its packaged binary independently.
  const version = execFileSync(process.execPath, [resolve(installed, pkg.bin.netbaui), '--version'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PATH: '', NETBAUI_RS: '' }
  });
  assert.equal(version.trim(), pkg.version);
  const documents = readdirSync(installed, { recursive: true }).filter(file => file.endsWith('.md'));
  for (const file of ['README.md', 'README.zh-CN.md', 'CHANGELOG.md',
    ...readdirSync('docs').filter(file => file.endsWith('.md')).map(file => join('docs', file))]) {
    assert.ok(documents.includes(file), 'Missing document ' + file);
  }
  for (const file of documents) {
    const packed = join(installed, file);
    const markdown = readFileSync(packed, 'utf8');
    assert.equal(markdown, readFileSync(file, 'utf8'), file);
    for (const [, href] of markdown.replace(/^```[^]*?^```/gm, '').matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:[a-z]+:|#)/i.test(href)) continue;
      const path = resolve(dirname(packed), decodeURIComponent(href.split(/[?#]/)[0]));
      assert.ok(path.startsWith(installed + sep) && existsSync(path), file + ' links to missing package file ' + href);
    }
  }
  console.log('Checked relative links in', documents.length, 'packaged documents.');
  copyFileSync('tests/types/consumer.mts', join(root, 'consumer.mts'));
  writeFileSync(join(root, 'inventory.mts'), checks.join('\n'));
  for (const [module, resolution] of [['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]) {
    execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--strict', '--noEmit',
      '--target', 'ES2022', '--module', module, '--moduleResolution', resolution, '--noUncheckedSideEffectImports',
      '--allowArbitraryExtensions', '--verbatimModuleSyntax', 'consumer.mts', 'inventory.mts'], { cwd: root, stdio: 'inherit' });
    console.log(`${resolution}: ${controllers.length} controllers and ${Object.keys(bundles).length} standalone pairs passed.`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
