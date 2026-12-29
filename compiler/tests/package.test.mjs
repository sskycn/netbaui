import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('shipped files support the CLI outside a checkout without build peers', () => {
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.deepEqual(pkg.peerDependencies ?? {},{});
  const cwd = mkdtempSync(join(tmpdir(), 'netbaui-consumer-'));
  try {
    const root = join(cwd, 'node_modules/@netba/ui');
    mkdirSync(root, { recursive:true });
    for (const file of ['package.json',...pkg.files]) cpSync(file, join(root,file), { recursive:true });
    const run = (...args) => execFileSync(process.execPath, [join('node_modules/@netba/ui',pkg.bin.netbaui),...args], {
      cwd, env: { ...process.env, NETBAUI_RS: '', PATH: '' }
    });
    run('init');
    run('build');
    assert.match(readFileSync(join(cwd,'dist/index.html'),'utf8'), /nb-button-primary/);
    run('init', 'my shell', '--template', 'shell');
    run('build', '--config', 'my shell/netbaui.config.json', '--base', '/portal/');
    const workbench = readFileSync(join(cwd, 'my shell/dist/index.html'), 'utf8');
    assert.match(workbench, /\/portal\/scripts\/shell\.js/);
    assert.match(workbench, /\/portal\/index\.html/);
    assert.match(workbench, /工作台/);
    run('init', 'my admin', '--template', 'admin');
    const admin = join(cwd, 'my admin');
    run('check', '--config', 'my admin/netbaui.config.json');
    run('build', '--config', 'my admin/netbaui.config.json', '--base', '/console/');
    const devices = readFileSync(join(admin, 'dist/devices.html'), 'utf8');
    assert.match(devices, /\/console\/scripts\/app\.js/);
    assert.match(devices, /设备列表/);
    assert.doesNotMatch(devices, /<nb-|\{\{nb:|examples\/applications/);
  } finally {
    rmSync(cwd, { recursive:true, force:true });
  }
});
