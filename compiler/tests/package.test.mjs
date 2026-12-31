import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { binary, version } from '../src/native.mjs';

test('the SDK and npm package leave executable targets to Netba CLI', () => {
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.equal(pkg.bin, undefined);
  assert.ok(!pkg.files.includes('compiler/bin'));
  assert.doesNotMatch(readFileSync('compiler/rust/Cargo.toml','utf8'), /\[\[bin\]\]/);
  for (const file of ['compiler/rust/src/main.rs','compiler/src/cli.mjs','scripts/pack-compiler.mjs']) {
    assert.equal(existsSync(file),false,file);
  }
});

test('native bridge rejects missing, incompatible and stale clients before reading requests', () => {
  const api = execFileSync(binary, ['__node_api'], {encoding:'utf8'}).trim();
  assert.equal(api, '1@'+version);
  for (const args of [[], ['0@'+version], ['1@0.10.0']]) {
    const result = spawnSync(binary, ['__bridge',...args], {input:'{}\n',encoding:'utf8'});
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/NB5003/);
  }
});

test('a mismatched Node package cannot compile, or start a builder', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'netbaui version '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  cpSync('compiler/src',join(cwd,'compiler/src'),{recursive:true});
  writeFileSync(join(cwd,'package.json'),JSON.stringify({version:'0.10.0'}));
  const run = args => spawnSync(process.execPath,args,{
    cwd,encoding:'utf8',env:{...process.env, NETBA_BIN:binary}
  });
  const api = run(['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {compileHTML,project} from './compiler/src/index.mjs';
    import {request} from './compiler/src/native.mjs';
    assert.throws(()=>compileHTML('test'),{code:'NB5003'});
    assert.throws(()=>project(),{code:'NB5003'});
    await assert.rejects(async()=>request({op:'build'}),{code:'NB5003'});
  `]);
  assert.equal(api.status,0,api.stderr);
});

test('a consumer uses the external Netba CLI without a package executable', () => {
  const pkg = JSON.parse(readFileSync('package.json'));
  assert.deepEqual(pkg.peerDependencies ?? {},{});
  const cwd = mkdtempSync(join(tmpdir(), 'netbaui-consumer-'));
  try {
    const root = join(cwd, 'node_modules/@netba/ui');
    mkdirSync(root, { recursive:true });
    for (const file of ['package.json', 'dist', 'compiler/src']) {
      cpSync(file, join(root,file), { recursive:true });
    }
    assert.equal(pkg.bin, undefined);
    assert.equal(existsSync(join(root, 'compiler/src/cli.mjs')), false);
    const run = (...args) => execFileSync(binary, ['ui',...args], {
      cwd, env: { ...process.env, NETBA_BIN: '', PATH: '' }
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
