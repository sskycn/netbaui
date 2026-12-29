// Package one host toolchain. Browser consumers do not need the executable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { runtimeFiles } from './build.mjs';

const pkg = JSON.parse(readFileSync('package.json'));
const exe = process.platform === 'win32' ? 'netbaui-rs.exe' : 'netbaui-rs';
const target = resolve(process.env.CARGO_TARGET_DIR || 'compiler/rust/target');
const binary = join(target, 'release', exe);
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
  for (const file of runtimeFiles) {
    const dest = join(staged, 'ui', file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
  }
  for (const file of ['Cargo.toml', 'Cargo.lock', 'build.rs', 'netbaui.config.json', 'src', 'web']) {
    cpSync(join(sample, file), join(staged, 'example', file), { recursive: true });
  }
  copyFileSync(join(sample, 'README.md'), join(staged, 'README.md'));
  const tar = (args) => execFileSync('tar', args, { cwd: work, env: { ...process.env, COPYFILE_DISABLE: '1' } });
  tar(['-czf', archive, name]);

  // Exercise the extracted executable with no tools in PATH or checkout-relative assets.
  const unpacked = join(work, 'unpacked');
  mkdirSync(unpacked);
  tar(['-xzf', archive, '-C', unpacked]);
  const install = join(unpacked, name);
  const cwd = join(install, 'example');
  const run = (...args) => execFileSync(join(install, exe), args,
    { cwd, encoding: 'utf8', env: { ...process.env, PATH: '' } });
  assert.equal(run('--version').trim(), version, 'Compiler and UI versions differ');
  run('check');
  run('build', '--manifest', '--max-compress');
  const manifest = JSON.parse(readFileSync(join(cwd, 'dist', 'netbaui-manifest.json')));
  assert.equal(manifest.version, version);
  assert.ok(manifest.pages.some(page => page.html === 'index.html' && !page.scriptFree));
  assert.ok(manifest.brotli.length);
  const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  for (const file of [...manifest.files, ...manifest.brotli]) {
    assert.equal(hash(join(cwd, 'dist', file.path)), file.hash, file.path);
  }
  const digest = hash(join(work, archive));
  writeFileSync(join(work, archive + '.sha256'), digest + '  ' + archive + '\n');
  for (const file of [archive, archive + '.sha256']) renameSync(join(work, file), join(out, file));
  console.log(digest, join('artifacts', archive));
} finally {
  rmSync(work, { recursive: true, force: true });
}
