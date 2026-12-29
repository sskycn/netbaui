// Exercise the distributed entry points from disposable projects, with no Node on PATH.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, cpSync, readFileSync, writeFileSync, appendFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const target = resolve(process.env.CARGO_TARGET_DIR || join(root,'compiler/rust/target'));
const cli = process.env.NETBAUI_RS || join(target,'debug',process.platform==='win32'?'netbaui-rs.exe':'netbaui-rs');
const docs = join(root,'docs/openapi-example');
const file = 'netbaui.openapi.json';
const state = '.netbaui/studio.json';
const projects = 'src/scripts/generated/projects.js';
const menu = 'src/layouts/menu.html';
const args = ['--ui-root',root,'openapi'];
const env = {...process.env,NETBAUI_RS:cli,PATH:''};

function fixture(t, start = true) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(),'nb-openapi-')));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const path = name=>join(cwd,name);
  const read = name=>readFileSync(path(name),'utf8');
  const write = (name,value)=>writeFileSync(path(name),typeof value==='string'?value:JSON.stringify(value));
  const run = (argv,code=0,wrapper=false)=>{
    const bin = wrapper?process.execPath:cli;
    const flags = wrapper?[join(root,'compiler/src/cli.mjs')]:['--ui-root',root];
    const result = spawnSync(bin,[...flags,...argv],{cwd,env,encoding:'utf8',timeout:30000});
    assert.equal(result.status,code,(result.error?.message||'')+result.stderr+result.stdout.slice(-700));
    return result.stdout;
  };
  const call = (argv=[],code=0,wrapper=false)=>JSON.parse(run(['openapi',...argv,'--json'],code,wrapper));
  if(start) run(['init','--template','shell']);
  cpSync(docs,cwd,{recursive:true});
  return {cwd,path,run,read,write,call};
}

test('OpenAPI discovers local resources with no project and diagnoses invalid flags and inputs',t=>{
  const {call,run,path} = fixture(t,false);
  const list = call(['projects.yaml','teams.json','--list']);
  assert.equal(list.status,'listed');
  assert.equal(list.planHash,null);
  assert.equal(list.pages.length,2);
  assert.deepEqual(list.pages[0].operations.filter(o=>o.selected).map(o=>o.kind),['list','create','detail','edit']);
  assert.equal(list.pages[1].operations[0].id,'GET /teams');
  assert.match(run(['openapi','projects.yaml','--list']),/listProjects/);
  for(const flags of [['--list','--check'],['--write','--check'],['--batch',file,'teams.json'],['--expect','old'],['--menu'],['--unknown'],['--list','bad.yaml'],['--list','file:///spec.yaml'],['--list','https://example.test/doc?key=private']]){
    const report = call(flags,1);
    assert.equal(report.status,'blocked');
    const issue=report.diagnostics.at(-1);
    assert.equal(issue.level,'error');
    assert.equal(issue.severity,issue.level);
    assert.match(issue.code,/^NB[0-9]{4}$/);
    assert.ok(issue.file && issue.line>0 && issue.column>0);
    assert.doesNotMatch(JSON.stringify(report),/private/);
  }
  assert(!existsSync(path(state)));
});

test('A reviewed batch writes eighteen files once, syncs only the affected module and types and detects stale plans',t=>{
  const {path,read,write,call,run} = fixture(t);
  const preview = call();
  assert.equal(preview.status,'pending');
  assert.equal(preview.files.length,18);
  assert.deepEqual(preview.pages.map(p=>p.operations.filter(o=>o.selected).length),[5,1]);
  assert.equal(preview.files.filter(c=>c.kind==='patch').length,1);
  assert(!existsSync(path(state)));
  assert(!existsSync(path('dist')));
  assert.deepEqual(call(['--check'],2,true),preview);
  assert.equal(call(['--batch',file,'--write','--expect',preview.planHash]).status,'written');
  assert(!existsSync(path('dist')));
  assert.equal((read(menu).match(/data-nb-id="projects"/g)||[]).length,1);
  assert.equal((read(menu).match(/data-nb-id="teams"/g)||[]).length,1);
  assert.doesNotMatch(read(state),/deleteProject|openapi:|application\/json/);
  assert.match(read(projects),/archiveProject/);
  assert.doesNotMatch(read(projects),/deleteProject/);
  assert.equal(call(['--check']).status,'clean');
  const times = ()=>preview.files.map(f=>statSync(path(f.file),{bigint:true}).mtimeNs);
  const baseline = times();
  assert.deepEqual(call(['--write']).files,[]);
  assert.deepEqual(times(),baseline);
  appendFileSync(path('src/scripts/api.js'),'\n// Edited by the application\n');
  write(menu,read(menu).replace('>Projects</a>', '><b>Project space</b></a>'));
  const original = read(state);
  write('projects.yaml',read('projects.yaml').replaceAll('/projects','/v2/projects').replace('required: [name]', 'required: [name, ownerEmail]'));
  const drift = call(['--check'],2);
  assert.deepEqual(drift.files.map(f=>f.file),[state,projects,'src/scripts/generated/projects.requests.js','src/scripts/generated/projects.types.d.ts']);
  assert(drift.pages[0].changes.some(change=>change.includes('ownerEmail')));
  assert.match(call(['--write','--expect',preview.planHash],1).diagnostics.at(-1).message,/Stale/);
  assert.equal(read(state),original);
  call(['--write','--expect='+drift.planHash],0,true);
  assert.match(read('src/scripts/generated/projects.requests.js'),/\/v2\/projects/);
  assert.match(read(menu),/Project space/);
  assert.match(read('src/scripts/api.js'),/Edited by the application/);
  assert.equal(call(['--check']).status,'clean');
  write('projects.yaml',read('projects.yaml')+'\n# Extra description\n');
  assert.deepEqual(call(['--check'],2).files.map(f=>f.file),[state]);
  run(['build']);
  assert(existsSync(path('dist/projects/index.html')));
  assert(!existsSync(path('dist/projects.yaml')));
});

test('Explicit paths locate nested collections and validate paging before writing',t=>{
  const {read,write,call,path} = fixture(t);
  const batch = JSON.parse(read(file));
  const page = batch.sources[0].pages[0];
  batch.sources = [batch.sources[0]];
  write('projects.yaml', read('projects.yaml')
    .replace('items: {type: array, items:', 'payload: {type: object, properties: {entries: {type: array, items:')
    .replace("Project'}}\n                  total: {type: integer}", "Project'}}}}\n                  meta: {type: object, properties: {found: {type: integer}}}"));
  for (const [rows,total] of [['payload.missing','meta.found'],['payload.entries','meta'],['payload.entries','meta.missing']]) {
    Object.assign(page,{rows,total});
    write(file,batch);
    call(['--write'],1);
    assert(!existsSync(path(state)));
  }
  Object.assign(page,{rows:'payload.entries',total:'meta.found'});
  write(file,batch);
  const plan = call(['--write']);
  assert.equal(plan.pages[0].rows,'payload.entries');
  assert.equal(plan.pages[0].total,'meta.found');
  assert.match(read(projects),/meta\.found/);
  assert.equal(call(['--check']).status,'clean');
});

test('No partial writes on conflicting entries, edited modules, ambiguous menu links or invalid selections',t=>{
  const {read,write,call,path} = fixture(t);
  const original = read(menu);
  for (const link of ['<a data-nb-id="projects" href="../pages/index.html">Home</a>',"<a data-nb-id='other' href='../pages/projects/../projects/index.html'>Duplicate</a>"]){
    write(menu,original.replace('</nb-menu>',link+'</nb-menu>'));
    call(['--write'],1);
    assert(!existsSync(path(projects)));
  }
  write(menu,original);
  const batch=JSON.parse(read(file));
  for (const invalid of [{title:'',slug:'teams'}, {slug:'projects'}, {operations:['missing']}, {operations:['GET /teams','GET /teams']}, {operations:[]}, {rowKey:'missing'}, {typo:true}]){
    const draft=structuredClone(batch);
    Object.assign(draft.sources[1].pages[0],invalid);
    write(file,draft);
    call(['--write'],1);
    assert(!existsSync(path(state)));
  }
  write(file,batch);
  write('src/scripts/teams.js','// User entry');
  call(['--write'],1);
  assert.equal(read('src/scripts/teams.js'),'// User entry');
  assert.equal(read(menu),original);
  rmSync(path('src/scripts/teams.js'));
  call(['projects.yaml','--write']);
  appendFileSync(path(projects),'\n// Custom code\n');
  const before=read(state);
  const conflict=call(['--write'],1);
  assert(conflict.files.some(c=>c.file===projects&&c.kind==='conflict'));
  assert(!existsSync(path('src/pages/teams/index.html')));
  assert.equal(read(state),before);
  assert.match(read(projects),/Custom code/);
});

test('Remote Swagger and local OpenAPI share a plan, no business calls, redirects or silent removals',async t=>{
  const {cwd,read,write,call} = fixture(t);
  const requests=[];
  const doc = JSON.parse(read('teams.json'));
  const server=createServer((req,res)=>{
    requests.push(req.url);
    if(req.url==='/redirect')res.writeHead(302,{Location:'/schema'});
    res.end(JSON.stringify(doc));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const host='http://127.0.0.1:'+server.address().port;
  const spec=host+'/schema';
  const remote=(options,exit=0)=>new Promise((ok,fail)=>{
    execFile(cli,[...args,...options,'--json'],{cwd,env,timeout:20000},(e,stdout)=>{
      try{
        assert.equal(e?.code??0,exit,stdout);
        ok(JSON.parse(stdout));
      }catch(error){fail(error);}
    });
  });
  const cmd=['projects.yaml',spec,'--menu'];
  await remote([...cmd,'--write']);
  assert.deepEqual(requests,['/schema']);
  assert.equal(JSON.parse(read(state)).pages.teams.sourceUrl,spec);
  assert(!read('src/scripts/generated/teams.js').includes(host));
  assert.doesNotMatch(read(projects),/deleteProject|archiveProject/);
  doc.paths['/teams'].post={operationId:'newTeam',responses:{204:{description:'done'}}};
  const pending=await remote([...cmd,'--check'],2);
  assert.deepEqual(pending.files.map(f=>f.file),[state]);
  assert(!pending.pages[1].operations.find(o=>o.id==='newTeam').selected);
  await remote([...cmd,'--write']);
  assert.doesNotMatch(read('src/scripts/generated/teams.js'),/newTeam/);
  const before=read(state);
  delete doc.paths['/teams'].get;
  await remote([...cmd,'--write'],1);
  assert.equal(read(state),before);
  await remote([host+'/redirect','--list'],1);
  assert.deepEqual(requests,['/schema','/schema','/schema','/schema','/redirect']);
  write('teams.json',doc);
  call(['teams.json','--write'],1);
});

test('Explicit selections require a fresh plan hash to confirm a changed request method',t=>{
  const {read,write,call} = fixture(t);
  call(['--write']);
  const before=read(projects);
  write('projects.yaml',read('projects.yaml').replace('    patch:','    put:'));
  call(['projects.yaml','--write'],1);
  const plan=call(['--check'],2);
  assert.equal(plan.requiresConfirmation,true);
  assert.equal(call(['--write'],1).planHash,plan.planHash);
  assert.equal(read(projects),before);
  call(['--write','--expect',plan.planHash]);
  assert.match(read('src/scripts/generated/projects.requests.js'),/method: "PUT"/);
  assert.equal(call(['--check']).status,'clean');
  const batch=JSON.parse(read(file));
  batch.sources[0].pages[0].operations.pop();
  batch.sources.pop();
  write(file,batch);
  call(['--write']);
  assert.doesNotMatch(read(projects),/archiveProject/);
  assert(JSON.parse(read(state)).pages.teams);
  assert.match(read(menu),/teams\/index.html/);
});

test('Batch-relative files and defaults beside --config work outside the project, legacy state needs explicit adoption',t=>{
  const {path,read,write,call} = fixture(t);
  const config=path('netbaui.config.json');
  const envArgs=['--config',config,'--write','--json'];
  const result=spawnSync(cli,[...args,...envArgs],{cwd:tmpdir(),env,encoding:'utf8'});
  assert.equal(result.status,0,result.stdout);
  const saved=JSON.parse(read(state));
  assert.equal(saved.pages.teams.source,'./teams.json');
  saved.pages.teams.source='teams.json';
  saved.pages.teams.title='My directory';
  saved.pages.teams.columns[0].label='Legacy identifier';
  write(state,saved);
  call(['teams.json','--write'],1);
  const batch=JSON.parse(read(file));
  delete batch.sources[1].pages[0].title;
  write(file,batch);
  call(['--write']);
  const restored=JSON.parse(read(state)).pages.teams;
  assert.equal(restored.source,'./teams.json');
  assert.equal(restored.title,'My directory');
  assert.equal(restored.columns[0].label,'Legacy identifier');
  assert.equal(call(['--check']).status,'clean');
});

test('standalone requests accept an application adapter without importing the UI',async t=>{
  const {call,read,write}=fixture(t);
  call(['--write']);
  const file='src/scripts/generated/projects.requests.js';
  const module=await import('data:text/javascript;base64,'+Buffer.from(read(file)).toString('base64'));
  const calls=[];
  const api=module.createRequests(async args=>{calls.push(args); return {items:[]};});
  assert.equal(api.deleteProject,undefined);
  const {signal}=new AbortController();
  assert.deepEqual(await api.getProject({id:'a/b',signal}),{items:[]});
  assert.deepEqual(calls[0],{operation:'getProject',method:'GET',path:'/api/projects/a%2Fb',query:{},body:undefined,signal});
  for (const id of [undefined,'','.', '..',{},NaN]) assert.throws(()=>api.getProject({id}),TypeError);
  assert.equal(calls.length,1);
  await api.createProject({body:{name:'Demo'}});
  assert.deepEqual(calls[1].body,{name:'Demo'});
  assert.equal(calls[1].method,'POST');
  write(file,'// owned by the user');
  assert.equal(call(['--write'],1).status,'blocked');
  assert.equal(read(file),'// owned by the user');
});

test('generated operation and row types compile strictly and stay out of the release',t=>{
  const {call,path,read,run,write,cwd}=fixture(t);
  call(['--write']);
  const file='src/scripts/generated/projects.types.d.ts';
  const generated=read(file);
  assert.doesNotMatch(generated,/deleteProject/);
  write('use.ts',`
    import type { Row, Operations } from './src/scripts/generated/projects.types.js';
    import { createRequests } from './src/scripts/generated/projects.requests.js';
    const requests=createRequests(async ({path})=>path);
    requests.listProjects({query:{limit:2}});
    requests.getProject({id:7,signal:new AbortController().signal});
    requests.createProject({body:{name:'Test'}});
    // @ts-expect-error A row operation must have an ID.
    requests.getProject({});
    // @ts-expect-error The request body must match the selected operation.
    requests.createProject({body:{}});
    // @ts-expect-error Unselected operations are not exported.
    requests.deleteProject({id:1});
    const body: Operations['createProject']['body'] = { name:'Demo' };
    const row: Row = { name:body.name, id:'1' };
    const list: Operations['listProjects']['result'] = [row];
    const query: Operations['listProjects']['query'] = { page:1, limit:10 };
    // @ts-expect-error Missing required name.
    const missing: Operations['createProject']['body'] = {};
    // @ts-expect-error Numeric pagination.
    const bad: Operations['listProjects']['query'] = { page:'1' };
  `);
  const proc=spawnSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'--strict','--noEmit',
    '--module','NodeNext','--target','ES2022','use.ts'],{cwd,encoding:'utf8'});
  assert.equal(proc.status,0,proc.stdout+proc.stderr);
  run(['build','--manifest']);
  assert.doesNotMatch(read('dist/netbaui-manifest.json'),/\.types\.d\.ts/);
  write(file,generated+'// User amendment\n');
  assert.equal(call(['--write'],1).status,'blocked');
  assert.match(read(file),/User amendment/);
});

test('Offline upgrade migrates owned outputs, refuses drift and restores the exact preceding generation',t=>{
  const {path,read,run,write,call} = fixture(t);
  const upgrade = (flags=[],code=0)=>JSON.parse(run(['upgrade','--json',...flags],code));
  assert.equal(upgrade(['--check']).status,'clean');
  assert(!existsSync(path(state)));
  call(['--write']);
  const old = '// Legacy generation\r\n' + read(projects);
  const extra = 'src/scripts/generated/projects.requests.d.ts';
  const generated = JSON.parse(read(state));
  generated.hashes[projects.slice(4)] = createHash('sha256').update(old).digest('hex');
  delete generated.hashes[extra.slice(4)];
  rmSync(path(extra));
  write(projects,old);
  write(state,generated);
  const initial = read(state);
  const entry = 'src/scripts/projects.js';
  appendFileSync(path(entry),'\n// Custom handler\n');
  const custom = read(entry);
  write(file,'invalid contract on purpose');
  rmSync(path('projects.yaml'));
  const plan = upgrade(['--check'],2);
  assert.equal(plan.status,'pending');
  assert.deepEqual(plan.files.map(f=>f.file).sort(),[state,projects,extra].sort());
  assert.deepEqual(upgrade(),plan);
  assert(!JSON.stringify(plan).includes('Legacy generation'));
  assert.equal(read(state),initial);
  assert(!existsSync(path('.netbaui/upgrades')));
  const publish = ['--write','--expect',plan.planHash];
  for (const flags of [['--write'],['--write','--expect','stale'],['--expect',plan.planHash],['--check',...publish],['--rollback','../outside']]) {
    assert.ok(upgrade(flags,1).error.code);
  }
  appendFileSync(path(projects),'// concurrent');
  assert.ok(upgrade(publish,1).error.code);
  assert.equal(read(projects),old+'// concurrent');
  write(projects,old);
  const result = upgrade(publish);
  assert.equal(result.status,'written');
  assert.match(result.backup,/^[a-f0-9]{64}$/);
  assert(existsSync(path(extra)));
  assert.notEqual(read(projects),old);
  assert.equal(read(entry),custom);
  assert.equal(upgrade(['--check']).status,'clean');
  const undo = ['--rollback',result.backup];
  const restore = upgrade(undo);
  const apply = [...undo,'--write','--expect',restore.planHash];
  assert.equal(restore.files.find(f=>f.file===extra).kind,'remove');
  const saved = '.netbaui/upgrades/'+result.backup+'.json';
  const backup = read(saved);
  const forged = JSON.parse(backup);
  forged.files[0].file=entry;
  forged.files[0].after_hash=createHash('sha256').update(custom).digest('hex');
  const id=createHash('sha256').update(JSON.stringify(forged)).digest('hex');
  write('.netbaui/upgrades/'+id+'.json',forged);
  assert.ok(upgrade(['--rollback',id],1).error.code);
  assert.equal(read(entry),custom);
  write(saved,backup+' ');
  assert.ok(upgrade(apply,1).error.code);
  write(saved,backup);
  const current = read(extra);
  appendFileSync(path(extra),'// handwritten');
  assert.ok(upgrade(apply,1).error.code);
  assert.equal(read(extra),current+'// handwritten');
  write(extra,current);
  assert.equal(upgrade(apply).status,'restored');
  assert.equal(read(state),initial);
  assert.equal(read(projects),old);
  assert(!existsSync(path(extra)));
  assert.equal(read(entry),custom);
  rmSync(path(entry));
  assert.ok(upgrade(publish,1).error.code);
  assert(!existsSync(path(entry)));
  write(entry,custom);
  assert.equal(upgrade(publish).backup,result.backup);
  assert.equal(read(saved),backup);
  assert(!existsSync(path('dist')));
});

test('page sizes follow changed server constraints without adopting impossible limits',t=>{
  const {read,call,write} = fixture(t);
  const original=read('projects.yaml');
  const update=shape=>write('projects.yaml',original.replace('limit, in: query, schema: {type: integer, minimum: 1}', 'limit, in: query, schema: {'+shape+'}'));
  update('type: integer, enum: [5, 15, 50], default: 15');
  call(['--write']);
  assert.match(read(projects),/"pageSize": 15/);
  assert.equal(call(['--check']).status,'clean');
  update('type: integer, minimum: 2, maximum: 4');
  call(['--write']);
  assert.match(read(projects),/"pageSize": 4/);
  assert.match(read(projects),/"pageSizes": \[\]/);
  const before=read(state);
  update('type: integer, maximum: 0');
  assert.equal(call(['--write'],1).status,'blocked');
  assert.equal(read(state),before);
  update('type: integer, minimum: 1');
  call(['--write']);
  assert.doesNotMatch(read(projects),/"pageSizes"/);
});
