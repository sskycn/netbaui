import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { checkTag } from '../scripts/pack-npm.mjs';
import { digest, files } from '../scripts/release-files.mjs';

test('latest accepts only a matching stable release', () => {
  checkTag('v1.2.3', '1.2.3');
  for (const [tag, version] of [['v1.2.4', '1.2.3'], ['v1.2.3-rc.1', '1.2.3-rc.1'], ['1.2.3', '1.2.3']]) {
    assert.throws(() => checkTag(tag, version));
  }
});

test('npm assembly requires matching archives and preserves all five executables', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'netbaui npm '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const manifest = readFileSync('package.json');
  const { version, bin, repository, exports } = JSON.parse(manifest);
  writeFileSync(join(cwd, 'package.json'), manifest);
  const run = () => spawnSync(process.execPath, [resolve('scripts/compare-releases.mjs'), '--npm'],
    { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_SHA: 'fixture' } });
  const paths = [];
  function hostArchive(host, css = 'body {}') {
    const dir = join(cwd, 'artifacts/platforms/native-compiler-' + host);
    const name = 'netbaui-rs-' + version + '-' + host;
    const exe = host === 'win32-x64' ? 'netbaui-rs.exe' : 'netbaui-rs';
    const path = host + '/' + exe;
    const native = join(dir, name);
    const ui = join(dir, 'package');
    for (const root of [join(native, 'ui'), ui]) {
      mkdirSync(join(root, 'dist'), { recursive: true });
      writeFileSync(join(root, 'package.json'), manifest);
      writeFileSync(join(root, 'dist/main.css'), css);
    }
    mkdirSync(join(ui, 'compiler/bin', host), { recursive: true });
    mkdirSync(join(ui, 'compiler/src'), { recursive: true });
    writeFileSync(join(ui, bin.netbaui), '#!/usr/bin/env node\n');
    writeFileSync(join(ui, 'compiler/bin', path), host);
    writeFileSync(join(native, exe), host);
    for (const [root, archive] of [[name, name + '.tar.gz'], ['package', 'netba-ui-' + version + '.tgz']]) {
      execFileSync('tar', ['-czf', archive, root], { cwd: dir });
      const file = join(dir, archive);
      writeFileSync(file + '.sha256', digest(file) + '  ' + archive);
    }
    return path;
  }
  for (const host of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']) paths.push(hostArchive(host));
  assert.match(run().stderr, /Expected all npm targets/);
  hostArchive('linux-arm64', 'different');
  assert.match(run().stderr, /Different portable paths/);
  paths.push(hostArchive('linux-arm64'));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  execFileSync('tar', ['-xzf', 'artifacts/npm/netba-ui-' + version + '.tgz'], { cwd });
  const root = join(cwd, 'package');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.scripts, undefined);
  assert.deepEqual(pkg.repository, repository);
  assert.deepEqual(pkg.exports, exports);
  assert.deepEqual(files(join(root, 'compiler/bin')), paths.sort());
  for (const path of paths) {
    const file = join(root, 'compiler/bin', path);
    assert.equal(readFileSync(file, 'utf8'), path.split('/')[0]);
    if (process.platform !== 'win32') assert.ok(statSync(file).mode & 0o111);
  }
});
