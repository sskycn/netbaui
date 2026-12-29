import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { listen, startSite } from '../../../tests/serve-site.mjs';

const root = fileURLToPath(new URL('../../../',import.meta.url));
const bin = process.env.NETBAUI_RS || join(resolve(process.env.CARGO_TARGET_DIR || join(root,'compiler/rust/target')),
  'debug',process.platform==='win32'?'netbaui-rs.exe':'netbaui-rs');
const wrapper = join(root,'compiler/src/cli.mjs');
const ssr = ['--ssr','netbaui.ssr.json'];
const check = ['serve',...ssr,'--check'];
const manifest = 'dist/netbaui-manifest.json';
const page = 'src/pages/farm.html';
const network = {timeout:30000,skip:process.platform==='win32' && 'requires POSIX process signals'};

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(),'nb-serve-')));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  cpSync(join(root,'docs/serve-example'),cwd,{recursive:true});
  const path = file=>join(cwd,file);
  const read = file=>readFileSync(path(file),'utf8');
  const json = file=>JSON.parse(read(file));
  const put = (file,value)=>writeFileSync(path(file),typeof value==='string'?value:JSON.stringify(value));
  const env = {FARM_API_ORIGIN:'http://127.0.0.1:9090'};
  const cli = (args,error,node=false)=>{
    const flags = node ? [wrapper] : args[0]==='serve' ? [] : ['--ui-root',root];
    const proc=spawnSync(node?process.execPath:bin,[...flags,...args],
      {cwd,env:{...process.env,...env,NETBAUI_RS:bin,PATH:''},timeout:20000,encoding:'utf8'});
    assert.equal(proc.status,error?1:0,args.join(' ')+'\n'+(proc.error || proc.stderr));
    if(error) assert.match(proc.stderr,error);
    return proc.stdout;
  };
  const start = async (flags=ssr,port,node=false)=>{
    const site = await startSite(bin,cwd,env,flags,port,node?wrapper:null);
    t.after(()=>site.stop());
    return site;
  };
  return {cwd,path,read,json,put,cli,env,start};
}

async function upstream(t,f,handle) {
  const server = createServer(handle);
  f.env.FARM_API_ORIGIN = await listen(server);
  t.after(()=>{server.close(); server.closeAllConnections();});
}

test('manifest positions survive packing, includes, repeated fields, Unicode and entities',t=>{
  const f = fixture(t);
  const detail = f.read(page).replace('<h1 data-nb-ssr="farm.name">Farm details</h1>',
    '<nb-include src="../title.html"></nb-include>');
  f.put(page,detail);
  f.put('src/title.html','<h1 data-nb-ssr="farm.name">茶 &amp; 🍐</h1>');
  for (const mode of ['readable','compact','minimal']) {
    const flags = ['--html-mode',mode,...mode==='minimal'?[]:['--no-max-compress']];
    if (mode==='readable') flags.push('--no-precompress');
    f.cli(['check',...flags]);
    f.cli(['build',...flags]);
    const m=f.json(manifest);
    if (mode==='readable') assert.ok(!m.brotli && !m.gzip);
    assert.equal(m.ssr.version,1);
    assert.equal(m.ssr.base,'/guide/');
    assert.deepEqual(Object.keys(m.ssr.pages),['farm.html']);
    const fields=m.ssr.pages['farm.html'];
    const bytes=readFileSync(f.path('dist/farm.html'));
    assert.deepEqual(fields.map(p=>p.field),['farm.name','farm.name','farm.crop','farm.hectares']);
    const text=fields.map(({start,end})=>bytes.subarray(start,end).toString());
    // Minimal HTML can use a literal ampersand before whitespace.
    assert.match(text[1],/^茶 &(?:amp;)? 🍐$/);
    assert.deepEqual([text[0],...text.slice(2)],['Farm details','Unknown','Unknown']);
    assert.equal(m.totals.js,0);
    assert.doesNotMatch(f.read(manifest),/FARM_API_ORIGIN|detail\.json/);
    assert.equal(f.cli(check),f.cli(check,null,true));
  }
  f.cli(['build','--no-manifest']);
  assert.equal(existsSync(f.path(manifest)),false);
  f.cli(check,/build --manifest/);
  f.put(page,'<p>Static</p>');
  f.cli(['build']);
  assert.ok(!('ssr' in f.json(manifest)));
  f.cli(['serve','--check']);
  f.cli(check,/SSR metadata/);
});

test('check rejects unsupported field contexts and reports the source before writing',t=>{
  const f = fixture(t);
  f.put(page,'<nb-include src="../body.html"></nb-include>');
  for(const html of ['<h1 data-nb-ssr="name"><em>Info</em></h1>','<p data-nb-ssr="name"></p>',
    '<span data-nb-ssr="a..b">X</span>','<span data-nb-ssr="fn()">X</span>',
    '<template><dd data-nb-ssr="a">X</dd></template>','<script data-nb-ssr="name">text</script>',
    '<a data-nb-ssr="link">X</a>','<svg><title data-nb-ssr="name">X</title></svg>',
    '<nb-button data-nb-ssr="name">X</nb-button>']) {
    f.put('src/body.html',html);
    f.cli(['check'],/body\.html:1:\d+.*data-nb-ssr/);
  }
  f.cli(['check','--no-manifest']);
  assert.equal(existsSync(f.path('dist')),false);
});

test('serve validates commands, deployment settings, manifest, variants and SSR ranges offline',t=>{
  const f=fixture(t);
  const help=f.cli(['serve','--help']);
  assert.match(help,/--ssr FILE/);
  assert.match(help,/--check/);
  assert.doesNotMatch(help,/--minify/);
  for (const flags of [['extra'],['--host','a','--host','b'],['--port','0'],['--port','65536'],['--ssr'],
    ['--check','--check'],['--no-studio'],['--manifest'],['--base','invalid'],['--src','src'],['--manual']]) {
    f.cli(['serve','--check',...flags],/./);
  }
  f.cli(['build','--ssr','x'],/serve/);
  f.cli(['build']);
  renameSync(f.path('src'),f.path('source-offline'));
  renameSync(f.path('netbaui.config.json'),f.path('project.json'));
  f.cli(check);
  f.cli([...check,'--config','project.json','--ui-root','missing']);
  f.cli([...check,'--base','/wrong/'],/base/);
  const m=f.json(manifest);
  for(const change of [
    c=>c.version='old',c=>c.files[0].hash='stale',c=>c.files[0].bytes++,c=>c.files[0].path='../project.json',
    c=>c.brotli[0].hash='stale',c=>c.gzip[0].path='unknown.gz',c=>c.pages[0].html='no.html',
    c=>c.ssr.version++,c=>c.ssr.base='',c=>c.ssr.pages['farm.html'][0].field='mismatch',
    c=>c.ssr.pages['farm.html'][1].start=0,c=>c.ssr.pages['farm.html'][1].end++,
    c=>c.ssr.pages['farm.html'].pop(),c=>c.ssr.pages['index.html']=[],c=>delete c.ssr
  ]) {
    const broken=structuredClone(m);
    change(broken);
    f.put(manifest,broken);
    f.cli(check,/./);
  }
  f.put(manifest,m);
  f.put('dist/config.json',f.read(ssr[1]));
  f.cli(['serve','--check','--ssr','dist/config.json'],/outside/);
  if (process.platform!=='win32') {
    renameSync(f.path('dist/index.html'),f.path('moved.html'));
    symlinkSync(f.path('moved.html'),f.path('dist/index.html'));
    f.cli(check,/symlink/);
  }
});

test('SSR rejects conflicting patterns, invalid paths, invalid origins and incomplete bindings',t=>{
  const f=fixture(t);
  f.cli(['build']);
  const cfg=f.json(ssr[1]);
  const route=cfg.routes[0];
  for(const change of [
    c=>c.extra=1,c=>c.version=2,c=>c.routes=[],c=>c.routes[0].page='index.html',
    c=>c.routes.push({...route,path:'/farms/north',get:'/north'}),
    c=>c.routes.push({...route,path:'/farms/:other',get:'/north'}),
    c=>c.routes[0].get='/api/:missing',c=>c.routes[0].query=['lang','lang'],
    c=>c.routes[0].get='//other.host/:id',c=>c.routes[0].get='https://other.host/:id',
    c=>c.routes[0].get='/api/../:id',c=>c.routes[0].get='/api/%2e%2e/:id',c=>c.routes[0].get='/api/:id?x',
    c=>c.routes[0].path='/_netba/:id',c=>c.routes[0].path='/farms/:id/:id',
    c=>c.routes.push({path:'/',page:'farm.html',get:'/home'})
  ]){
    const broken=structuredClone(cfg);
    change(broken);
    f.put(ssr[1],broken);
    f.cli(check,/./);
  }
  f.put(ssr[1],cfg);
  for(const value of ['', 'http://example.org','http://a:b@localhost','https://example.org/foo','https://example.org/?q',
    'https://example.org#x','file:///tmp','https://example.org:0']){
    f.env.FARM_API_ORIGIN=value;
    f.cli(check,/FARM_API_ORIGIN/);
  }
  f.env.FARM_API_ORIGIN='https://example.invalid';
  f.cli(check);
});

test('SSR maps an index explicitly, checks every marked page and bounds escaped HTML',network,async t=>{
  const f=fixture(t);
  const cfg=f.json(ssr[1]);
  f.put('src/pages/index.html','<!doctype html><title data-nb-ssr="name">Guide</title>'+
    '<p data-nb-ssr="name">Loading</p>');
  f.cli(['build','--base','/']);
  const flags=[...ssr,'--base','/'];
  const validate=['serve','--check',...flags];
  f.cli(validate,/Missing SSR route/);
  const m=f.json(manifest);
  const broken=structuredClone(m);
  delete broken.ssr.pages['index.html'];
  f.put(manifest,broken);
  f.cli(validate,/Stale SSR ranges/);
  f.put(manifest,m);
  cfg.routes.push({path:'/',page:'index.html',get:'/data'});
  cfg.routes.push({path:'/:locale',page:'index.html',get:'/data/:locale'});
  f.put(ssr[1],cfg);
  let name='New title';
  await upstream(t,f,(req,res)=>res.end(JSON.stringify({name:req.url==='/data/zh'?'首页':name})));
  const site=await f.start(flags);
  assert.equal((await fetch(site.url+'index.html')).status,404);
  assert.equal((await fetch(site.url+'_netba')).status,404);
  assert.match(await (await fetch(site.url+'zh')).text(),/>首页<\/title>/);
  assert.match(await (await fetch(site.url)).text(),/>New title<\/title>/);
  name='&'.repeat(900000);
  assert.equal((await fetch(site.url)).status,502);
});

test('serve exposes only public files, negotiates encodings and revalidates each representation',network,async t=>{
  const f=fixture(t);
  f.cli(['build']);
  f.put('dist/private.json','{}');
  const site=await f.start([]);
  const {url}=site;
  for(const file of ['private.json','netbaui-manifest.json','farm.html.br','farm.html.gz','farms/north','../index.html']){
    assert.equal((await fetch(url+file)).status,404,file);
  }
  for (const path of ['bad%','a%2Fb','a%5Cb','%FF','%00','a//b','%2e%2e/farm.html']){
    const status=await new Promise((resolve,reject)=>get({host:'127.0.0.1',port:site.port,path:'/guide/'+path},
      res=>{res.resume();resolve(res.statusCode);}).on('error',reject));
    assert.equal(status,400,path);
  }
  const post=await fetch(url,{method:'POST'});
  assert.equal(post.status,405);
  assert.equal(post.headers.get('allow'),'GET, HEAD');
  const tags = new Set();
  for(const coding of ['br','gzip','identity']){
    const headers={'Accept-Encoding':coding};
    const res=await fetch(url+'farm.html',{headers});
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-type'),'text/html');
    assert.equal(res.headers.get('cache-control'),'no-cache');
    assert.equal(res.headers.get('content-encoding'),coding==='identity'?null:coding);
    assert.equal(res.headers.get('vary'),'Accept-Encoding');
    assert.equal(await res.text(),f.read('dist/farm.html'));
    const tag=res.headers.get('etag');
    assert.match(tag,/^"[0-9a-f]{64}"$/);
    tags.add(tag);
    const cached=await fetch(url+'farm.html',{headers:{...headers,'If-None-Match':'"other", W/'+tag}});
    assert.equal(cached.status,304);
    assert.equal(cached.headers.get('etag'),tag);
    const head=await fetch(url+'farm.html',{method:'HEAD',headers});
    assert.equal(head.headers.get('content-length'),res.headers.get('content-length'));
    assert.equal(await head.text(),'');
  }
  assert.equal(tags.size,3);
  assert.equal((await fetch(url,{headers:{'Accept-Encoding':'*;q=0'}})).status,406);
  await site.stop('SIGINT');
  const again=await f.start([],site.port,true);
  assert.equal(await (await fetch(again.url)).text(),f.read('dist/index.html'));
});

test('SSR returns fresh HTML, filters requests and isolates concurrent records and failures',network,async t=>{
  const f=fixture(t);
  const calls=[];
  let name='茶 & </title><strong>Orchard</strong>';
  await upstream(t,f,(req,res)=>{
    calls.push({url:req.url,method:req.method,headers:req.headers});
    const id=req.url.split('/')[2];
    res.setHeader('Set-Cookie','local-only=1');
    if (['404','403','500','302'].includes(id)) return res.writeHead(Number(id),{Location:'/redirected'}).end('private upstream error');
    if (id==='slow') return;
    if (id==='stalled') return res.write('{"farm":');
    if (id==='big') return res.end(' '.repeat(1048576)+'{}');
    if (id==='bad') return res.end('not JSON');
    const farm={name:id==='north'?name:id,crop:false,hectares:0};
    if (id==='missing') delete farm.crop;
    if (id==='array') farm.crop=[];
    if (id==='null') farm.crop=null;
    res.end(JSON.stringify({farm,revision:'private'}));
  });
  f.cli(['build']);
  f.cli(check);
  const template=f.read('dist/farm.html');
  const site=await f.start();
  const load=(name,options)=>fetch(site.url+name,{signal:AbortSignal.timeout(7000),...options});
  for(const path of ['farm.html','farm.html.br','farm.html.gz','farms/un.valid','farms/north/']){
    assert.equal((await load(path)).status,404,path);
  }
  assert.equal((await load('farms/north?lang=en&lang=zh')).status,400);
  assert.equal((await load('farms/north',{headers:{'Accept-Encoding':'identity;q=0, br'}})).status,406);
  assert.equal(calls.length,0);
  const res=await load('farms/north?lang=en%26us&secret=hidden',{headers:{Cookie:'ignored',Authorization:'ignored'}});
  assert.equal(res.status,200);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  assert.equal(res.headers.get('content-type'),'text/html; charset=utf-8');
  for(const key of ['set-cookie','content-encoding','etag']) assert.equal(res.headers.get(key),null);
  const text=await res.text();
  assert.equal(text.match(/茶 &amp; &lt;\/title&gt;&lt;strong&gt;Orchard&lt;\/strong&gt;/g)?.length,2);
  assert.match(text,/>false<\/dd>/);
  assert.match(text,/>0<\/dd>/);
  assert.doesNotMatch(text,/Farm details|Unknown|private|<script|<strong>/);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'/farms/north/detail.json?lang=en%26us');
  assert.equal(calls[0].headers.cookie,undefined);
  assert.equal(calls[0].headers.authorization,undefined);
  const head=await load('farms/north',{method:'HEAD'});
  assert.equal(head.headers.get('content-length'),String(Buffer.byteLength(text)));
  assert.equal(await head.text(),'');
  assert.equal(calls[1].method,'GET');
  name='Changed';
  assert.match(await (await load('farms/north')).text(),/>Changed<\/h1>/);
  await Promise.all(Array.from({length:8},async(_,i)=>{
    const body=await (await load('farms/item-'+i)).text();
    assert.ok(body.includes('>item-'+i+'</h1>'));
  }));
  for(const [id,status] of Object.entries({403:403,404:404,302:502,500:502,bad:502,big:502,array:502,missing:502,null:502})){
    const result=await load('farms/'+id);
    assert.equal(result.status,status,id);
    assert.doesNotMatch(await result.text(),/private|Farm details/);
    assert.match(result.headers.get('cache-control'),/no-store/);
  }
  const timedOut=await Promise.all(['slow','stalled'].map(id=>load('farms/'+id)));
  assert.deepEqual(timedOut.map(res=>res.status),[504,504]);
  assert.ok(!calls.some(c=>c.url==='/redirected'));
  assert.equal(f.read('dist/farm.html'),template);
  await site.stop();
  assert.doesNotMatch(site.log(),/secret|hidden|Changed|private|north/);
});

test('slow SSR work has a bounded queue and does not block static assets',network,async t=>{
  const f=fixture(t);
  const held=[];
  await upstream(t,f,(req,res)=>{held.push(res);});
  f.cli(['build']);
  const site=await f.start();
  const pending=Array.from({length:24},()=>fetch(site.url+'farms/slow').then(r=>r.status));
  for(let i=0; i<100 && held.length<8; ++i) await delay(10);
  assert.equal(held.length,8);
  assert.equal((await fetch(site.url,{signal:AbortSignal.timeout(1500)})).status,200);
  assert.equal(await Promise.race(pending),503);
  const reply=()=>{for(const res of held.splice(0))res.end(f.read('api/farms/north/detail.json'));};
  const cleanup=setInterval(reply,20);
  try {
    const statuses=await Promise.all(pending);
    assert.ok(statuses.includes(200));
    assert.ok(statuses.every(code=>code===200 || code===503));
  } finally {clearInterval(cleanup);}
});

test('shutdown drains an in-flight render and releases the port',network,async t=>{
  const f=fixture(t);
  let received;
  const started=new Promise(resolve=>{received=resolve;});
  await upstream(t,f,(_,res)=>received(res));
  f.cli(['build']);
  const site=await f.start();
  const response=fetch(site.url+'farms/north');
  const upstreamResponse=await started;
  const stopped=site.stop();
  await delay(50);
  upstreamResponse.end(f.read('api/farms/north/detail.json'));
  assert.match(await (await response).text(),/Willow &amp; Reed/);
  await stopped;
  const next=await f.start([],site.port);
  assert.equal((await fetch(next.url)).status,200);
});
