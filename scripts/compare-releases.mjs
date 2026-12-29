// Compare the two trusted archives produced by each job in this workflow run.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { packNpm, targets } from './pack-npm.mjs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { digest, hashes } from './release-files.mjs';

const { version } = JSON.parse(readFileSync('package.json'));
const args = process.argv.slice(2);
const npm = args[0] === '--npm';
if (npm) args.shift();
const input = resolve(args[0] || 'artifacts/platforms');
const output = resolve(args[1] || 'artifacts/release-manifests');
const commit = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const work = mkdtempSync(join(tmpdir(), 'netbaui-platforms-'));
mkdirSync(output, { recursive: true });

function unpack(dir, name, root) {
  const archive = join(dir, name);
  const sha256 = digest(archive);
  assert.equal(readFileSync(archive + '.sha256', 'utf8').trim(), sha256 + '  ' + name);
  const dest = mkdtempSync(join(work, 'archive-'));
  execFileSync('tar', ['-xzf', archive, '-C', dest]);
  assert.deepEqual(readdirSync(dest), [root]);
  const base = join(dest, root);
  return { base, sha256, files: hashes(base) };
}

try {
  let reference;
  const packages = new Map();
  const prefix = 'native-compiler-';
  const hosts = readdirSync(input).filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length)).sort();
  if (npm) assert.deepEqual(hosts, targets, 'Expected all npm targets');
  else assert.deepEqual(hosts.map(name => name.split('-')[0]), ['darwin', 'linux', 'win32']);
  for (const host of hosts) {
    const dir = join(input, prefix + host);
    const name = 'netbaui-rs-' + version + '-' + host;
    const native = unpack(dir, name + '.tar.gz', name);
    const ui = unpack(dir, 'netba-ui-' + version + '.tgz', 'package');
    for (const path of [join(native.base, 'ui/package.json'), join(ui.base, 'package.json')]) {
      assert.equal(JSON.parse(readFileSync(path)).version, version);
    }
    const exe = host.startsWith('win32-') ? 'netbaui-rs.exe' : 'netbaui-rs';
    const binary = 'compiler/bin/' + host + '/' + exe;
    assert.deepEqual(Object.keys(ui.files).filter(path => path.startsWith('compiler/bin/')), [binary]);
    assert.ok(native.files[exe]);
    assert.equal(ui.files[binary], native.files[exe], host + ' compiler mismatch');
    for (const [path, hash] of Object.entries(ui.files)) {
      assert.doesNotMatch(path, /^(?:examples|compiler\/examples)\/(?:.*\/)?(?:site\/|\.site\.netbaui-state\.json$|cargo\/target\/)/);
      if (/^dist\/.*\.(?:js|css)$/.test(path)) assert.equal(hash, native.files['ui/' + path], path);
    }
    const record = { version, commit, host, native: { sha256: native.sha256, files: native.files },
      ui: { sha256: ui.sha256, files: ui.files } };
    writeFileSync(join(output, host + '.json'), JSON.stringify(record, null, 2) + '\n');
    delete native.files[exe];
    delete ui.files[binary];
    const portable = { native: native.files, ui: ui.files };
    reference ??= portable;
    assert.deepEqual(portable, reference, 'Different portable paths or hashes for ' + host);
    packages.set(host, ui.base);
    console.log(host, Object.keys(native.files).length, 'native support files,', Object.keys(ui.files).length, 'UI files');
  }
  console.log('Identical portable contents for', version, commit);
  if (npm) packNpm(packages, resolve('artifacts/npm'));
} finally {
  rmSync(work, { recursive: true, force: true });
}
