import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync, symlinkSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { binary, root } from '../compiler/src/native.mjs';
import { workspace } from './studio-workspace.mjs';

const filename = 'netbaui.openapi.json';
const projects = 'src/scripts/generated/projects.js';

async function batch(run) {
  await workspace(async (studio,app,cwd)=>{
    const html = await (await fetch(studio)).text();
    const token = html.match(/name="studio-token" content="([a-f0-9]+)"/)[1];
    const headers = {'Content-Type':'application/json',Origin:new URL(studio).origin,'X-Netba-Studio':token};
    const call = async (path,payload={},code=200,extra={})=>{
      const r = await fetch(studio+path, {method:'POST',headers:{...headers,...extra},body:JSON.stringify(payload)});
      const text = await r.text();
      assert.equal(r.status,code,path+' '+text.slice(0,450));
      return code===403 ? text : JSON.parse(text);
    };
    const file = path=>join(cwd,path);
    const read = path=>readFileSync(file(path),'utf8');
    const write = (path,data)=>writeFileSync(file(path),typeof data==='string'?data:JSON.stringify(data));
    const check = ()=>JSON.parse(execFileSync(binary,['--ui-root',root,'openapi','--check','--json'],{cwd,encoding:'utf8'}));
    const fixtures = ()=>cpSync(join(root,'docs/openapi-example'),cwd,{recursive:true});
    await run({call,app,studio,file,read,write,check,fixtures});
  });
}

test('Studio batches create only the reviewed manifest, then sync with CLI parity and no formatting churn',()=>batch(async ({call,app,file,read,write,check,fixtures})=>{
  const draft = await call('batch');
  assert.equal(draft.manifestHash,null);
  assert.deepEqual(draft.batch,{version:1,menu:true,sources:[]});
  for (const path of ['batch','batch/source','batch/design','batch/plan']) {
    await call(path,{},403,{'X-Netba-Studio':''});
    await call(path,{},403,{Origin:new URL(app).origin});
  }
  const fixturesDir=join(root,'docs/openapi-example');
  draft.batch=JSON.parse(readFileSync(join(fixturesDir,filename),'utf8'));
  for (const {input} of draft.batch.sources) cpSync(join(fixturesDir,input),file(input));
  const [first,second]=draft.batch.sources;
  first.pages[0].menuTitle='全部项目';
  second.pages[0].menu=false;
  const discovery=await call('batch/source',first);
  assert.equal(discovery.groups[0].operations.length,6);
  assert.equal(discovery.groups[0].operations.filter(o=>o.selected).length,4);
  const only=await call('batch/plan',{...draft,configOnly:true});
  assert.deepEqual(only.changes.map(c=>c.file),[filename]);
  assert(!existsSync(file(filename)));
  await call('apply',{id:only.id});
  assert.deepEqual(JSON.parse(read(filename)),draft.batch);
  assert(!existsSync(file(projects)));
  assert(!existsSync(file('.netbaui/studio.json')));
  await call('batch/plan',draft,409);
  fixtures();
  const compact=JSON.stringify(draft.batch);
  write(filename,compact);
  const loaded=await call('batch');
  const plan=await call('batch/plan',loaded);
  assert.equal(plan.changes.length,12);
  assert.equal(plan.pages.filter(p=>p.selected).length,2);
  assert(!existsSync(file(projects)));
  await call('apply',{id:plan.id});
  assert.equal(read(filename),compact);
  assert.match(read('src/layouts/menu.html'),/>全部项目<\/a>/);
  assert.doesNotMatch(read('src/layouts/menu.html'),/teams\/index/);
  assert.equal(check().status,'clean');
  assert.equal((await call('batch/plan',await call('batch'))).changes.length,0);
  for (const path of [filename,'batch.js','batch.css','designer.js','designer.css','.netbaui/studio.json','projects.yaml']) {
    assert.equal((await fetch(app+path)).status,404);
  }
}));

test('Studio blocks stale documents, concurrent edits, invalid selectors and unconfirmed method changes',()=>batch(async ({call,fixtures,read,write,file,check})=>{
  fixtures();
  const draft=await call('batch');
  const original=read('projects.yaml');
  let plan=await call('batch/plan',draft);
  write('projects.yaml',original+'\n# updated\n');
  assert.match((await call('apply',{id:plan.id},409)).error,/文档已变化/);
  assert(!existsSync(file(projects)));
  plan=await call('batch/plan',draft);
  appendFileSync(file(filename),'\n');
  assert.match((await call('apply',{id:plan.id},409)).error,/清单/);
  assert(!existsSync(file(projects)));
  const valid=await call('batch');
  for (const fields of [{operations:['missing']},{menuTitle:' '},{menu:'no'},{slug:'projects'},{slug:'../teams'}]) {
    const invalid=structuredClone(valid);
    Object.assign(invalid.batch.sources[1].pages[0],fields);
    await call('batch/plan',invalid,409);
  }
  plan=await call('batch/plan',valid);
  await call('apply',{id:plan.id});
  write('projects.yaml',original.replace('    patch:','    put:'));
  const sync=await call('batch');
  plan=await call('batch/plan',sync);
  assert(plan.requiresConfirmation);
  assert.deepEqual(plan.changes.map(c=>c.file).sort(),['.netbaui/studio.json',projects]);
  await call('apply',{id:plan.id},409);
  assert.match(read(projects),/method: "PATCH"/);
  const reviewed=await call('batch/plan',sync);
  await call('apply',{id:reviewed.id,confirmed:true});
  assert.equal(check().status,'clean');
  assert.match(read(projects),/method: "PUT"/);
  const conflict=await call('batch');
  conflict.batch.sources[0].base='/different';
  appendFileSync(file(projects),'\n// Handwritten\n');
  plan=await call('batch/plan',conflict);
  assert(plan.changes.some(c=>c.kind==='conflict'));
  await call('apply',{id:plan.id},409);
  assert.equal(JSON.parse(read(filename)).sources[0].base,'/api');
}));

test('Studio only reads explicit project inputs, keeps invalid files intact and rejects redirected or stale remote documents',()=>batch(async ({call,read,write,fixtures,file,studio})=>{
  fixtures();
  let text=read('teams.json');
  const requests=[];
  const server=createServer((req,res)=>{
    requests.push(req.url);
    if(req.url==='/redirect') res.writeHead(302,{Location:'/schema'});
    res.end(text);
  });
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const host='http://127.0.0.1:'+server.address().port;
    const config=JSON.parse(read(filename));
    config.sources[1].input=host+'/schema';
    write(filename,config);
    const draft=await call('batch');
    assert.deepEqual(requests,[]);
    const invalid=['../teams.json',file('teams.json'),'file:///teams.json',host+'/schema?token=secret'];
    if(process.platform!=='win32') {
      symlinkSync(file('teams.json'),file('link.json'));
      invalid.push('link.json');
    }
    for (const input of invalid) {
      assert.doesNotMatch((await call('batch/source',{input},409)).error,/secret/);
      const copy=structuredClone(draft);
      copy.batch.sources[1].input=input;
      await call('batch/plan',copy,409);
    }
    assert.deepEqual(requests,[]);
    await call('batch/source',{input:host+'/redirect'},409);
    assert.equal((await call('batch/source',{input:studio+'example.json'})).groups.length,1);
    const plan=await call('batch/plan',draft);
    text+='\n';
    await call('apply',{id:plan.id},409);
    assert.deepEqual(requests,['/redirect','/schema','/schema']);
    assert(!existsSync(file(projects)));
    write(filename,'{broken');
    await call('batch',{},409);
    await call('batch/plan',draft,409);
    assert.equal(read(filename),'{broken');
    assert((await call('state')).revision);
  } finally {server.closeAllConnections();server.close();}
}));

test('Draft designs are validated without changing bindings, schema constraints, or unselected pages',()=>batch(async ({call,fixtures,file,check,read})=>{
  fixtures();
  const draft=await call('batch');
  const [source,second]=draft.batch.sources;
  await call('batch/design',{source:{...source,input:'../projects.yaml'}},409);
  await call('batch/design',{source:{...source,pages:undefined}},409);
  const {page}=await call('batch/design',{source});
  const team=(await call('batch/design',{source:second})).page;
  const invalid=[
    p=>p.columns[0].width=47, p=>p.columns[1].align='invalid', p=>p.columns[0].format='html',
    p=>p.columns[1].format='boolean', p=>p.columns[0].help='invalid', p=>p.columns.forEach(c=>c.visible=false),
    p=>p.operations[0].hidden=true, p=>p.operations[1].variant='custom-class', p=>p.operations[1].submitLabel=' ',
    p=>p.operations[0].fields[0].placeholder='x'.repeat(121), p=>p.operations[0].fields[0].help='x'.repeat(241),
    p=>p.operations[0].fields[0].width=96, p=>p.source='another.yaml'
  ];
  for(const change of invalid){
    const copy=structuredClone(page);
    change(copy);
    await call('batch/plan',{...draft,designs:[copy]},409);
  }
  await call('batch/plan',{...draft,configOnly:true,designs:[page]},409);
  await call('batch/plan',{...draft,designs:[page,page]},409);
  assert(!existsSync(file(projects)));
  const create=page.operations.find(o=>o.kind==='create');
  create.path='/unrelated';
  create.fields[0].required=false;
  create.fields[0].help='Name <script> example';
  create.fields[0].label='Project name';
  create.fields[0].customLabel=true;
  page.columns[1].format='badge';
  team.columns[1].width=192;
  const plan=await call('batch/plan',{...draft,designs:[page,team]});
  assert.equal(plan.pages.filter(p=>p.changes.some(msg=>msg.includes('页面设计'))).length,2);
  await call('apply',{id:plan.id});
  const saved=JSON.parse(read('.netbaui/studio.json')).pages;
  assert.equal(saved.teams.columns[1].width,192);
  assert.equal(saved.projects.columns[1].format,'badge');
  const savedCreate=saved.projects.operations.find(o=>o.kind==='create');
  assert.equal(savedCreate.path,'/projects');
  assert.equal(savedCreate.fields[0].required,true);
  assert.equal(savedCreate.fields[0].help,'Name <script> example');
  assert.doesNotMatch(read(projects),/unrelated|customLabel/);
  assert.equal(check().status,'clean');
}));
