import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { files } from './release-files.mjs';

export const targets = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-x64'];

export function checkTag(tag, version) {
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(tag, 'v' + version, 'Release tag must match package.json');
}

// Inputs are disposable extractions with matching file hashes.
export function packNpm(packages, output) {
  assert.deepEqual([...packages.keys()].sort(), targets);
  const root = packages.get('linux-x64');
  const manifest = join(root, 'package.json');
  const pkg = JSON.parse(readFileSync(manifest));
  assert.equal(pkg.name, '@netba/ui');
  assert.equal(pkg.private, true);
  assert.equal(pkg.bin, undefined);
  for (const path of files(root)) assert.doesNotMatch(path, /^compiler\/(?:bin\/|src\/cli\.mjs$)/);
  // Keep the checkout and every single-host archive private.
  for (const key of ['private', 'scripts', 'devDependencies', 'packageManager', 'publishConfig', 'files']) delete pkg[key];
  writeFileSync(manifest, JSON.stringify(pkg, null, 2) + '\n');
  mkdirSync(output, { recursive: true });
  const archive = join(output, 'netba-ui-' + pkg.version + '.tgz');
  const flags = process.platform === 'linux' ? ['--sort=name', '--mtime=@0', '--owner=0', '--group=0'] : [];
  execFileSync('tar', [...flags, '-czf', archive, '-C', dirname(root), 'package'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' }
  });
  console.log(archive, statSync(archive).size, 'bytes');
}
