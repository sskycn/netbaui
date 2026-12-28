import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('shipped files support the CLI outside a checkout with optional build peers', () => {
  const pkg = JSON.parse(readFileSync('package.json'));
  for (const name of ['esbuild','lightningcss','parse5']) {
    assert.equal(pkg.peerDependencies[name], pkg.devDependencies[name]);
    assert.equal(pkg.peerDependenciesMeta[name].optional, true);
  }
  const cwd = mkdtempSync('.consumer-');
  try {
    const root = join(cwd, 'node_modules/@netba/ui');
    mkdirSync(root, { recursive:true });
    for (const file of ['package.json',...pkg.files]) cpSync(file, join(root,file), { recursive:true });
    const run = command => execFileSync(process.execPath, [join('node_modules/@netba/ui',pkg.bin.netbaui),command], { cwd });
    run('init');
    run('build');
    assert.match(readFileSync(join(cwd,'dist/index.html'),'utf8'), /nb-button-primary/);
  } finally {
    rmSync(cwd, { recursive:true, force:true });
  }
});
