// Exercise production decisions through the standalone CLI with no tools on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';
import { project } from '../../src/index.mjs';
import { binary, root } from '../../src/native.mjs';

// The legacy mode permits edited component files for SDK optimization tests.
function customCompiler(cwd) {
  const path=join(cwd,process.platform==='win32'?'netbaui-rs.exe':'netbaui-rs');
  if (!existsSync(path)) cpSync(binary,path);
  return path;
}

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(),'netbaui-packing-')));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const put = (name,data)=>{
    const file=join(cwd,name);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,data);
  };
  const path = name=>join(cwd,'dist',name);
  const read = name=>readFileSync(path(name),'utf8');
  const config = settings=>put('netbaui.config.json',JSON.stringify(settings));
  const run = (args,error)=>{
    const result=spawnSync(binary,[...args,'--ui-root',root],{
      cwd,encoding:'utf8',env:{...process.env,PATH:''},timeout:15000,killSignal:'SIGKILL'
    });
    assert.equal(result.status,error ? 1 : 0,args.join(' ')+'\n'+(result.error || result.stderr));
    if (error) assert.match(result.stderr,error);
    return result.stdout;
  };
  const build = (...flags)=>{
    run(['build','--manifest',...flags]);
    return JSON.parse(read('netbaui-manifest.json'));
  };
  put('package.json','{"type":"module"}');
  return {cwd,config,run,build,path,read,src:(name,data)=>put('src/'+name,data)};
}

test('production defaults equal the maximum preset unless a preset is explicitly configured',t=>{
  const f=fixture(t);
  f.src('pages/index.html','<nb-button>Save</nb-button>');
  f.run(['check']);
  assert.match(f.run(['analyze']),/Brotli:.*\nGzip:/);
  assert.ok(!existsSync(f.path('')));
  const production=f.build();
  assert.ok(production.brotli.length && production.gzip.length);
  assert.equal(production.totals.js,0);
  assert.deepEqual(f.build('--max-compress'),production);
  const dev=f.build('--no-max-compress');
  assert.equal(dev.brotli,undefined);
  assert.equal(dev.gzip,undefined);
  assert.ok(dev.totals.css>production.totals.css);
  assert.match(f.read('index.html'),/class="nb-button"/);
  assert.deepEqual(f.build('--no-optimize'),dev);
  for (const settings of [{optimize:false},{maxCompress:false}]) {
    f.config(settings);
    assert.deepEqual(f.build(),dev);
    assert.deepEqual(f.build('--max-compress'),production);
  }
  f.config({optimize:true});
  const optimized=f.build();
  assert.equal(optimized.brotli,undefined);
  assert.ok(optimized.files.some(file=>file.path.endsWith('.min.css')));
  f.config({precompress:false});
  const {brotli,gzip,...plain}=production;
  assert.deepEqual(f.build(),plain);
  assert.deepEqual(f.build('--precompress'),production);
});

for (const mode of ['shared','modules']) test('TypeScript '+mode+' drops type-only edges and loads lazy modules once',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../js/app.ts"></script>');
  f.src('js/app.ts',`
    import type { Label } from "./missing.ts";
    import { events, label as text } from "./state.mts";
    export { events };
    export const label: Label = text;
    export const load = async () => (await import("./lazy.ts")).count;
  `);
  f.src('js/state.mts',`
    export const events: string[] = ["initial"];
    export const label: string = "Ready";
    export const unused = "UNREACHABLE_LITERAL";
  `);
  f.src('js/lazy.ts',`
    import { events } from "./state.mts";
    events.push("lazy");
    export const count: number = events.length;
  `);
  const m=f.build('--js-mode',mode,'--no-precompress');
  assert.match(f.read('index.html'),/js\/app\.js/);
  assert.ok(m.files.every(file=>!file.path.endsWith('.ts') && !file.path.endsWith('.mts')));
  const scripts=m.files.filter(file=>file.path.endsWith('.js')).map(file=>f.read(file.path)).join('\n');
  assert.doesNotMatch(scripts,/missing\.ts|\.m?ts["']/);
  if (mode==='shared') assert.doesNotMatch(scripts,/UNREACHABLE_LITERAL/);
  const app=await import(pathToFileURL(f.path('js/app.js')));
  assert.equal(app.label,'Ready');
  assert.deepEqual(app.events,['initial']);
  assert.equal(await app.load(),2);
  assert.equal(await app.load(),2);
  assert.deepEqual(app.events,['initial','lazy']);
});

test('independent entry chunks preserve shared state, lazy imports and deterministic URLs',async t=>{
  const f=fixture(t);
  f.src('js/state.js','export const events=[]; export function log(value){events.push(value)}');
  f.src('js/lazy.js','import {log} from "./state.js"; log("lazy"); export const value=42;');
  for (const entry of ['left','right']) {
    f.src('pages/'+entry+'.html','<script type="module" src="../js/'+entry+'.js"></script>');
    f.src('js/'+entry+'.js',[
      'import {events,log} from "./state.js";',
      'export {events};',
      ...Array.from({length:10},(_,i)=>`log("${entry}-${i}");`),
      'export const load=()=>import("./lazy.js");'
    ].join('\n'));
  }
  const built=f.build('--no-precompress');
  assert.deepEqual(f.build('--no-precompress'),built);
  assert.ok(built.files.some(file=>file.path.startsWith('_netba/c/')));
  const left=await import(pathToFileURL(f.path('js/left.js')));
  const right=await import(pathToFileURL(f.path('js/right.js')));
  assert.equal(left.events,right.events);
  assert.deepEqual(left.events,['left','right'].flatMap(entry=>Array.from({length:10},(_,i)=>entry+'-'+i)));
  assert.equal((await right.load()).value,42);
  assert.equal(await left.load(),await right.load());
  assert.deepEqual(left.events.slice(20),['lazy']);
});

test('TypeScript and JavaScript entries cannot claim the same output',t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../app.ts"></script><script type="module" src="../app.js"></script>');
  f.src('app.ts','export const version: number = 1;');
  f.src('app.js','export const version = 2;');
  f.run(['build'],/NB5001.*app\.js/);
  assert.ok(!existsSync(f.path('app.js')));
});

test('mixed sites split a cheaper static sheet unless the caller explicitly shares CSS',t=>{
  const f=fixture(t);
  f.src('pages/static.html','<nb-button variant="primary">Send</nb-button>');
  f.src('pages/dynamic.html','<script type="module" src="../app.js"></script>');
  f.src('app.js','export const value=1;');
  const sheet=(m,page)=>Object.keys(m.pages.find(p=>p.html===page).assets).find(name=>name.endsWith('.css'));
  const auto=f.build();
  const small=sheet(auto,'static.html'), full=sheet(auto,'dynamic.html');
  assert.notEqual(small,full);
  assert.ok(f.read('static.html').includes(small));
  assert.match(f.read(small),/\.nb-button-primary/);
  assert.doesNotMatch(f.read(small),/\.nb-button-danger/);
  assert.match(f.read(full),/\.nb-button-danger/);
  for (const [files,ext] of [[auto.brotli,'.br'],[auto.gzip,'.gz']]) {
    const size=name=>files.find(file=>file.path===name+ext).bytes;
    assert.ok(2*size(small)<size(full));
  }
  const shared=f.build('--css-mode','shared');
  assert.equal(sheet(shared,'static.html'),full);
  assert.equal(sheet(shared,'dynamic.html'),full);
  assert.ok(!existsSync(f.path(small)));
  assert.ok(!existsSync(f.path(small+'.br')));
  assert.ok(!existsSync(f.path(small+'.gz')));
});

// Valid single-pixel grayscale PNGs with different pixel values.
const black=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
const white=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==','base64');

test('editing the canonical image restores the original URL on an otherwise cached page',async t=>{
  const f=fixture(t);
  f.src('a.png',black);
  f.src('copy.png',black);
  f.src('pages/first.html','<img src="../a.png" alt="First">');
  f.src('pages/second.html','<img src="../copy.png" alt="Second">');
  const app=project({cwd:f.cwd,maxCompress:true,precompress:false,manifest:true});
  t.after(()=>app.dispose());
  const initial=(await app.build()).manifest;
  assert.equal(initial.totals.other,black.length);
  assert.ok(!existsSync(f.path('copy.png')));
  assert.match(f.read('second.html'),/a\.png/);
  for (const pixel of [white,black]) {
    f.src('a.png',pixel);
    const {manifest,rebuilt}=await app.build({changes:['a.png']});
    assert.deepEqual(rebuilt,['pages/first.html']);
    assert.deepEqual(readFileSync(f.path('a.png')),pixel);
    assert.equal(existsSync(f.path('copy.png')),pixel===white);
    assert.match(f.read('second.html'),pixel===white ? /copy\.png/ : /a\.png/);
    f.run(['build','--no-precompress','--manifest','--out-dir','clean']);
    assert.deepEqual(manifest,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
    if (pixel===black) assert.deepEqual(manifest,initial);
  }
});

test('data URLs require explicit permission and leave responsive or URL-sensitive images intact',t=>{
  const f=fixture(t);
  f.src('pixel.png',black);
  const image='<img src="../pixel.png" alt="Sample">';
  f.src('pages/index.html',image);
  const original=f.build('--no-precompress');
  assert.equal(original.totals.other,black.length);
  assert.doesNotMatch(f.read('index.html'),/data:/);
  f.config({inlineAssets:true});
  const inlined=f.build('--no-precompress');
  assert.equal(inlined.totals.other,0);
  assert.ok(!existsSync(f.path('pixel.png')));
  assert.ok(f.read('index.html').includes('data:image/png;base64,'+black.toString('base64')));
  for (const sensitive of [
    image.replace('alt=', 'srcset="../pixel.png 1x" alt='),
    image.replace('pixel.png','pixel.png?v=1'),
    image+'<a href="../pixel.png" download>Download</a>',
    image+'<script>document.title = "Dynamic"</script>'
  ]) {
    f.src('pages/index.html',sensitive);
    assert.equal(f.build('--no-precompress').totals.other,black.length);
    assert.doesNotMatch(f.read('index.html'),/data:image/);
    assert.deepEqual(readFileSync(f.path('pixel.png')),black);
  }
  f.src('pages/index.html',image);
  f.config({inlineAssets:false});
  assert.deepEqual(f.build('--no-precompress'),original);
});

test('opposite dependency orders survive sharing across entries and nested re-exports',async t=>{
  const f=fixture(t);
  f.src('state.js','export const events=[];');
  for (const id of ['a','b','c']) {
    f.src(id+'.js','import {events} from "./state.js"; events.push("'+id+'"); export {events};');
  }
  for (const [name,first,last] of [['left','a','c'],['right','c','a']]) {
    f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
    f.src(name+'-pair.js','import "./'+first+'.js"; export {events} from "./b.js";');
    f.src(name+'.js','export {events} from "./'+name+'-pair.js"; import "./'+last+'.js";');
  }
  for (const [first,second,order] of [['left','right',['a','b','c']],['right','left',['c','b','a']]]) {
    // Fresh output paths give each navigation order a fresh ESM cache.
    f.run(['build','--no-precompress','--out-dir',first]);
    const load=name=>import(pathToFileURL(join(f.cwd,first,name+'.js')));
    const start=await load(first);
    assert.deepEqual(start.events,order);
    const next=await load(second);
    assert.equal(next.events,start.events);
    assert.deepEqual(next.events,order);
  }
});

test('top-level await preserves sibling evaluation order and blocks the parent',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../main.js"></script>');
  f.src('events.js','export const events=[];');
  f.src('async.js','import {events} from "./events.js"; events.push("begin"); await 0; events.push("end");');
  f.src('sync.js','import {events} from "./events.js"; events.push("sibling");');
  f.src('main.js','import "./async.js"; import "./sync.js"; import {events} from "./events.js"; events.push("parent"); export {events};');
  f.build('--no-precompress');
  const entry=await import(pathToFileURL(f.path('main.js')));
  assert.deepEqual(entry.events,['begin','sibling','end','parent']);
});

test('writes to read-only imports throw while exporter updates stay live',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../main.js"></script>');
  f.src('counter.js','export let count=0; export function increment(){ count++; }');
  f.src('main.js',`
    import {count,increment} from "./counter.js";
    export {count,increment};
    export function overwrite(){ count=6; }
    export function update(){ count++; }
  `);
  f.build('--no-precompress');
  const entry=await import(pathToFileURL(f.path('main.js')));
  entry.increment();
  assert.equal(entry.count,1);
  assert.throws(()=>entry.overwrite(),TypeError);
  assert.throws(()=>entry.update(),TypeError);
  assert.equal(entry.count,1);
});

test('adjacent imports share private live bindings without changing public namespaces',async t=>{
  const f=fixture(t);
  const page=name=>f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
  f.src('state.js','export let count=0; export function bump(){ count++ }');
  f.src('view.js','import {count} from "./state.js"; export function read(){return count}');
  for (const entry of ['one','two']) {
    page(entry);
    f.src(entry+'.js',`
      import {bump as increment, count} from "./state.js";
      import {read as current} from "./view.js";
      export {increment, count as ticks, current};
    `);
  }
  page('audit');
  f.src('audit.js','export {count} from "./state.js";');
  const m=f.build('--no-precompress');
  const chunks=m.files.filter(file=>file.path.startsWith('_netba/c/'));
  assert.equal(chunks.length,2);
  for (const name of ['one','two']) {
    assert.equal(f.read(name+'.js').match(/_netba\/c\//g).length,1);
  }
  const load=name=>import(pathToFileURL(f.path(name+'.js')));
  const [one,two,audit]=await Promise.all(['one','two','audit'].map(load));
  assert.deepEqual(Object.keys(one),['current','increment','ticks']);
  assert.equal(one.current,two.current);
  one.increment();
  assert.deepEqual([two.ticks,two.current(),audit.count],[1,1,1]);
  two.increment();
  assert.equal(one.ticks,2);
  // Exposing the intermediary as an entry must hide the forwarded bindings.
  page('view');
  f.build('--no-precompress');
  assert.deepEqual(Object.keys(await load('view')),['read']);
  assert.match(f.read('one.js'),/view\.js/);
});

test('forwarding cannot move initialization past an earlier dependency of the intermediary',async t=>{
  const f=fixture(t);
  f.src('log.js','export const log=[];');
  f.src('state.js','import {log} from "./log.js"; log.push("state"); export {log}');
  f.src('init.js','import {log} from "./log.js"; log.push("init");');
  f.src('view.js','import "./init.js"; import {log} from "./state.js"; export const start=log.slice();');
  for (const name of ['one','two','observer','setup']) {
    f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
  }
  f.src('observer.js','export {log} from "./state.js";');
  f.src('setup.js','import "./init.js";');
  for (const name of ['one','two']) {
    f.src(name+'.js','import {log} from "./state.js"; import {start} from "./view.js"; export {log,start};');
  }
  f.build('--no-precompress');
  const one=await import(pathToFileURL(f.path('one.js')));
  assert.deepEqual(one.start,['state','init']);
  assert.deepEqual(one.log,one.start);
});

test('example site stays within the measured transfer budgets with no JS on static pages',t=>{
  const f=fixture(t);
  cpSync(join(root,'compiler/examples/src'),join(f.cwd,'src'),{recursive:true});
  const manifest=f.build();
  const wire=new Map(manifest.files.map(file=>[file.path,file.bytes]));
  for (const file of manifest.brotli) wire.set(file.path.slice(0,-3),file.bytes);
  const sum=paths=>[...paths].reduce((n,path)=>n+wire.get(path),0);
  const visit=route=>{
    const page=manifest.pages.find(p=>p.html===route);
    return [page.html,...Object.keys(page.assets)];
  };
  // All example imports are eager. The Chromium benchmark also checks this
  // budget with an HTTP cache and verifies the second traversal.
  const agri=new Set();
  const tour=()=>{
    const steps=[];
    for (const name of ['index','farms','devices','farm','settings']) {
      const files=visit('agri/'+name+'.html');
      const misses=files.filter(path=>path.endsWith('.html') || !agri.has(path));
      steps.push(sum(misses));
      for (const path of files) agri.add(path);
    }
    return steps;
  };
  const first=tour();
  // Keep the first two gains at 107443d and beat the earlier warm tail.
  for (const [i,limit] of [14105,12652,906,1226,7013].entries()) {
    assert.ok(first[i]<=limit,'Agri step '+i+': '+first[i]);
  }
  assert.ok(sum(wire.keys())<=46501,'whole site: '+sum(wire.keys()));
  assert.ok(sum(agri)<=35938,'Agri: '+sum(agri));
  assert.ok(agri.size<=27);
  assert.ok(tour().reduce((n,bytes)=>n+bytes,0)<=3428);
  assert.ok(sum(visit('index.html'))<=2597);
  assert.ok(sum(visit('static/index.html'))<=2688);
  for (const name of ['index','native','static/index','static/about']) {
    const files=visit(name+'.html');
    assert.equal(files.length,2);
    assert.ok(files[1].endsWith('.css'));
  }
});

test('reviewed controllers keep runtime classes, public tokens and author styles',t=>{
  const f=fixture(t);
  const markup='<select class="nb-select" id="choice"></select><script type="module" src="../main.js"></script>';
  const script='import {createSelect as setup} from "@netba/ui/select";setup("#choice",{searchable:true});';
  f.src('pages/one.html','<link rel="stylesheet" href="../theme.css">'+markup);
  f.src('theme.css','.custom{font-family:var(--nb-font-mono)}');
  f.src('main.js',script);
  const sheet=()=>f.read('_netba/styles-shared.min.css');
  const full=readFileSync(join(root,'dist/netbaui.min.css'),'utf8');
  f.build('--no-precompress');
  const pruned=sheet();
  for (const token of ['.nb-select','.nb-choice-panel','.nb-combobox','.nb-option','--nb-font-mono:',':focus-visible']) {
    assert.ok(pruned.includes(token),token);
  }
  assert.doesNotMatch(pruned,/\.nb-calendar-nav/);
  // A complex :is() alternative can affect specificity even when it never matches.
  assert.match(pruned,/\.nb-calendar-days button\)\[aria-disabled/);
  assert.match(f.read('theme.css'),/\.custom/);
  f.build('--css-mode','shared','--no-precompress');
  assert.equal(sheet(),full);
  for (const unknown of [
    'document.querySelector("body").className=location.hash;',
    'document.querySelector("body").classList.add(location.hash);',
    'const a=document.createElement("a"); a.className="nb-"+location.hash;',
    'const elem=document.querySelector("main"); elem["innerHTML"]="";',
    'const f=setup; f("#other");',
    'setup("#other",{actions:[{variant:location.search}]});'
  ]) {
    f.src('main.js',script+unknown);
    f.build('--no-precompress');
    assert.equal(sheet(),full,unknown);
  }
  f.src('main.js',script);
  for (const extra of ['<template></template>','<script src="https://example.org/other.js"></script>',
    '<button onclick="change()">Run</button>','<script type="module">document.title="x"</script>']) {
    f.src('pages/one.html',markup+extra);
    f.build('--no-precompress');
    assert.equal(sheet(),full,extra);
  }
  f.src('pages/one.html',markup);
  const ui=join(f.cwd,'ui');
  cpSync(join(root,'dist'),join(ui,'dist'),{recursive:true});
  cpSync(join(root,'package.json'),join(ui,'package.json'));
  const select=join(ui,'dist/components/select.js');
  writeFileSync(select,readFileSync(select,'utf8')+'\n// Local UI edit');
  const result=spawnSync(customCompiler(f.cwd),['build','--no-precompress','--ui-root',ui],{cwd:f.cwd,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.equal(sheet(),full);
});

test('the dynamic CSS cache follows script edits and ignores isolated static classes',async t=>{
  const f=fixture(t);
  f.src('pages/s.html','<nb-divider></nb-divider>');
  f.src('pages/t.html','<nb-divider></nb-divider>');
  f.src('pages/list.html','<div id="list"></div><script type="module" src="../list.js"></script>');
  const code='import {createTable} from "@netba/ui/table";createTable("#list",{columns:[],data:[]});';
  f.src('list.js',code);
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true,precompress:false});
  t.after(()=>app.dispose());
  const sheet=()=>f.read('_netba/styles-shared.min.css');
  const first=(await app.build()).manifest;
  assert.equal(first.files.filter(f=>f.path.endsWith('.css')).length,2);
  const dynamic=sheet();
  assert.doesNotMatch(dynamic,/\.nb-divider/);
  for (const name of ['.nb-loading','.nb-datatable','.nb-popover','.nb-dropdown','.nb-pagination']) {
    assert.ok(dynamic.includes(name),name);
  }
  f.src('pages/s.html','<nb-card>Text</nb-card>');
  const edit=await app.build({changes:['pages/s.html']});
  assert.deepEqual(edit.rebuilt,['pages/s.html']);
  assert.equal(sheet(),dynamic);
  for (const suffix of ['document.body.className=location.hash;','']) {
    f.src('list.js',code+suffix);
    const {manifest}=await app.build({changes:['list.js']});
    assert.equal(sheet()===dynamic,!suffix);
    f.run(['build','--no-precompress','--manifest','--out-dir','clean']);
    assert.deepEqual(manifest,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
  }
});

test('shared chunk URLs track content changes in both filename formats', t=>{
  const f=fixture(t);
  for (const name of ['first','second']) {
    f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
    f.src(name+'.js','import {label} from "./text.js";document.title=label();');
  }
  for (const [minify,prefix] of [[true,'_netba/c/'],[false,'_netba/chunks/chunk-']]) {
    f.config({maxCompress:false,optimize:true,jsMode:'shared',minify,precompress:false});
    const write = text=>{
      f.src('text.js','export function label(){return "'+text+'"}');
      const shared=f.build().files.filter(file=>file.path.startsWith(prefix));
      assert.equal(shared.length,1);
      const name=shared[0].path;
      const hash=createHash('sha256').update(readFileSync(f.path(name))).digest('hex');
      assert.equal(name,prefix+hash.slice(0,12)+'.js');
      for (const entry of ['first.js','second.js']) assert.ok(f.read(entry).includes(name));
      return name;
    };
    const first=write('Alpha');
    assert.equal(write('Alpha'),first);
    assert.notEqual(write('Bravo'),first);
  }
});

test('private helpers follow co-loaded roots, separate visits and lazy boundaries',async t=>{
  const f=fixture(t);
  const tag=name=>'<script type="module" src="../'+name+'.js"></script>';
  f.src('pages/all.html',['left','both','right'].map(tag).join(''));
  f.src('pages/extra.html','<p>Extra</p>');
  f.src('x.js','export function x(){return "x"}');
  f.src('y.js','export function y(){return "y"}');
  f.src('left.js','import {x} from "./x.js";export const left=x();');
  f.src('right.js','import {y} from "./y.js";export const right=y();');
  f.src('both.js','import {x} from "./x.js";import {y} from "./y.js";export const both=x()+y();');
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true,precompress:false});
  t.after(()=>app.dispose());
  const chunks=m=>m.files.filter(file=>file.path.startsWith('_netba/c/'));
  const first=(await app.build()).manifest;
  assert.equal(chunks(first).length,1);
  for (const name of ['left','right','both']) {
    const mod=await import(pathToFileURL(f.path(name+'.js')));
    assert.deepEqual(Object.keys(mod),[name]);
    assert.equal(mod[name],{left:'x',right:'y',both:'xy'}[name]);
  }
  for (const other of [tag('left'),'<p>Extra</p>']) {
    f.src('pages/extra.html',other);
    const {manifest,rebuilt}=await app.build({changes:['pages/extra.html']});
    assert.deepEqual(rebuilt,['pages/extra.html']);
    assert.equal(chunks(manifest).length,other.startsWith('<script') ? 2 : 1);
    f.run(['build','--no-precompress','--manifest','--out-dir','clean']);
    assert.deepEqual(manifest,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
  }
  f.src('right.js','import {y} from "./y.js";export const right=y();export const later=()=>import("./lazy.js");');
  f.src('lazy.js','export {x} from "./x.js";');
  const {manifest}=await app.build({changes:['right.js','lazy.js']});
  assert.equal(chunks(manifest).length,3);
});

test('similar static and enhanced pages share a compact union when a second sheet costs more',async t=>{
  const f=fixture(t);
  const base='<nb-card><nb-input label="Name" name="name"></nb-input><nb-button>Save</nb-button></nb-card>';
  f.src('pages/plain.html',base+'<nb-divider></nb-divider>');
  f.src('pages/enhanced.html',base+'<select id="crop"></select><script type="module" src="../main.js"></script>');
  f.src('main.js','import {createSelect} from "@netba/ui/select"; createSelect("#crop");');
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  const shared=()=>{
    const css=f.read('_netba/styles-shared.min.css');
    assert.match(css,/\.nb-combobox/);
    assert.doesNotMatch(css,/\.nb-calendar-nav/);
    return css;
  };
  const first=(await app.build()).manifest;
  assert.equal(first.files.filter(f=>f.path.endsWith('.css')).length,1);
  assert.match(shared(),/\.nb-divider/);
  f.src('pages/plain.html',base);
  const second=(await app.build({changes:['pages/plain.html']})).manifest;
  assert.equal(second.files.filter(f=>f.path.endsWith('.css')).length,1);
  assert.doesNotMatch(shared(),/\.nb-divider/);
  f.run(['build','--manifest','--out-dir','clean']);
  assert.deepEqual(second,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
});

test('member writes keep imported helpers shareable, including in updates and loop targets',async t=>{
  const f=fixture(t);
  for (const name of ['a','b']) f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
  f.src('dom.js','const node={};export const lookup=()=>node, key="count";');
  f.src('a.js',`
    import {lookup,key} from './dom.js';
    lookup().textContent='Ready';
    lookup()[key]=0;
    lookup()[key]++;
    for (lookup().last of ['one','two']) {}
  `);
  f.src('b.js','import {lookup} from "./dom.js"; export const node=lookup();');
  const m=f.build('--no-precompress');
  const chunks=m.files.filter(f=>f.path.startsWith('_netba/c/'));
  assert.equal(chunks.length,1);
  assert.ok(m.pages.every(p=>Object.hasOwn(p.assets,chunks[0].path)));
  assert.ok(!existsSync(f.path('dom.js')));
  await import(pathToFileURL(f.path('a.js')));
  const {node}=await import(pathToFileURL(f.path('b.js')));
  assert.deepEqual(node,{textContent:'Ready',count:1,last:'two'});
});

test('a write nested in a property receiver or key still protects read-only imports',async t=>{
  for (const write of ['obj[count++]=1','(count={}).x=1','[obj.x,count]=[2,3]','for (count of [0]) {}']) {
    const f=fixture(t);
    f.src('pages/test.html','<script type="module" src="../main.js"></script>');
    f.src('counter.js','export let count=1; export const obj={};');
    f.src('main.js',`import {count,obj} from './counter.js'; export {count};
      export function run(){${write}}`);
    f.build('--no-precompress');
    const mod=await import(pathToFileURL(f.path('main.js')));
    assert.throws(()=>mod.run(),TypeError,write);
    assert.equal(mod.count,1);
  }
});

test('CSS edges keep images alive through alias removal, inlining, edits and failed builds',async t=>{
  const f=fixture(t);
  f.config({inlineAssets:true});
  f.src('pages/index.html','<link rel="stylesheet" href="../main.css"><img src="../copy.png" alt="copy">');
  f.src('main.css','@import "./nested/theme.css";');
  const theme='p{background:url("../copy.png?v=2#icon")}';
  f.src('nested/theme.css',theme);
  f.src('copy.png',black);
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  const verify=m=>{
    for (const page of m.pages) for (const name of [page.html,...Object.keys(page.assets)]) {
      assert.ok(existsSync(f.path(name)),name);
      assert.equal(m.files.find(x=>x.path===name)?.hash,createHash('sha256').update(readFileSync(f.path(name))).digest('hex'));
    }
    assert.ok('copy.png' in m.pages.find(p=>p.html==='index.html').assets);
    assert.deepEqual(readFileSync(f.path('copy.png')),black);
    assert.match(f.read('nested/theme.css'),/copy\.png\?v=2#icon/);
  };
  verify((await app.build()).manifest);
  f.src('a.png',black);
  f.src('pages/other.html','<img src="../a.png" alt="other">');
  verify((await app.build({changes:['a.png','pages/other.html']})).manifest);
  f.src('nested/theme.css','p{background:url(../missing.png)}');
  await assert.rejects(app.build({changes:['nested/theme.css']}));
  verify(JSON.parse(f.read('netbaui-manifest.json')));
  f.src('nested/theme.css','p{color:blue}');
  const changed=await app.build({changes:['nested/theme.css']});
  assert.deepEqual(changed.rebuilt,['pages/index.html']);
  assert.ok(!existsSync(f.path('copy.png')));
  f.src('nested/theme.css',theme);
  const current=(await app.build({changes:['nested/theme.css']})).manifest;
  verify(current);
  f.run(['build','--manifest','--out-dir','clean']);
  assert.deepEqual(current,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
});

test('literal module URLs and responsive preloads retain non-module assets across a restart',t=>{
  const f=fixture(t);
  f.src('pages/a.html','<script type="module" src="../code/a.ts"></script>');
  f.src('code/a.ts','export const icon=new URL(`../art/pixel.png?v=1#mark`,import.meta.url);');
  f.src('pages/b.html','<link rel="preload" as="image" imagesrcset="../art/b.png 2x"><img src="../art/pixel.png" alt="same">');
  f.src('art/pixel.png',black);
  f.src('art/b.png',white);
  f.config({inlineAssets:true});
  const first=f.build();
  const a=first.pages.find(p=>p.html==='a.html');
  assert.ok(a.dependencies.includes('art/pixel.png'));
  assert.ok('art/pixel.png' in a.assets);
  assert.match(f.read('code/a.js'),/pixel\.png\?v=1#mark/);
  assert.match(f.read('b.html'),/imagesrcset=["']?art\/b\.png 2x/);
  assert.deepEqual(readFileSync(f.path('art/b.png')),white);
  assert.deepEqual(readFileSync(f.path('art/pixel.png')),black);
  assert.deepEqual(f.build(),first);
  f.src('art/pixel.png',white);
  assert.notDeepEqual(f.build(),first);
  assert.deepEqual(readFileSync(f.path('art/pixel.png')),white);
  f.src('code/a.ts','export const icon=new URL("../missing.png", import.meta.url);');
  f.run(['build'],/missing\.png/);
  assert.deepEqual(readFileSync(f.path('art/pixel.png')),white);
});

test('image metadata is identified at chunk boundaries and repeated URLs stay external',async t=>{
  const f=fixture(t);
  f.config({inlineAssets:true});
  const image='<img src="../pixel.png" alt="Pixel">';
  const chunk=(name,data)=>{
    const header=Buffer.alloc(4),checksum=Buffer.alloc(4);
    header.writeUInt32BE(data.length);
    const body=Buffer.concat([Buffer.from(name),data]);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([header,body,checksum]);
  };
  const png=part=>Buffer.concat([black.subarray(0,33),part,black.subarray(33)]);
  f.src('pages/index.html',image);
  f.src('pixel.png',png(chunk('tEXt',Buffer.from('example\0acTL'))));
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  await app.build();
  assert.match(f.read('index.html'),/data:image\/png/);
  for (const bytes of [png(chunk('acTL',Buffer.alloc(8))),black.subarray(0,29),black]) {
    f.src('pixel.png',bytes);
    await app.build({changes:['pixel.png']});
    assert.equal(f.read('index.html').includes('data:image/png'),bytes===black);
  }
  f.src('pages/index.html',image.repeat(10));
  await app.build({changes:['pages/index.html']});
  assert.doesNotMatch(f.read('index.html'),/data:image/);
});

test('finite DOM class expressions shrink CSS and unconstrained scripts fall back',t=>{
  const f=fixture(t);
  f.src('pages/a.html','<div id="target"></div><script type="module" src="../main.ts"></script>');
  const full=readFileSync(join(root,'dist/netbaui.min.css'),'utf8');
  const check=source=>{
    f.src('main.ts',source);
    f.build();
    return f.read('_netba/styles-shared.min.css');
  };
  const setup='const el=document.getElementById("target");';
  const finite=setup+'const tone=location.hash?"danger":"primary";el.className=`nb-button nb-button-${tone}`;'+
    'el.classList.add("nb-card","nb-stack");el.classList.toggle("nb-divider",!!location.hash);'+
    'el.classList.replace("nb-stack","nb-flex");el.classList.remove("nb-badge");';
  const sheet=check(finite);
  for(const name of ['button-primary','button-danger','card','stack','divider','flex','badge']) assert.ok(sheet.includes('.nb-'+name),name);
  assert.doesNotMatch(sheet,/\.nb-calendar-nav/);
  const assigned=check('const family="nb-";document.body.setAttribute("class",family+"card");');
  assert.match(assigned,/\.nb-card/);
  assert.doesNotMatch(assigned,/\.nb-calendar-nav/);
  const many='const x=location.hash?"a":"b";'+setup+'el.className="nb-"+x+x+x+x+x+x;';
  assert.equal(check(many),full);
  const controller=check('import {createSelect as select} from "@netba/ui/select";'+setup+'select(el,{searchable:true});el.classList.add("nb-card");');
  assert.match(controller,/\.nb-choice-panel/);
  assert.match(controller,/\.nb-card/);
  assert.doesNotMatch(controller,/\.nb-calendar-nav/);
  for (const expr of ['el.className=location.hash','el.classList.add("nb-"+location.hash)',
    'el.className=`nb-${location.search}`','el.classList.add(...location.hash.split(" "))',
    'el.classList.add(make())','el.innerHTML=location.hash','el[location.hash]="nb-card"']) {
    assert.equal(check(finite+expr+';'),full,expr);
  }
});

test('a native form page omits schema rendering only with closed direct calls and exclusive imports',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<form id="form"></form><script type="module" src="../main.js"></script>');
  const header='import {createFormPage as openForm} from "@netba/ui/form-page";';
  const native=header+'openForm("#form",{form:{onSubmit(){}}});';
  const schema='openForm("#form",{form:{fields:[{name:"farm"}]}});';
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true,precompress:false});
  t.after(()=>app.dispose());
  const build=async (source,first=false)=>{
    f.src('main.js',source);
    const {manifest}=await app.build(first?{}:{changes:['main.js']});
    const js=manifest.files.filter(file=>file.path.endsWith('.js')).map(file=>f.read(file.path)).join('');
    assert.match(js,/Control name or owner mismatch/);
    return js.includes('Expected a detached native control');
  };
  assert.equal(await build(native,true),false);
  for (const call of [schema,'export {openForm};','const init=openForm;init("#form",options);',
    'openForm("#form",{form:{...options}});','openForm("#form",options);',
    'openForm("#form",{["form"]:options});','openForm("#form",{get form(){return options}});',
    'import {createDataForm} from "@netba/ui/data-form";createDataForm("#form",options);',
    'import("@netba/ui/form-page");']) {
    assert.equal(await build(native+call),true,call);
  }
  assert.equal(await build(native),false);
});

test('an unchanged image page reconsiders inlining as shared references appear and disappear',async t=>{
  const f=fixture(t);
  f.config({inlineAssets:true});
  f.src('pages/a.html','<img alt="A" src="../pixel.png">');
  f.src('pages/b.html','B');
  f.src('pixel.png',black);
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  const initial=await app.build();
  assert.match(f.read('a.html'),/data:image\/png/);
  for(const [html,shared] of [['B2',false],['<style>div{background:url(../pixel.png)}</style>',true],['B',false]]){
    f.src('pages/b.html',html);
    const {manifest,rebuilt}=await app.build({changes:['pages/b.html']});
    assert.deepEqual(rebuilt,['pages/b.html']);
    assert.equal(f.read('a.html').includes('data:image/png'),!shared);
    assert.equal(existsSync(f.path('pixel.png')),shared);
    if(html==='B')assert.deepEqual(manifest,initial.manifest);
    f.run(['build','--manifest','--out-dir','clean']);
    assert.deepEqual(manifest,JSON.parse(readFileSync(join(f.cwd,'clean/netbaui-manifest.json'),'utf8')));
  }
});

test('author styles that observe source URLs keep original image names',t=>{
  const f=fixture(t);
  f.config({inlineAssets:true});
  f.src('pages/a.html','<link rel="stylesheet" href="../app.css"><img alt="A" src="../pixel.png">');
  f.src('app.css','@import "./theme.css";');
  f.src('theme.css','img[src$="pixel.png"]{border:1px solid}');
  f.src('pixel.png',black);
  f.build();
  assert.match(f.read('a.html'),/pixel\.png/);
  assert.deepEqual(readFileSync(f.path('pixel.png')),black);
});

test('restart fingerprints contextual source without sharing page options or retaining data',t=>{
  const f=fixture(t);
  const markup='<nb-select searchable></nb-select><script type="module" src="../app.js"></script>';
  const source='import {nb_1Options} from "@netba/options";console.log(nb_1Options);';
  f.src('pages/a.html',markup);
  f.src('app.js',source);
  const build=()=>f.run(['build','--manifest','--json']);
  const first=JSON.parse(build());
  assert.deepEqual(first.rebuilt,['pages/a.html']);
  assert.deepEqual(JSON.parse(build()).rebuilt,[]);
  const state=readFileSync(join(f.cwd,'.dist.netbaui-state.json'),'utf8');
  assert.ok(!state.includes('console.log'));
  f.src('app.js',source.replace('log','dir'));
  assert.deepEqual(JSON.parse(build()).rebuilt,['pages/a.html']);
  assert.match(f.read('app.js'),/console\.dir/);
  f.src('pages/b.html',markup);
  f.run(['build','--manifest'],/NB5001.*Two outputs/);
  assert.match(f.read('app.js'),/console\.dir/);
  assert.ok(!existsSync(f.path('b.html')));
});

test('URL constructors respect lexical bindings, origin, and opaque data',t=>{
  const f=fixture(t);
  f.src('pages/a.html','<script type="module" src="../app.js"></script>'+
    '<object data="../art/pixel.png"></object>');
  f.src('pages/b.html','<script type="module">const url=new URL("../art/a.png",import.meta.url);console.log(url)</script>');
  f.src('app.js','export function make(URL){return new URL("ignored.png",import.meta.url)}'+
    'export const remote=new URL("remote.png","https://example.org/");'+
    'export const data=new URL("data:image/png,hi",import.meta.url);');
  f.src('art/pixel.png',black);
  f.src('art/a.png',white);
  const manifest=f.build();
  assert.match(f.read('a.html'),/data=["']?art\/pixel\.png/);
  assert.match(f.read('b.html'),/["']art\/a\.png["']/);
  assert.match(f.read('app.js'),/ignored\.png/);
  for(const [i,path] of ['art/pixel.png','art/a.png'].entries()) {
    assert.ok(manifest.pages[i].dependencies.includes(path));
    assert.ok(existsSync(f.path(path)));
  }
});

test('deep check traces final assets and independently validates disk bytes and encodings',t=>{
  const f=fixture(t);
  f.config({base:'/app/',manifest:true});
  f.src('pages/sub/page.html','<link rel="stylesheet" href="../../a.css"><img alt="" srcset="../../asset%20one.svg 1x">'+
    '<style>div{background:url("../../asset%20one.svg")}</style>'+
    '<script type="module" src="../../app.js"></script><p>'+ 'details '.repeat(60)+'</p>');
  f.src('a.css','body { background:url("./asset%20one.svg#flower") }');
  f.src('app.js','import("./late.js").then(m=>m.run())');
  f.src('late.js','export function run(){ console.log(new URL("./asset%20one.svg",import.meta.url)) }');
  f.src('asset one.svg','<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const m=f.build();
  const verify=['check','--deep'];
  assert.deepEqual(JSON.parse(f.run([...verify,'--json'])).manifest,m);
  for (const name of [m.pages[0].html, 'a.css', 'asset one.svg', 'late.js',
    'netbaui-manifest.json', m.brotli[0].path, m.gzip[0].path]) {
    const path=f.path(name);
    const good=readFileSync(path);
    const bad=Buffer.from(good);
    bad[bad.length-1]^=1;
    writeFileSync(path,bad);
    f.run(verify,/NB5001/);
    assert.deepEqual(readFileSync(path), bad);
    writeFileSync(path,good);
  }
  rmSync(f.path('asset one.svg'));
  f.run(verify,/missing|Missing/);
  f.run(['build','--deep'],/NB5002/);
});

test('deep check also inspects untracked static references with no public manifest',t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script src="../classic.js"></script>');
  f.src('classic.js','void import("./missing.js")');
  f.run(['build']);
  f.run(['check','--deep'],/classic\.js.*missing\.js/);
  f.src('classic.js','void import("https://example.org/site.js")');
  f.run(['build']);
  f.run(['check','--deep']);
});

test('feature packing follows closed controller bindings, API escapes and alternate consumers',t=>{
  const f=fixture(t);
  f.src('pages/index.html','<select id="crop"></select><form id="edit"></form><table id="rows"></table><script type="module" src="../main.js"></script>');
  const bundle=code=>{
    f.src('main.js',code);
    const m=f.build('--no-precompress');
    return m.files.filter(x=>x.path.endsWith('.js')).map(x=>f.read(x.path)).join('');
  };
  const select='import {createSelect as start} from "@netba/ui/select";';
  const local=select+'const field=start("#crop",{searchable:true});field.open();';
  assert.doesNotMatch(bundle(local),/resolveValues|dataSource/);
  for (const use of ['field.update(options);','export {field};','consume(field);','start("#crop",opts);',
    'start("#crop",{...opts});','const another=start;another("#crop",{});','start("#crop",{get dataSource(){return remote}});',
    'import {createSelect as second} from "@netba/ui/select";second("#other",opts);']) {
    assert.match(bundle(local+use),/resolveValues/,use);
  }
  const table='import {createTable as grid} from "@netba/ui/table";';
  const rows='const list=grid("#rows",{pagination:false,columns:[{field:"id"}],data:[]});list.refresh();';
  assert.doesNotMatch(bundle(table+rows),/Expected cursor availability|Invalid actions/);
  assert.match(bundle(table+rows+'list.setDataSource(remote);'),/Expected cursor availability/);
  assert.match(bundle(table+rows+'grid("#other",opts);'),/Expected cursor availability/);
  const form='import {createForm as attach} from "@netba/ui/form";attach("#edit",{});';
  assert.doesNotMatch(bundle(form),/\.conditions/);
  assert.match(bundle(form+'attach("#other",{conditions:conditions});'),/\.conditions/);
});

test('an imported finite class and boolean cross entry boundaries without removing effects',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<button id="x">ok</button><script type="module" src="../main.js"></script>');
  f.src('pages/b.html','<script type="module" src="../theme.js"></script>');
  const source=flag=>'export const enabled='+flag+';export const prefix="nb-"+"button";';
  f.src('theme.js',source('false'));
  f.src('main.js','import {prefix as p,enabled as flag} from "./theme.js";const el=document.getElementById("x");'+
    'el.className=`${p} ${p}-primary`;if(flag) el.classList.add("nb-calendar-nav");');
  const app=project({cwd:f.cwd,maxCompress:true,precompress:false,manifest:true});
  t.after(()=>app.dispose());
  const check=async(first,visible)=>{
    const {manifest}=await app.build(first ? {} : {changes:['theme.js']});
    const css=manifest.files.filter(x=>x.path.endsWith('.css')).map(x=>f.read(x.path)).join('');
    assert.match(css,/\.nb-button-primary/);
    assert.equal(css.includes('.nb-calendar-nav'),visible);
    assert.equal(f.read('main.js').includes('nb-calendar-nav'),visible);
    f.run(['check','--deep','--no-precompress','--manifest']);
  };
  await check(true,false);
  f.src('theme.js',source('true'));
  await check(false,true);
  f.src('theme.js',source('false'));
  await check(false,false);
  f.src('theme.js','globalThis.effect=1;export const enabled=false;');
  f.src('main.js','import {enabled as e} from "./theme.js";if(e)globalThis.effect=2;export function test(e){return e}');
  f.build('--no-precompress');
  const entry=await import(pathToFileURL(f.path('main.js')));
  assert.equal(entry.test('shadow'),'shadow');
  assert.equal(globalThis.effect,1);
  delete globalThis.effect;
});

test('private names move together in closed markup, CSS and literal DOM operations',async t=>{
  const f=fixture(t);
  const html='<!doctype html><html data-nb-private="local-"><head><link rel="stylesheet" href="../site.css"></head>'+
    '<body><label for="local-input-long" id="label">Label</label><input id="local-input-long" class="public local-long-control" aria-labelledby="label">'+
    '<script type="module" src="../app.js"></script></body></html>';
  const css='.local-long-control{--local-accent-color:#235;color:var(--local-accent-color)}'+
    '#local-input-long{padding:1em}.local-active-long{color:red}.local-dead-long{border:1px solid}';
  const code='document.getElementById("local-input-long").classList.add("local-active-long");';
  f.src('pages/index.html',html);
  f.src('site.css',css);
  f.src('app.js',code);
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  async function build(changes) {
    await app.build(changes?{changes}:{});
    f.run(['check','--deep','--manifest']);
    return ['index.html','site.css','app.js'].map(f.read);
  }
  const [page,sheet,js]=await build();
  assert.doesNotMatch(page+sheet+js,/local-/);
  assert.match(page,/public/);
  assert.match(page,/aria-labelledby=["']?label/);
  const id=page.match(/<input[^>]*\bid=["']?([a-z0-9]+)/)[1];
  assert.ok(page.includes('for='+id)||page.includes('for="'+id+'"'));
  assert.ok(sheet.includes('#'+id)&&js.includes('"'+id+'"'));
  assert.match(sheet,/--([a-z0-9]+):.*var\(--\1\)/);
  assert.doesNotMatch(sheet,/border/);
  for (const extra of ['[class*=local]{color:red}','[id]{color:blue}','@scope (.local-long-control){.local-unused{display:none}}']) {
    f.src('site.css',css+extra);
    assert.match((await build(['site.css']))[0],/local-input-long/);
  }
  f.src('site.css',css);
  f.src('app.js',code+'console.log(location.hash)');
  assert.match((await build(['site.css','app.js']))[0],/local-input-long/);
  f.src('app.js',code);
  assert.deepEqual(await build(['app.js']),[page,sheet,js]);
  f.src('pages/index.html',html.replace('data-nb-private','data-own'));
  assert.match((await build(['pages/index.html']))[0],/local-input-long/);
});

test('eliminate constant-only shared requests and preserve observable initialization and shorthands',async t=>{
  const f=fixture(t);
  for(const name of ['one','two']){
    f.src('pages/'+name+'.html','<script type="module" src="../'+name+'.js"></script>');
    f.src(name+'.js','import {flag} from "./flags.js";export const result=flag?"debug":"release"');
  }
  f.src('flags.js','export const flag="prod"==="test";');
  const chunks=()=>f.build().files.filter(f=>f.path.startsWith('_netba/c/'));
  assert.equal(chunks().length,0);
  assert.doesNotMatch(f.read('one.js'),/import|debug/);
  f.src('two.js','import {flag} from "./flags.js";export const value={flag};');
  chunks();
  const two=await import(pathToFileURL(f.path('two.js')));
  assert.deepEqual(two.value,{flag:false});
  f.src('flags.js','globalThis.exampleEffect=42;export const flag=false;');
  assert.equal(chunks().length,1);
  const one=await import(pathToFileURL(f.path('one.js')));
  assert.equal(one.result,'release');
  assert.equal(globalThis.exampleEffect,42);
  delete globalThis.exampleEffect;
});

test('build analysis explains a mixed graph and isolates opaque and lazy consumers', t=>{
  const f=fixture(t);
  f.src('pages/index.html','<select id="c"></select><script type="module" src="../a.js"></script><script type="module" src="../b.js"></script>');
  f.src('pages/other.html','<script type="module" src="../debug.js"></script>');
  f.src('a.js','import {createSelect as start} from "@netba/ui/select"; start("#c",{}); export const later=()=>import("./lazy.js");');
  f.src('lazy.js','export const text="ok";');
  f.src('b.js','import {createTable} from "@netba/ui/table";createTable("#grid",window.options)');
  f.src('debug.js','export const url=import.meta.url;export const load=name=>import(name)');
  const args=['build','--manifest','--analyze'];
  const {analysis,manifest,transfer}=JSON.parse(f.run([...args,'--json']));
  assert.equal(transfer.length,2);
  assert.deepEqual(manifest,JSON.parse(f.read('netbaui-manifest.json')));
  assert.ok(analysis.dependencies['a.js'].includes('lazy.js'));
  assert.ok(analysis.stagesMs.link>=0 && analysis.stagesMs.encode>=0);
  assert.ok(analysis.cache.hitRate>=0 && analysis.cache.hitRate<=1);
  assert.ok(analysis.scriptBytesSaved>0 && analysis.encodingBytesSaved.brotli>0);
  assert.ok(analysis.decisions.some(d=>d.subject.endsWith('table.js') && d.action==='retain'));
  assert.ok(analysis.decisions.some(d=>d.subject.endsWith('choices.js') && d.action==='prune'));
  assert.doesNotMatch(f.read('a.js'),/resolveValues/);
  assert.match(f.read('debug.js'),/import\.meta/);
  assert.match(f.run(args),/Resource cache/);
  f.run(['check','--manifest','--deep']);
  f.src('a.js','import {createSelect} from "@netba/ui/select";createSelect("#c",{});export const load=()=>import("@netba/ui/select");');
  const result=JSON.parse(f.run([...args,'--json']));
  assert.ok(result.analysis.decisions.some(d=>d.reason==='lazy namespace'));
  assert.ok(result.manifest.files.some(file=>file.path.endsWith('.js') && f.read(file.path).includes('resolveValues')));
});

test('a forwarded factory keeps called methods and drops only absent features', t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../entry.ts"></script>');
  f.src('entry.ts','import {createTable as grid} from "@netba/ui/table";import {mount} from "./resource.js";mount(grid, window.rows);');
  const script='export function mount(start,rows){const table=start("#grid",{columns:[],data:rows,pagination:false});table.setSort("x","asc");';
  f.src('resource.js',script+'}');
  const bundle=()=>{f.build('--no-precompress');return f.read('entry.js')};
  assert.doesNotMatch(bundle(),/Expected cursor availability|Invalid actions|setDataSource/);
  assert.match(bundle(),/setSort/);
  f.src('resource.js',script.replace('pagination:false','pagination:{}')+'table.setDataSource(window.remote);}');
  assert.match(bundle(),/setDataSource/);
  assert.match(bundle(),/Expected cursor availability/);
  for(const extra of ['window.api=table;', 'return table;', 'window.factory=arguments[0];']){
    f.src('resource.js',script+extra+'}');
    assert.match(bundle(),/Expected cursor availability/);
  }
  f.src('entry.ts','import {createTable as grid} from "@netba/ui/table";export const api=grid("#grid",{columns:[],data:[],pagination:false})');
  assert.match(bundle(),/setDataSource/);
});

test('private CSS conditions, shared pages, scripts and selectors use one reversible namespace',async t=>{
  const f=fixture(t);
  const source=(id,extra='')=>'<!doctype html><html data-nb-private="local-"><head><link rel="stylesheet" href="../base.css"><link rel="stylesheet" href="../page.css"></head>'+
    '<body><div class="local-shell p0"><label for="'+id+'">Search</label><input id="'+id+'" class="local-field '+extra+'"></div>'+
    '<script type="module" src="../lookup.ts"></script><script type="module" src="../toggle.js"></script></body></html>';
  f.src('pages/a.html',source('local-a').replace('<body>', '<body><a href="b.html#local-b">Next</a>'));
  f.src('pages/b.html',source('local-b','local-only-b'));
  f.src('base.css','@layer base, page; @layer base{.local-shell{--local-accent:var(--local-tone);--local-tone:#235} .local-unused{color:red}}');
  f.src('page.css','@media screen{@supports(display:grid){.local-field{color:var(--local-accent)}.local-only-b{display:grid}#local-a.local-active{padding:2px}}}');
  f.src('lookup.ts','const input=document.querySelector(".local-shell > .local-field");input.classList.add("local-active");');
  f.src('toggle.js','document.querySelector(".local-field").classList.toggle("local-active",true);');
  const app=project({cwd:f.cwd,maxCompress:true,manifest:true});
  t.after(()=>app.dispose());
  const build=async changes=>{
    await app.build(changes?{changes}:{});
    f.run(['check','--deep','--manifest']);
    return ['a.html','b.html','base.css','page.css','lookup.js','toggle.js'].map(f.read);
  };
  const original=await build();
  const [a,b,base,page,lookup,toggle]=original;
  assert.doesNotMatch(original.join(''),/local-|color:red/);
  assert.match(base,/@layer/);
  assert.match(page,/@media.*@supports.*grid/);
  const target=b.match(/id=(?:")?(p\d+)/)[1];
  assert.ok(a.includes('b.html#'+target));
  const [,accent,tone]=base.match(/--(p\d+):var\(--(p\d+)\)/);
  assert.ok(base.includes('--'+tone+':'));
  assert.ok(page.includes('var(--'+accent+')'));
  const field=page.match(/\.(p\d+)\{color:/)[1];
  assert.notEqual(field,'p0');
  for(const text of [a,b,lookup,toggle]) assert.ok(text.includes(field),text);
  f.src('pages/b.html',source('local-b').replace('data-nb-private','data-public'));
  assert.match((await build(['pages/b.html']))[0],/local-shell/);
  f.src('pages/b.html',source('local-b','local-only-b'));
  assert.deepEqual(await build(['pages/b.html']),original);
  f.src('toggle.js','document.querySelector(location.hash).classList.add("local-active");');
  assert.match((await build(['toggle.js']))[0],/local-shell/);
});

test('constant propagation follows re-exports, object destructuring and indexes without folding escapes',async t=>{
  const f=fixture(t);
  f.src('pages/index.html','<script type="module" src="../main.js"></script>');
  f.src('pages/second.html','<script type="module" src="../second.js"></script>');
  f.src('config.ts','export const flags={debug:false,limit:4};export const sizes=[1,3,8];');
  f.src('alias.js','export {flags as cfg,sizes} from "./config.ts";');
  f.src('values.js','import {cfg,sizes} from "./alias.js";export const {debug:trace,limit}=cfg;export const size=(sizes[1]+2)*4;');
  f.src('second.js','import {size,limit} from "./values.js"; export const other=size+limit;');
  f.src('main.js','import {trace,size,limit} from "./values.js";export const result=trace||size/limit!==5?"debugOnly":"ok";');
  const result=JSON.parse(f.run(['build','--manifest','--analyze','--json']));
  assert.ok(result.analysis.constants>=4);
  assert.doesNotMatch(f.read('main.js'),/debugOnly/);
  assert.equal((await import(pathToFileURL(f.path('main.js')))).result,'ok');
  f.run(['check','--deep','--manifest']);
  for (const mutation of ['flags.debug=true','const other=flags;other.debug=true','Object.assign(flags,{debug:true})','flags["debug"]=true']) {
    f.src('config.ts','export const flags={debug:false,limit:4};export const sizes=[1,3,8];'+mutation);
    f.build();
    assert.match(f.read('main.js'),/debugOnly/);
  }
  f.src('config.ts','export const flags={get debug(){globalThis.effect=7;return true},limit:4};export const sizes=[1,3,8];');
  f.build();
  assert.match(f.read('main.js'),/debugOnly/);
  f.src('config.ts','export const flags={debug:false,limit:4};export const sizes=[1,3,8];import "./values.js";');
  f.build();
  assert.match(f.read('main.js'),/debugOnly/);
});

test('reviewed bindings survive comments and reject changed code only for the affected component',t=>{
  const f=fixture(t);
  const ui=join(f.cwd,'ui');
  cpSync(join(root,'dist'),join(ui,'dist'),{recursive:true});
  cpSync(join(root,'package.json'),join(ui,'package.json'));
  const file=join(ui,'dist/components/table.js');
  const table=readFileSync(file,'utf8');
  f.src('pages/index.html','<script type="module" src="../app.js"></script>');
  f.src('app.js','import {createTable} from "@netba/ui/table";import {createSelect} from "@netba/ui/select";'+
    'createTable("#g",{data:[],columns:[],pagination:false});createSelect("#s",{})');
  const analyze=code=>{
    writeFileSync(file,code);
    const run=spawnSync(customCompiler(f.cwd),['build','--analyze','--json','--no-precompress','--ui-root',ui],{
      cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}
    });
    assert.equal(run.status,0,run.stderr);
    return JSON.parse(run.stdout).analysis.decisions;
  };
  assert.ok(analyze('// Repackaged\n'+table).some(d=>d.subject.endsWith('/table.js') && d.action==='prune'));
  const changed=analyze(table+'\nexport const extra=1;');
  assert.ok(changed.some(d=>d.subject.endsWith('/table.js') && d.reason.includes('contract changed')));
  assert.ok(changed.some(d=>d.subject.endsWith('/choices.js') && d.action==='prune'));
});

test('protected and computed imports keep their URLs while siblings share a linked dependency',async t=>{
  const f=fixture(t);
  const exact='/* exact */ import { value } from "./common.js"; globalThis.answer = value;\n';
  const sri='sha256-'+createHash('sha256').update(exact).digest('base64');
  const html='<script type="module" src="../fixed.js" integrity="'+sri+'"></script>'+
    '<script type="module" src="../debug.js"></script><script type="module" src="../app.js"></script>';
  f.src('pages/index.html',html);
  f.src('fixed.js',exact);
  f.src('common.js','export const value=42;export const visible=9;');
  f.src('debug.js','import {visible} from "./common.js";export const read=()=>visible;export const load=path=>import(path);');
  f.src('app.js','import {createSelect} from "@netba/ui/select";import {value} from "./common.js";'+
    'createSelect("#fruit",{});export const answer=value;');
  const {analysis}=JSON.parse(f.run(['build','--analyze','--json','--manifest']));
  assert.equal(f.read('fixed.js'),exact);
  assert.match(f.read('debug.js'),/common\.js/);
  assert.doesNotMatch(f.read('app.js'),/resolveValues/);
  assert.ok(analysis.decisions.some(d=>d.subject==='fixed.js' && d.reason.includes('integrity')));
  assert.ok(analysis.decisions.some(d=>d.subject.endsWith('/choices.js') && d.action==='prune'));
  assert.equal((await import(pathToFileURL(f.path('debug.js')))).read(),9);
  await import(pathToFileURL(f.path('fixed.js')));
  assert.equal(globalThis.answer,42);
  delete globalThis.answer;
  f.run(['check','--manifest','--deep']);
  f.src('pages/index.html',html.replace(' integrity="'+sri+'"',''));
  f.build();
  assert.doesNotMatch(f.read('fixed.js'),/exact/);
  f.src('pages/index.html',html);
  f.build();
  assert.equal(f.read('fixed.js'),exact);
  f.run(['check','--manifest','--deep']);
});
