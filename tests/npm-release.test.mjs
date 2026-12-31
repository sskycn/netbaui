import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('npm assembly requires matching archives and produces one portable package without a CLI', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'netbaui npm '));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const manifest = readFileSync('package.json');
  const { version, repository, exports } = JSON.parse(manifest);
  writeFileSync(join(cwd, 'package.json'), manifest);
  const run = () => spawnSync(process.execPath, [resolve('scripts/compare-releases.mjs'), '--npm'],
    { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_SHA: 'fixture' } });
  function hostArchive(host, css = 'body {}') {
    const dir = join(cwd, 'artifacts/platforms/ui-package-' + host);
    const ui = join(dir, 'package');
    mkdirSync(join(ui, 'dist'), { recursive: true });
    writeFileSync(join(ui, 'package.json'), manifest);
    writeFileSync(join(ui, 'dist/main.css'), css);
    const archive = 'netba-ui-' + version + '.tgz';
    execFileSync('tar', ['-czf', archive, 'package'], { cwd: dir });
    const file = join(dir, archive);
    writeFileSync(file + '.sha256', digest(file) + '  ' + archive);
  }
  for (const host of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']) hostArchive(host);
  assert.match(run().stderr, /Expected all npm targets/);
  hostArchive('linux-arm64', 'different');
  assert.match(run().stderr, /Different portable paths/);
  hostArchive('linux-arm64');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  execFileSync('tar', ['-xzf', 'artifacts/npm/netba-ui-' + version + '.tgz'], { cwd });
  const root = join(cwd, 'package');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.scripts, undefined);
  assert.deepEqual(pkg.repository, repository);
  assert.deepEqual(pkg.exports, exports);
  assert.equal(pkg.bin, undefined);
  assert.deepEqual(files(root), ['dist/main.css', 'package.json']);
});
