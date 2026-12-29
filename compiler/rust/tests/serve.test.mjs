import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
const page = 'src/pages/farm.nbhtml';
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

test('template previews survive packing, includes, repeated fields, Unicode and entities',t=>{
  const f=fixture(t);
  f.put(page,f.read(page).replace('<nb-link','<nb-include src="../intro.html"></nb-include>\n<nb-link'));
  f.put('src/intro.html','<p>茶 &amp; 🍐 @Model.literal {{nb:title}}</p>');
  for (const mode of ['readable','compact','minimal']) {
    const flags = ['--html-mode',mode,...mode==='minimal'?[]:['--no-max-compress']];
    if (mode==='readable') flags.push('--no-precompress');
    f.cli(['check',...flags]);
    f.cli(['build',...flags]);
    const m=f.json(manifest);
    if (mode==='readable') assert.ok(!m.brotli && !m.gzip);
    assert.equal(m.ssr.version,2);
    assert.equal(m.ssr.base,'/guide/');
    assert.deepEqual(Object.keys(m.ssr.templates),['farm.html']);
    const record=m.pages.find(p=>p.html==='farm.html');
    assert.equal(record.entry,'pages/farm.nbhtml');
    assert.deepEqual(record.dependencies,['intro.html','layouts/guide.nbhtml','pages/farm.nbhtml']);
    const html=f.read('dist/farm.html');
    assert.match(html,/<title>Farm details · Farm guide<\/title>/);
    assert.match(html,/<h1>Farm details<\/h1>/);
    assert.match(html,/茶 &amp; 🍐 @Model.literal Farm guide/);
    assert.match(html,/Contact farms@example.org/);
    assert.doesNotMatch(html,/__nb_ssr_|@if|@foreach|@Render|@Page|@section|@empty|No plots|Out of season|Current crop|---/);
    assert.equal(m.totals.js,0);
    assert.doesNotMatch(f.read(manifest),/FARM_API_ORIGIN|detail\.json|north-2/);
    assert.equal(f.cli(check),f.cli(check,null,true));
  }
  f.cli(['build','--no-manifest'],/manifest/);
  f.cli(['build','--base',''],/base/);
  f.cli(['compile',page],/nbhtml/);
  const last=f.read(manifest);
  f.put('src/pages/farm.html','<p>collision</p>');
  f.cli(['build'],/target farm.html/);
  assert.equal(f.read(manifest),last);
  rmSync(f.path(page));
  f.put('src/pages/farm.html','<p data-nb-ssr="x">@Model.name</p>');
  f.cli(['build']);
  assert.ok(!('ssr' in f.json(manifest)));
  assert.match(f.read('dist/farm.html'),/@Model.name/);
  f.cli(check,/SSR metadata/);
  f.cli(['build','--no-manifest']);
  assert.equal(existsSync(f.path(manifest)),false);
  f.cli(check,/build --manifest/);
});

const document = body=>'<!doctype html><html><head><title>Guide</title></head><body>\n'+body+'\n</body></html>';
test('Front Matter, sections, comments, literal contexts and plain layout slots',t=>{
  const f=fixture(t);
  const source='\ufeff---\r\ntitle: "Tea & @Model.x"\r\nlang: en\r\n---\r\n'+document(
    '<p>@Page.title @@ &#64;Model.x a@b.org @*<script>ignored</script>*@</p>\n'+
    '<!-- @Model.comment --><pre>@Model.pre</pre><code>@Model.code</code>'+
    '<textarea>@Model.text</textarea><template><p>@Model.literal</p></template>'+
    '<style>@media print {p{display:block}}</style><script>const s="@Model.raw"</script>'+
    '<svg><text>@Model.svg</text></svg>\n---\n<p>@(Model.n ?? 0)ha</p>');
  f.put(page,source);
  f.cli(['build','--no-max-compress']);
  let html=f.read('dist/farm.html');
  for(const s of ['Tea &amp; @Model.x @ @Model.x a@b.org','@Model.pre','@Model.code','@Model.text',
    '@Model.literal','@media','@Model.raw','@Model.svg','---','0ha']) assert.ok(html.includes(s),s);
  assert.doesNotMatch(html,/ignored/);
  f.put('src/layouts/base.html',document('<p>No outlet</p>'));
  f.put(page,'---\nlayout: ../layouts/base.html\n---\n');
  f.cli(['check'],/default slot/);
  f.put('src/layouts/base.html',document('<h1>{{nb:title}}</h1><nb-slot></nb-slot><nb-slot name="end"></nb-slot>'));
  f.put(page,'---\nlayout: ../layouts/base.html\ntitle: "Cafe"\n---\n<p>@Page.title</p>\n@section end {\n<span>Footer</span>\n}');
  f.cli(['build']);
  html=f.read('dist/farm.html');
  assert.match(html,/<h1>Cafe<\/h1><p>Cafe<\/p>\s*<span>Footer/);
  f.put('src/pages/index.html','<a href="./farm.nbhtml">Preview</a>');
  f.cli(['build']);
  assert.match(f.read('dist/index.html'),/\/guide\/farm\.html/);
  assert.equal(existsSync(f.path('dist/farm.nbhtml')),false);
  f.put('src/pages/index.html','<img src="../layouts/guide.nbhtml" alt="">');
  f.cli(['build'],/cannot be published as a resource/);
});

test('check reports original files and rejects invalid headers, directives and unsafe contexts',t=>{
  const f=fixture(t);
  const good=f.read(page);
  for(const head of ['title: a\ntitle: b','title: 7','title: 0x1a','title: 0o17','lang: false','title: null','title: [a]',
    'layout: &x foo','title: !!str x','title: *other','<<: {title: a}','route: /private',
    'title: {a: b}','title: ""','- title: a']) {
    f.put(page,'---\n'+head+'\n---\n'+document('<p>@Model.name</p>'));
    f.cli(['check'],/farm\.nbhtml:\d+:\d+.*NB6001/);
  }
  for (const body of [
    '<p>@Model.name.trim()</p>', '<p>@Model.x[0]</p>', '<p>@(Model.age + 1)</p>', '<p>@{code}</p>',
    '<p>@(Model.name ?? {})</p>', '<p>@Page.missing</p>', '<p>@unknown</p>', '<p>@*comment</p>',
    '<a href="@Model.link">X</a>', '<p class="@(Model.x)">X</p>', '<nb-card title="@Model.name"></nb-card>',
    '<p data-nb-ssr="name">Old</p>', '<div>@Model.x</div>', '<@Model.tag>bad</@Model.tag>',
    '@if (Model.x) {\n<p>Hello</p>', '@if (Model.x) {\n<p>bad\n}\n</p>',
    '@if (Model.x) {\n<script>1</script>\n}', '@if (Model.x) {\n<nb-tooltip text="Hi">Hi</nb-tooltip>\n}',
    '@foreach (var x in Model.items) {\n<li id="a">X</li>\n}',
    '@foreach (var x in Model.items) {\n<p>@x</p>\n} @empty {\n<p>@x</p>\n}',
    '@foreach (var x in Model.items) {\n@foreach (var x in x.items) {\n}\n}',
    '@foreach (var Model in Model.items) {\n}', '@foreach (var x in Model.items) {\n}\n<p>@x</p>',
    '@if (Model.ok) {\n} @empty {\n}', '@if (Model.ok) {\n} else {\n} else {\n}',
    '<label for="x">X</label>\n@if (Model.ok) {\n<input id="x">\n}',
    '@if (Model.ok) {\n'.repeat(33)+'}\n'.repeat(33),
    '@section foot {\n<p>X</p>\n}', '<p>__nb_ssr_0__</p>'
  ]) {
    f.put(page,document(body));
    f.cli(['check'],/farm\.nbhtml:\d+:\d+.*error NB/);
  }
  f.put(page,'---\ntitle: foo');
  f.cli(['check'],/Unclosed YAML/);
  f.put(page,'---\ntitle: Hi\n---\n'+document('<p>🍐 @unknown</p>'));
  f.cli(['check'],/farm\.nbhtml:5:7 .*out-of-scope/);
  f.put(page,good.replace('../layouts/guide.nbhtml','../../outside.nbhtml'));
  f.cli(['check'],/inside src/);
  f.put(page,good.replace('footer {','missing {'));
  f.cli(['check'],/Unused slot/);
  f.put(page,good);
  for(const bad of ['before @RenderBody()','@RenderBody() after','@RenderBody()@RenderBody()','@RenderSection("footer")','@RenderBody()@RenderSection("footer")@RenderSection("footer")']){
    f.put('src/layouts/guide.nbhtml',document(bad));
    f.cli(['check'],/guide\.nbhtml:.*error NB/);
  }
  f.put('src/layouts/guide.nbhtml',document('<main>@RenderBody()</main><p>@unknown</p><footer>@RenderSection("footer")</footer>'));
  f.cli(['check'],/guide\.nbhtml:2:30 .*out-of-scope/);
});

test('serve validates commands, deployment settings, manifest, variants and compiled templates offline',t=>{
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
    c=>c.ssr={version:1,base:'/guide/',pages:{'farm.html':[{field:'name',start:0,end:1}]}},
    c=>c.ssr.version++,c=>c.ssr.base='',c=>c.ssr.templates['farm.html'].ops[0].path=['Model','other'],
    c=>c.ssr.templates['farm.html'].html+='stale',c=>delete c.ssr.templates['farm.html'],
    c=>c.ssr.templates['index.html']=c.ssr.templates['farm.html'],c=>delete c.ssr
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

test('SSR maps an index explicitly, checks every template and bounds escaped HTML',network,async t=>{
  const f=fixture(t);
  const cfg=f.json(ssr[1]);
  renameSync(f.path('src/pages/index.html'),f.path('src/pages/index.nbhtml'));
  f.put('src/pages/index.nbhtml','<!doctype html><title>@Model.name</title><p>@Model.name</p>');
  f.cli(['build','--base','/']);
  const flags=[...ssr,'--base','/'];
  const validate=['serve','--check',...flags];
  f.cli(validate,/Missing SSR route/);
  const m=f.json(manifest);
  const broken=structuredClone(m);
  delete broken.ssr.templates['index.html'];
  f.put(manifest,broken);
  f.cli(validate,/SSR template/);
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
    const farm={name:id==='north'?name:id,inSeason:true,crop:false,plots:[{name:'East',hectares:0}]};
    if (id==='missing') delete farm.plots;
    if (id==='array') farm.crop=[];
    if (id==='null') farm.plots[0].name=null;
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
  assert.match(text,/Current crop is false\./);
  assert.match(text,/East · 0 ha<\/li>/);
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

test('nested controls, strict comparisons, null fallbacks, tables and iteration budget',network,async t=>{
  const f=fixture(t);
  f.put(page,document([
    '<p>@(Model.absent.value ?? "Tea & <B>)") @(Model.zero ?? 3) @(Model.flag ?? true) [@(Model.text ?? "x")]</p>',
    '@if (Model.kind == null) {','<p>Missing</p>',
    '} else if (Model.kind == "skip") {', '<p>@Model.unselected</p>',
    '} else if (Model.kind != null) {','<p>Known</p>','} else {','<p>@Model.unselected</p>','}',
    '@if (!Model.flag) {','<span>Off</span>','}',
    '<table><tbody>',
    '@foreach (var row in Model.rows) {',
    '@if (row.n == 0) {','<tr><td>@row.key</td><td>',
    '@foreach (var item in row.items) {','<span>@row.key=@(item)ha</span>','} @empty {','<span>None</span>','}',
    '</td></tr>','} else {','<tr><td>@row.n</td></tr>','}',
    '} @empty {','<tr><td>Empty</td></tr>','}',
    '</tbody></table>',
    '@foreach (var group in Model.groups) {','@foreach (var value in group) {','}','}'
  ].join('\n')));
  const model={zero:0,flag:false,text:'',kind:'known',rows:[{key:'A',n:0,items:[0,4]},{key:'B',n:0,items:[]},{n:1}],groups:[]};
  let record=model;
  await upstream(t,f,(_,res)=>res.end(JSON.stringify(record)));
  f.cli(['build']);
  const site=await f.start();
  const load=()=>fetch(site.url+'farms/a');
  const full=await (await load()).text();
  assert.match(full,/Tea &amp; &lt;B&gt;\) 0 false \[\]/);
  assert.match(full,/<p>Known<\/p>\s*<span>Off<\/span>/);
  assert.match(full,/<td>A<\/td><td>\s*<span>A=0ha<\/span>\s*<span>A=4ha<\/span>/);
  assert.match(full,/<td>B<\/td><td>\s*<span>None<\/span>/);
  assert.match(full,/<td>1<\/td>/);
  assert.doesNotMatch(full,/__nb_ssr_|@Model|@row|@foreach|Empty|Missing/);
  record={...model,kind:null,rows:[],groups:[Array(9999).fill(0)]};
  const empty=await (await load()).text();
  assert.match(empty,/<td>Empty<\/td>/);
  assert.match(empty,/<p>Missing<\/p>/);
  for (record of [null,[],{...model,rows:null},{...model,kind:'skip'},{...model,kind:1},
    {...model,flag:'false'},{...model,rows:[{n:'0'}]},{...model,absent:0},
    {...model,groups:[Array(5000).fill(0),Array(5000).fill(1)]}]) {
    assert.equal((await load()).status,502);
  }
});

test('release validation checks scope, every arm and the exact preview independently of its checksum',t=>{
  const f=fixture(t);
  f.cli(['build']);
  const original=f.json(manifest);
  for(const change of [
    p=>p.html=p.html.replace('Out of season','<script>bad()</script>'),
    p=>p.html=p.html.replace('<li>__nb_ssr_6__','<li title="__nb_ssr_6__">'),
    p=>p.html=p.html.replace('Farm guide','Changed'),
    p=>p.ops[6].path=['other','x'],
    p=>p.ops[8].op='else',
    p=>p.ops.pop(),
  ]){
    const broken=structuredClone(original);
    const plan=broken.ssr.templates['farm.html'];
    change(plan);
    plan.hash=createHash('sha256').update(JSON.stringify([plan.html,plan.ops])).digest('hex');
    f.put(manifest,broken);
    f.cli(check,/NB6003|Stale SSR preview/);
  }
});

test('SSG and SSR bind whole native labels and validate the final attribute context',network,async t=>{
  const f=fixture(t);
  const body=document([
    '<h1 title = "@Model.name" aria-label=\'@(Model.label ?? "Overview")\'>@Model.name</h1>',
    '@foreach (var row in Model.rows) {',
    '<p title="@row.name">@row.name</p>',
    '}'
  ].join('\n'));
  const model={name:'A " \'<&> 茶',rows:[{name:'East'},{name:'West'}]};
  f.put(page,body);
  f.put('src/pages/local.nbhtml','---\nrender: ssg\nmodel: ../local.json\n---\n'+body);
  f.put('src/local.json',model);
  await upstream(t,f,(_,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(model));});
  for(const mode of ['readable','compact','minimal']){
    f.cli(['build','--html-mode',mode]);
    f.cli(check);
    assert.match(f.read('dist/local.html'),/title="A &quot; &#39;&lt;&amp;&gt; 茶" aria-label="Overview"/);
    assert.match(f.read('dist/farm.html'),/title="" aria-label="Overview"/);
  }
  const site=await f.start();
  const response=await fetch(site.url+'farms/east');
  assert.equal(response.status,200);
  const html=await response.text();
  assert.equal(html,f.read('dist/local.html'));
  assert.match(html,/<p title="East">East<\/p>\s*<p title="West">West<\/p>/);
  const broken=f.json(manifest);
  const plan=broken.ssr.templates['farm.html'];
  plan.html=plan.html.replace('aria-label=','onclick=');
  plan.hash=createHash('sha256').update(JSON.stringify([plan.html,plan.ops])).digest('hex');
  f.put(manifest,broken);
  f.cli(check,/NB6003/);
  for (const attr of ['title=@Model.name','title="Hi @Model.name"','title="@Model.name!"','onclick="@Model.name"','style="@Model.name"','data-x="@Model.name"']) {
    f.put(page,document('<p '+attr+'>Label</p>'));
    f.cli(['check'],/farm.nbhtml:2:\d+ error NB6002/);
  }
});

test('page modes coexist under a base and error pages preserve HTTP status',network,async t=>{
  const f=fixture(t);
  f.put('src/pages/list.nbhtml','---\nrender: ssg\nmodel: ../list.json\n---\n'+document(
    '<h1>@Model.name</h1><a href="./client.nbhtml?q=1#now">Next</a>'));
  f.put('src/list.json',{name:'Local & static',unused:'never publish this value'});
  f.put('src/pages/client.nbhtml','---\nrender: csr\ntitle: Browser\n---\n'+document(
    '<h1>@Page.title</h1><script type="module" src="../client.ts"></script>'));
  f.put('src/client.ts','const value: string="Ready"; document.title=value;');
  mkdirSync(f.path('src/pages/errors'));
  f.put('src/pages/errors/404.html',document('<h1>Missing guide</h1>'));
  f.put('src/pages/errors/502.html',document('<h1>Guide unavailable</h1>'));
  f.cli(['build']);
  const m=f.json(manifest);
  assert.deepEqual(Object.keys(m.ssr.templates),['farm.html']);
  assert.equal(m.pages.find(p=>p.html==='client.html').render,'csr');
  assert.doesNotMatch(f.read(manifest),/never publish this value/);
  assert(!existsSync(f.path('dist/list.json')));
  await upstream(t,f,(_,res)=>{res.statusCode=500;res.end();});
  const site=await f.start();
  const get = path=>fetch(site.url+path);
  assert.match(await (await get('list.html')).text(),/Local &amp; static.*\/guide\/client.html\?q=1#now/);
  assert.match(await (await get('client.html')).text(),/\/guide\/client.js/);
  assert.match(await (await get('client.js')).text(),/Ready/);
  for(const [path,status,title] of [['a/b',404,'Missing guide'],['farms/north',502,'Guide unavailable']]) {
    const res=await get(path);
    assert.equal(res.status,status);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.ok((await res.text()).includes(title));
  }
});

test('SSG and CSR can build without SSR settings and validate their boundaries',t=>{
  const f=fixture(t);
  f.put('netbaui.config.json',{});
  const put=(header,body='<h1>Ready</h1>')=>f.put(page,'---\n'+header+'\n---\n'+document(body));
  put('render: ssg');
  f.cli(['build']);
  assert(!existsSync(f.path(manifest)));
  assert.doesNotMatch(f.read('dist/farm.html'),/<script/);
  for(const header of ['render: unknown','render: ssg\nrender: ssr','render: csr','render: ssr\nmodel: a.json',
    'render: ssg\nmodel: ../../../outside.json','render: ssg\nmodel: /private.json','render: ssg\nmodel: ../bad.js']) {
    put(header);
    f.cli(['check'],/NB(6001|2003)/);
  }
  put('render: csr','<h1>@Model.name</h1>');
  f.cli(['check'],/NB6002/);
  put('render: ssg\nmodel: ../data.json','<p>@Model.name</p>');
  for(const item of ['[1]', '{', '{}']) {
    f.put('src/data.json',item);
    f.cli(['check'],/NB6004/);
  }
  if(process.platform!=='win32'){
    rmSync(f.path('src/data.json'));
    symlinkSync(f.path('netbaui.config.json'),f.path('src/data.json'));
    f.cli(['check'],/NB2003/);
  }
});

test('release validates private SSR settings before installing any files',t=>{
  const f=fixture(t);
  f.cli(['release','v1','--ssr','missing.json'],/ssr|No such file/i);
  assert.ok(!existsSync(f.path('v1')));
  assert.match(f.cli(['release','v1',...ssr]),/Verified release/);
  assert.match(f.cli(['preview','--check','--out-dir','v1',...ssr]),/guide/);
  assert.ok(!existsSync(f.path('v1/netbaui.ssr.json')));
  assert.ok(!existsSync(f.path('dist')));
  assert.doesNotMatch(f.read('v1/netbaui-manifest.json'),/FARM_API_ORIGIN|detail\.json/);
});

test('explicit SSR verification detects static links to hidden previews before installation',t=>{
  const f=fixture(t);
  f.put('src/pages/index.html','<a href="./farm.nbhtml?lang=en#zone">Today</a>');
  f.cli(['build']);
  f.cli(['preview','--check']);
  f.cli(check,/NB7008 pages\/index\.html links to hidden SSR preview \/guide\/farm\.html/);
  f.cli(['release','broken',...ssr],/NB7008/);
  assert(!existsSync(f.path('broken')));
  const config=f.json('netbaui.ssr.json');
  config.routes.push({path:'/farm.html',page:'farm.html',get:'/farms/current'});
  f.put('netbaui.ssr.json',config);
  f.cli(['preview',...ssr,'--check']);
  f.cli(['release','ok',...ssr]);
  assert(existsSync(f.path('ok/farm.html')));
});

test('static deployment plans verify owned files, omit private plans and never require SSH for --check',t=>{
  const f=fixture(t);
  const args=['deploy','user@web:/srv/static','--out-dir','site','--check','--json'];
  f.cli(['release','site']);
  f.put('site/private.txt','not in the publication');
  const plan=JSON.parse(f.cli(args));
  assert.equal(plan.activated,false);
  const {files,brotli=[],gzip=[]}=f.json('site/netbaui-manifest.json');
  assert.deepEqual(plan.files,[...files,...brotli,...gzip].map(f=>f.path).sort());
  assert.match(plan.release,/^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(f.cli(args)).release,plan.release);
  for (const target of ['-t:/srv','host:/','host:/srv/../etc','host:/srv/a b','user@host:/home;pwd']) {
    f.cli(['deploy','--check','--',target],/deployment target/);
  }
  f.cli(['rollback','host:/srv/site','unknown'],/release ID/);
  f.put('site/index.html','modified');
  f.cli(args,/mismatch/);
});

test('Linux static activation verifies releases before switching and leaves foreign files alone',
  {skip:process.platform!=='linux' && 'requires Linux deployment tools'},t=>{
    const rootDir=realpathSync(mkdtempSync(join(tmpdir(),'nb-activate-')));
    t.after(()=>rmSync(rootDir,{recursive:true,force:true}));
    const site=join(rootDir,'site');
    const page=join(site,'current/index.html');
    mkdirSync(site);
    mkdirSync(join(rootDir,'public'));
    const sha=data=>createHash('sha256').update(data).digest('hex');
    function make(body) {
      const sums=sha(body)+'  public/index.html\n';
      writeFileSync(join(rootDir,'sums'),sums);
      writeFileSync(join(rootDir,'public/index.html'),body);
      const tar=spawnSync('tar',['-cf','-','sums','public'],{cwd:rootDir});
      assert.equal(tar.status,0);
      return {id:sha(sums),archive:tar.stdout};
    }
    function activate({id,archive},error) {
      const r=spawnSync('sh',[join(root,'compiler/rust/src/serve/deploy.sh'),site,id,archive?'install':'rollback'],
        {encoding:'utf8',input:archive,timeout:10000});
      if (error) {
        assert.notEqual(r.status,0);
        assert.match(r.stderr,error);
      } else assert.equal(r.status,0,r.stderr);
      return r.stdout.trim();
    }
    const first=make('First');
    const second=make('Second');
    const owner=join(site,'mine');
    writeFileSync(owner,'keep');
    activate(first,/empty directory/);
    assert.equal(readFileSync(owner,'utf8'),'keep');
    renameSync(owner,join(rootDir,'mine'));
    assert.equal(activate(first),'');
    assert.equal(activate(second),first.id);
    assert.equal(readFileSync(page,'utf8'),'Second');
    assert.equal(activate({id:first.id}),second.id);
    assert.equal(readFileSync(page,'utf8'),'First');
    writeFileSync(join(site,'.netbaui-releases',second.id,'public/index.html'),'changed');
    activate({id:second.id},/Release contents differ/);
    assert.equal(readFileSync(page,'utf8'),'First');
  });
