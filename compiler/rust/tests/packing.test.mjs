// Exercise production decisions through the standalone CLI with no tools on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { project } from '../../src/index.mjs';
import { binary, root } from '../../src/native.mjs';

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
