// Verify trusted archives from the same checkout outside the workspace.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const [native, local, foreign] = process.argv.slice(2);
assert.ok(native && local, 'Expected a native archive, a local UI package and optionally a foreign UI package');
const root = mkdtempSync(join(tmpdir(), 'NetbaUI package test '));
const executable = join(root, process.platform === 'win32' ? 'netbaui-rs.exe' : 'netbaui-rs');
const clean = { ...process.env, NETBAUI_RS: '' };
for (const key of Object.keys(clean)) if (key.toUpperCase() === 'PATH') delete clean[key];
clean.PATH = '';
const run = (bin, args, cwd, env = clean) => execFileSync(bin, args, { cwd, env, encoding: 'utf8' });
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const files = path => readdirSync(path, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(path.length + 1)).sort();

function fixture(name) {
  const cwd = join(root, name);
  mkdirSync(join(cwd, 'src/pages'), { recursive: true });
  writeFileSync(join(cwd, 'src/pages/index.html'), '<nb-button open="box">Open</nb-button>' +
    '<nb-dialog id="box" title="Details">Ready</nb-dialog><script type="module" src="../app.ts"></script>');
  writeFileSync(join(cwd, 'src/app.ts'), 'export const label: string = "Ready";');
  return cwd;
}

function verify(cwd) {
  const read = file => readFileSync(join(cwd, 'dist', file));
  const manifest = JSON.parse(read('netbaui-manifest.json'));
  assert.match(read('index.html').toString(), /nb-dialog/);
  assert.match(read('app.js').toString(), /Ready/);
  assert.ok(!manifest.files.some(f => f.path.endsWith('.ts')));
  for (const item of manifest.files) {
    assert.equal(createHash('sha256').update(read(item.path)).digest('hex'), item.hash, item.path);
  }
  for (const [variants, decode] of [[manifest.brotli, brotliDecompressSync], [manifest.gzip, gunzipSync]]) {
    assert.ok(variants.length);
    for (const item of variants) assert.deepEqual(decode(read(item.path)), read(item.path.slice(0, -3)));
  }
  return manifest;
}

try {
  run('tar', ['-xzf', resolve(native), '--strip-components=1'], root, process.env);
  const sample = fixture('standalone');
  const build = ['build', '--manifest'];
  run(executable, build, sample);
  const reference = verify(sample);
  let distribution;
  for (const [label, archive] of [['local', local], ['foreign', foreign]]) {
    if (!archive) continue;
    const cwd = fixture(label);
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({
      private: true, devDependencies: { '@netba/ui': 'file:' + resolve(archive).replaceAll('\\','/') }
    }));
    const install = ['install', '--offline', '--ignore-scripts', '--no-frozen-lockfile'];
    // npm installs pnpm.cmd on Windows. Only fixed arguments go to cmd.exe.
    if (process.platform === 'win32') run('cmd.exe', ['/d','/c','pnpm',...install], cwd, process.env);
    else run('pnpm', install, cwd, process.env);
    const pkg = join(cwd, 'node_modules/@netba/ui');
    const metadata = json(join(pkg, 'package.json'));
    assert.equal(metadata.version, reference.version);
    const current = files(join(pkg, 'dist')).map(file => [file,
      createHash('sha256').update(readFileSync(join(pkg, 'dist', file))).digest('hex')]);
    if (distribution) assert.deepEqual(current, distribution);
    distribution = current;
    const cli = join(pkg, metadata.bin.netbaui);
    let env = clean;
    if (label === 'foreign') {
      const bare = spawnSync(process.execPath, [cli, '--version'], { cwd, env, encoding: 'utf8' });
      assert.equal(bare.status, 1);
      assert.match(bare.stderr, /NETBAUI_RS/);
      env = { ...clean, NETBAUI_RS: executable };
    }
    assert.equal(run(process.execPath, [cli, '--version'], cwd, env).trim(), reference.version);
    const html = run(process.execPath, ['--input-type=module', '-e', `
      import { compileHTML } from './node_modules/@netba/ui/compiler/src/index.mjs';
      console.log(compileHTML('<nb-button>Ready</nb-button>').html);
    `], cwd, env);
    assert.match(html, /<button[^>]+>Ready<\/button>/);
    run(process.execPath, [cli, ...build], cwd, env);
    assert.deepEqual(verify(cwd), reference, label);
    console.log(label, files(join(pkg, 'compiler/bin')), current.length, 'distribution files, matching build');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
