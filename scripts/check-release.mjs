// Run after building the host tool and native archive in a fresh checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './release-files.mjs';

const { version } = JSON.parse(readFileSync('package.json'));
const file = 'netba-ui-' + version + '.tgz';
function pack(folder) {
  mkdirSync(folder, { recursive: true });
  const args = ['pack', '--pack-destination', folder];
  if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', 'pnpm', ...args]);
  else execFileSync('pnpm', args);
  return digest(join(folder, file));
}

const clean = pack('artifacts');
for (const dir of ['compiler/examples', 'examples/applications/shell', 'examples/applications/console']) {
  execFileSync(process.execPath, ['compiler/src/cli.mjs', 'build', '--config', dir + '/netbaui.config.json']);
  assert.ok(existsSync(dir + '/site/index.html'));
  assert.ok(existsSync(dir + '/.site.netbaui-state.json'));
}
assert.equal(pack('test-results/repack'), clean, 'Building examples changed the private package');
writeFileSync('artifacts/' + file + '.sha256', clean + '  ' + file + '\n');
console.log('Private archive before and after building all three examples:', clean);
