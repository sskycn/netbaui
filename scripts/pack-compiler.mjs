// Package one host toolchain. Browser consumers do not need the executable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { checkCompiler } from '../compiler/src/native.mjs';

const pkg = JSON.parse(readFileSync('package.json'));
const exe = process.platform === 'win32' ? 'netbaui-rs.exe' : 'netbaui-rs';
const target = resolve(process.env.CARGO_TARGET_DIR || 'compiler/rust/target');
const binary = join(target, 'release', exe);
checkCompiler(binary);
// Only stage files published by this build. dist/ can contain unrelated files.
const runtime = JSON.parse(execFileSync(binary, ['dist', '--manifest'],
  { encoding: 'utf8', env: { ...process.env, PATH: '' } }));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const name = `netbaui-rs-${pkg.version}-${process.platform}-${process.arch}`;
const out = resolve('artifacts');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(out, '.pack-'));
const archive = name + '.tar.gz';
const staged = join(work, name);
const sample = 'compiler/examples/cargo';

try {
  mkdirSync(join(staged, 'ui', 'dist'), { recursive: true });
  copyFileSync(binary, join(staged, exe));
  const { version, exports } = pkg;
  writeFileSync(join(staged, 'ui', 'package.json'), JSON.stringify({ version, exports }) + '\n');
  for (const file of Object.keys(runtime)) {
    assert.match(file, /\.(css|js)$/);
    const dest = join(staged, 'ui', 'dist', file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join('dist', file), dest);
  }
  for (const file of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'netbaserver.rs', 'netbaui.config.json', 'src', 'web']) {
    cpSync(join(sample, file), join(staged, 'example', file), { recursive: true });
  }
  for (const guide of ['README.md', 'README.zh-CN.md']) copyFileSync(join(sample, guide), join(staged, guide));
  // The audited example includes generated sources. Never copy local drafts or build outputs.
  const fleet = join(staged,'fleetdesk');
  for (const file of [
    'README.md','README.zh-CN.md','.gitignore','operations.yaml',
    'netbaui.config.json','netbaui.openapi.json','netbaui.ssr.json',
    'src/assets/shell.css','src/components/metric.html','src/data/handbook.json',
    'src/layouts/menu.html','src/layouts/sheet.nbhtml','src/layouts/shell.html',
    'src/pages/brief.nbhtml','src/pages/errors/404.html','src/pages/guide.nbhtml','src/pages/index.html',
    'src/scripts/api.js','src/scripts/http.js','src/scripts/overview.ts','src/scripts/sample.js','src/scripts/shell.js',
    '.netbaui/studio.json',
    'src/layouts/generated/devices.html',
    'src/layouts/generated/orders.html',
    'src/pages/devices/index.html',
    'src/pages/orders/index.html',
    'src/scripts/devices.js',
    'src/scripts/generated/devices.js',
    'src/scripts/generated/devices.requests.d.ts',
    'src/scripts/generated/devices.requests.js',
    'src/scripts/generated/devices.types.d.ts',
    'src/scripts/generated/orders.js',
    'src/scripts/generated/orders.requests.d.ts',
    'src/scripts/generated/orders.requests.js',
    'src/scripts/generated/orders.types.d.ts',
    'src/scripts/generated/resource.js',
    'src/scripts/orders.js',
  ]) {
    const dest = join(fleet,file);
    mkdirSync(dirname(dest), { recursive:true });
    copyFileSync(join('examples/applications/fleetdesk',file),dest);
  }
  const tar = (args) => execFileSync('tar', args, { cwd: work, env: { ...process.env, COPYFILE_DISABLE: '1' } });
  tar(['-czf', archive, name]);

  // Exercise the extracted executable with no tools in PATH or checkout-relative assets.
  const unpacked = join(work, 'unpacked');
  mkdirSync(unpacked);
  tar(['-xzf', archive, '-C', unpacked]);
  const install = join(unpacked, name);
  for (const [file, digest] of Object.entries(runtime)) {
    assert.equal(hash(join(install, 'ui', 'dist', file)), digest, file);
  }
  const fleetCLI = (...args)=>execFileSync(join(install,exe),args,{
    cwd:join(install,'fleetdesk'),encoding:'utf8',env:{...process.env,PATH:'',FLEETDESK_ORIGIN:'http://127.0.0.1:9090'}
  });
  const fleetReport = JSON.parse(fleetCLI('test','--json'));
  assert.equal(fleetReport.manifest.pages.length,6);
  assert.equal(fleetReport.manifest.pages.filter(page=>page.scriptFree).length,3);
  const published = JSON.parse(fleetCLI('release','verified','--ssr','netbaui.ssr.json','--json'));
  assert.deepEqual(published.manifest,fleetReport.manifest);
  const verified = JSON.parse(fleetCLI('preview','--out-dir','verified','--ssr','netbaui.ssr.json','--check','--json'));
  assert.equal(verified.verified,true);
  assert.equal(verified.base,'/ops/');
  // Restart twice with a managed destination and compare every output hash
  // with the clean release, including the compressed representations.
  for (let attempt=0; attempt<2; attempt++) {
    const report=JSON.parse(fleetCLI('build','--manifest','--json'));
    assert.deepEqual(report.manifest,published.manifest);
    if (attempt) assert.deepEqual(report.rebuilt,[]);
  }
  const cwd = join(install, 'example');
  const run = (...args) => execFileSync(join(install, exe), args,
    { cwd, encoding: 'utf8', env: { ...process.env, PATH: '' } });
  assert.equal(run('--version').trim(), version, 'Compiler and UI versions differ');
  for (const [template, count, entry] of [['shell', 1, 'index.html'], ['admin', 9, 'devices.html'], ['workshop', 3, 'counter.html']]) {
    run('init', '../' + template, '--template', template);
    const config = '../' + template + '/netbaui.config.json';
    run('check', '--config', config);
    const plan = JSON.parse(run('test', '--config', config, '--json'));
    assert.deepEqual(plan.warnings, []);
    run('build', '--config', config, '--manifest');
    if (template === 'workshop') {
      run('release', 'v1', '--config', config);
      run('preview', '--config', config, '--out-dir', 'v1', '--check');
      const release = JSON.parse(readFileSync(join(install, template, 'v1/netbaui-manifest.json')));
      assert.deepEqual(release, plan.manifest);
      assert.equal(release.pages.filter(page => page.scriptFree).length, 2);
    }
    const { pages } = JSON.parse(readFileSync(join(install, template, 'dist/netbaui-manifest.json')));
    assert.equal(pages.length, count);
    assert.ok(pages.some(page => page.html === entry && !page.scriptFree));
  }
  run('check');
  run('build', '--manifest', '--max-compress');
  const manifest = JSON.parse(readFileSync(join(cwd, 'dist', 'netbaui-manifest.json')));
  assert.equal(manifest.version, version);
  assert.ok(manifest.pages.some(page => page.html === 'index.html' && !page.scriptFree));
  for (const file of manifest.files) {
    assert.equal(hash(join(cwd, 'dist', file.path)), file.hash, file.path);
  }
  for (const [files, decode] of [[manifest.brotli, brotliDecompressSync], [manifest.gzip, gunzipSync]]) {
    assert.ok(files.length);
    for (const file of files) {
      const path = join(cwd, 'dist', file.path);
      assert.equal(hash(path), file.hash, file.path);
      assert.deepEqual(decode(readFileSync(path)), readFileSync(path.slice(0, -3)), file.path);
    }
  }
  const digest = hash(join(work, archive));
  writeFileSync(join(work, archive + '.sha256'), digest + '  ' + archive + '\n');
  for (const file of [archive, archive + '.sha256']) renameSync(join(work, file), join(out, file));
  console.log(digest, join('artifacts', archive));
} finally {
  rmSync(work, { recursive: true, force: true });
}
