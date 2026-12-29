// Exercise archived native kits on disposable copies. Never upgrade a working tree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const [previous, candidate, fixture, legacy] = process.argv.slice(2);
assert.ok(previous && candidate && fixture,
  'Usage: node scripts/review/upgrade.mjs KIT_012 NEW_KIT FLEETDESK_012 [KIT_0111]');
const work = mkdtempSync(join(tmpdir(),'netbaui-upgrade-'));
const env = {...process.env, PATH:'', FLEETDESK_ORIGIN:'http://127.0.0.1:9090'};
const exe = process.platform==='win32' ? 'netbaui-rs.exe' : 'netbaui-rs';
function run(kit,cwd,...args) {
  return execFileSync(resolve(kit,exe),args,{cwd,env,encoding:'utf8',timeout:60000}).trim();
}
function snapshot(root) {
  const files = {};
  for (const name of readdirSync(root,{recursive:true}).sort()) {
    const file=join(root,name);
    const stat=lstatSync(file);
    assert.ok(stat.isDirectory() || stat.isFile(),'Unexpected link or special file '+name);
    if (stat.isFile()) files[name.replaceAll('\\','/')]=createHash('sha256').update(readFileSync(file)).digest('hex');
  }
  return files;
}
function verify(kit,cwd,out,flags=[]) {
  run(kit,cwd,'serve','--check','--out-dir',out,...flags);
  return snapshot(join(cwd,out));
}

try {
  const start=performance.now();
  const version=run(candidate,work,'--version');
  assert.equal(run(previous,work,'--version'),'0.12.0');
  if (legacy) {
    assert.equal(run(legacy,work,'--version'),'0.11.1');
    run(legacy,work,'init','shell','--template','shell');
    const dir=join(work,'shell');
    run(legacy,dir,'build','--manifest');
    const first=verify(legacy,dir,'dist');
    const source=snapshot(join(dir,'src'));
    assert.equal(JSON.parse(run(candidate,dir,'upgrade','--check','--json')).status,'clean');
    run(candidate,dir,'test');
    run(candidate,dir,'release','next');
    verify(candidate,dir,'next');
    assert.deepEqual(snapshot(join(dir,'src')),source);
    assert.deepEqual(verify(legacy,dir,'dist'),first);
    console.log('0.11.1 shell →',version,'→ 0.11.1',Object.keys(first).length,'unchanged release files');
  }

  const before=snapshot(fixture);
  const manifest=JSON.parse(readFileSync(join(fixture,'netbaui.openapi.json'),'utf8'));
  assert.ok(manifest.sources.every(source=>source.input==='operations.yaml'),'Expected the local Fleetdesk contract');
  const old=join(work,'prior');
  const copy=join(work,'candidate');
  cpSync(fixture,old,{recursive:true});
  cpSync(fixture,copy,{recursive:true});
  const ssr=['--ssr','netbaui.ssr.json'];
  run(previous,old,'openapi','--check');
  run(previous,old,'test');
  run(previous,old,'release','v1',...ssr);
  const first=verify(previous,old,'v1',ssr);
  const offline=join(work,'offline');
  cpSync(fixture,offline,{recursive:true});
  const upgrade=(...args)=>JSON.parse(run(candidate,offline,'upgrade','--json',...args));
  const migration=upgrade();
  assert.deepEqual(snapshot(offline),before);
  assert.equal(migration.status,'pending');
  const written=upgrade('--write','--expect',migration.planHash);
  assert.equal(written.status,'written');
  assert.equal(upgrade('--check').status,'clean');
  run(candidate,offline,'test');
  run(candidate,offline,'openapi','--check');
  const marker='.netbaui/upgrades/'+written.backup+'.json';
  const migrated=snapshot(offline);
  assert.ok(migrated[marker]);
  delete migrated[marker];
  const undo=['--rollback',written.backup];
  const rollback=upgrade(...undo);
  assert.equal(upgrade(...undo,'--write','--expect',rollback.planHash).status,'restored');
  const restored=snapshot(offline);
  delete restored[marker];
  assert.deepEqual(restored,before);
  run(previous,offline,'test');
  run(previous,offline,'openapi','--check');
  console.log('Offline upgrade and restore verified',migration.files.length,'changes,',Object.keys(restored).length,'original files');
  const sync=(...args)=>JSON.parse(run(candidate,copy,'openapi','--json',...args));
  const plan=sync();
  assert.ok(['pending','clean'].includes(plan.status));
  assert.equal(plan.requiresConfirmation,false);
  assert.deepEqual(snapshot(copy),before);
  for(const {file} of plan.files) {
    assert.match(file,/^(?:\.netbaui\/studio\.json|src\/(?:scripts|layouts)\/generated\/[\w.-]+|src\/pages\/(?:devices|orders)\/index\.html)$/);
  }
  if(plan.status==='pending') assert.equal(sync('--write','--expect',plan.planHash).status,'written');
  assert.equal(sync('--check').status,'clean');
  const after=snapshot(copy);
  assert.deepEqual(migrated,after);
  const changed=Array.from(new Set([...Object.keys(before),...Object.keys(after)]))
    .filter(name=>before[name]!==after[name]).sort();
  assert.deepEqual(changed,plan.files.map(item=>item.file).sort());
  run(candidate,copy,'test');
  run(candidate,copy,'release','v2',...ssr);
  verify(candidate,copy,'v2',ssr);
  const pages=dir=>JSON.parse(readFileSync(join(dir,'netbaui-manifest.json'),'utf8')).pages.map(page=>page.html).sort();
  const routes=pages(join(copy,'v2'));
  assert.equal(routes.length,6);
  assert.deepEqual(routes,pages(join(old,'v1')));
  // Roll back by selecting the old artifact with its matching executable.
  assert.deepEqual(verify(previous,old,'v1',ssr),first);
  assert.deepEqual(snapshot(fixture),before);
  console.log(JSON.stringify({from:'0.12.0',to:version,changed,routes,rollbackFiles:Object.keys(first).length,
    durationMs:Math.round(performance.now()-start)},null,2));
} finally {
  rmSync(work,{recursive:true,force:true});
}
