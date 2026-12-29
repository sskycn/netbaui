import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { parse, parseFragment, serialize } from '../review/dom.mjs';
import { project, compileHTML } from '../src/index.mjs';
import { watchProject } from '../src/dev.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const first = 'pages/a.html', second = 'pages/b.html';
function setup(t) {
  const cwd = fs.realpathSync(fs.mkdtempSync(join(tmpdir(),'nb-diff-')));
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  const path = file => join(cwd,file);
  const src = file => path('src/'+file);
  const read = file => fs.readFileSync(path(file),'utf8');
  function put(file,data) {
    fs.mkdirSync(dirname(path(file)),{recursive:true});
    fs.writeFileSync(path(file),data);
  }
  const write = (file,data) => put('src/'+file,data);
  write(first,'<nb-button>A</nb-button>');
  return {cwd,path,src,put,read,write,create:settings=>project({cwd,...settings})};
}

test('compact HTML changes attribute spelling only, including foreign and literal content', () => {
  const body = '<!-- preserve --><a href="/x">中文 🍵 &amp;</a> <b>A</b> B '+
    '<input required checked disabled><nb-input readonly value="a &quot; b"></nb-input>'+
    '<pre>\n\n   &lt;nb-card&gt; </pre><textarea>\n\n a  b </textarea>'+
    '<script>const x = \'<input required="">\';</script><style>p{content:" a b "}</style>'+
    '<template><span class="inside"> {{ user }} </span></template>'+
    '<svg viewBox="0 0 2 2"><path d="M0 0"></path></svg><p title="{{ name }}">{{ name }}</p>';
  for (const source of [body,'<!doctype html><html lang="zh"><body>'+body+'</body></html>']) {
    const read = compileHTML(source);
    const compact = compileHTML(source,{htmlMode:'compact'});
    const decode = source === body ? parseFragment : parse;
    assert.equal(serialize(decode(compact.html)),serialize(decode(read.html)));
    assert.ok(compact.html.length<read.html.length);
    assert.match(compact.html,/<span class="inside">/);
    assert.match(compact.html,/const x = '<input required="">';/);
  }
  assert.equal(compileHTML('<nb-card><!--marker--></nb-card>').html,'<section class="nb-card"><!--marker--></section>');
});

test('source fast path preserves HTML-decoded static parameters', async t => {
  const {write,create,read} = setup(t);
  write(first,'<nb-use src="../field.html" label="Tea"></nb-use>');
  write('field.html','<span title="&#123;{nb:label}}">&#123;{nb:label}}</span>');
  await create().build();
  assert.match(read('dist/a.html'),/<span title="Tea">Tea<\/span>/);
  assert.throws(()=>compileHTML('&#123;{nb:missing}}'),{code:'NB4001'});
});

test('CLI preset respects explicit CLI and JSON values, check is read-only', t => {
  const {cwd,put,read,path} = setup(t);
  put('netbaui.config.json','{"htmlMode":"readable","minify":false}');
  const cli = fileURLToPath(new URL('../src/cli.mjs',import.meta.url));
  const run = (...args) => {
    const r = spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
  };
  run('check','--optimize');
  assert.ok(!fs.existsSync(path('dist')));
  run('build','--optimize');
  assert.match(read('dist/a.html'),/href="_netba\/styles-shared.css"/);
  run('build','--optimize','--html-mode','compact','--css-mode','full','--minify','--js-mode','modules');
  assert.match(read('dist/a.html'),/href=_netba\/netbaui.min.css/);
});

test('CSS groups deduplicate, preserve tokens, handle JS-created nodes and fall back for uncertainty', async t => {
  const {write,create,read} = setup(t);
  write(second,'<button class="nb-button">B</button>');
  write('pages/c.html','<nb-tooltip text="tip">?</nb-tooltip>');
  write('pages/d.html','<script>window.demo = true;</script>');
  const {manifest} = await create({cssMode:'page'}).build();
  const sheets = manifest.pages.map(p=>Object.keys(p.assets).find(path=>path.endsWith('.css')));
  assert.equal(sheets[0],sheets[1]);
  assert.notEqual(sheets[0],sheets[2]);
  const css = read('dist/'+sheets[0]);
  for (const token of ['--nb-color-primary','data-nb-density','data-nb-theme','forced-colors',':focus-visible',':disabled']) assert.ok(css.includes(token));
  assert.doesNotMatch(css,/\.nb-tree/);
  assert.match(read('dist/'+sheets[2]),/\.nb-tooltip/);
  assert.match(read('dist/'+sheets[3]),/\.nb-tree/);
  const shared = create({cssMode:'shared',styles:['advanced','data']});
  const before = await shared.build();
  assert.equal(before.manifest.files.filter(f=>f.path.endsWith('.css')).length,1);
  const content = read('dist/_netba/styles-shared.css');
  for (const cls of ['.nb-tree','.nb-upload','.nb-pagination','.nb-popover','.nb-loading']) assert.ok(content.includes(cls));
  write(second,'<nb-divider></nb-divider>');
  assert.deepEqual((await shared.build({changes:[second]})).rebuilt,[second]);
  assert.match(read('dist/_netba/styles-shared.css'),/\.nb-divider/);
  assert.throws(()=>create({styles:['bogus']}),{code:'NB5002'});
});

test('external edits retain ownership protection even when size and mtime match', async t => {
  const {path,put,read,create,write} = setup(t);
  write(second,'<p>other</p>');
  const app = create();
  const result = await app.build();
  const target = path('dist/b.html');
  const initial = fs.statSync(target);
  const original = read('dist/b.html');
  assert.deepEqual((await app.build({changes:[]})).manifest,result.manifest);
  assert.equal(fs.statSync(target).mtimeMs,initial.mtimeMs);
  put('dist/b.html',original.replace('other','edits'));
  fs.utimesSync(target,initial.atime,initial.mtime);
  write(first,'Changed');
  await assert.rejects(app.build({changes:[first]}),{code:'NB5001'});
  assert.match(read('dist/b.html'),/edits/);
  fs.unlinkSync(target);
  await app.build({changes:[]});
  assert.equal(read('dist/b.html'),original);
  assert.match(read('dist/a.html'),/Changed/);
  put('dist/a.html','do not remove');
  fs.unlinkSync(path('src/'+first));
  await assert.rejects(app.build({changes:[first]}),{code:'NB5001'});
  assert.equal(read('dist/a.html'),'do not remove');
});

test('deterministic differential edits including errors, directory replacement and shared graph changes', async t => {
  const {create,path,src,write,put} = setup(t);
  let seed = 710031;
  const options = {cssMode:'page',jsMode:'shared',minify:true,manifest:true};
  const shell = '<nb-layout src="../layout.html" title="春"><nb-use src="../unit.html" value="茶">🌳</nb-use></nb-layout>';
  const layout = '<!doctype html><html><head><title>{{nb:title}}</title></head><body><nb-include src="nav.html"></nb-include><nb-slot></nb-slot></body></html>';
  write('layout.html',layout);
  write('nav.html','<nb-include src="mark.html"></nb-include>');
  write('mark.html','X');
  write('unit.html','<nb-card title="{{nb:value}}"><nb-slot></nb-slot><nb-slot name="footer">Default</nb-slot></nb-card>');
  write(first,shell);
  write(second,shell);
  write('pages/script.html','<script type="module" src="../start.js"></script><img src="../leaf.svg">');
  write('start.js','import "./common.js";');
  write('common.js','console.log(1)');
  write('leaf.svg','<svg></svg>');
  const app = create(options);
  const compare = async (i,changes) => {
    const {manifest} = await app.build({changes});
    const dir = 'verify'+i;
    const fresh = await create({...options,outDir:dir}).build();
    assert.deepEqual(manifest,fresh.manifest,'seed 710031 step '+i);
    const files = folder=>fs.readdirSync(path(folder),{recursive:true}).filter(f=>fs.statSync(path(folder+'/'+f)).isFile()).sort();
    assert.deepEqual(files('dist'),files(dir));
    for (const f of files(dir)) assert.deepEqual(fs.readFileSync(path('dist/'+f)),fs.readFileSync(path(dir+'/'+f)),f);
  };
  await compare(0);
  for (let i=1;i<=32;i++) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    const [file,value] = [
      ['mark.html','<nb-tag>秋'+i+'</nb-tag>'],['leaf.svg','<svg>'+i+'</svg>'],
      ['common.js','console.log('+i+')'],[first,shell.replace('春','茶'+i)],
      ['pages/nested/c.html','<nb-input label="Label'+i+'"></nb-input>'],
      ['layout.html',layout.replace('<body>','<body>'+i)],['unit.html','<nb-card><nb-slot></nb-slot>'+i+'</nb-card>'],
      [second,'<nb-tooltip text="text">'+i+'</nb-tooltip>']
    ][seed%8];
    if (i === 14) {
      write('mark.html','<nb-broken></nb-broken>');
      await assert.rejects(app.build({changes:['mark.html']}),{code:'NB1001'});
      write('mark.html','Corrected');
    }
    write(file,value);
    await compare(i,[file,...(i===14?['mark.html']:[])]);
  }
  fs.renameSync(src('pages/nested'),src('pages/moved'));
  await compare(33,['pages/nested','pages/moved']);
  put('netbaui.config.json','{"htmlMode":"compact","base":"/new/"}');
  await compare(34,[]);
  app.dispose();
  assert.deepEqual(app.stats(),{sources:0,resources:0,pages:0,edges:0,outputs:0});
  await assert.rejects(app.build(),{code:'NB5002'});
});

test('watcher follows atomic writes, edits during a build, syntax recovery and config changes', {timeout:15000}, async t => {
  const {create,write,src,path,read,put} = setup(t);
  const app = create();
  let release, pending = new Promise(resolve=>{release=resolve;});
  let active = 0, max = 0, started;
  const entered = new Promise(resolve=>{started=resolve;});
  const events = new EventTarget();
  const watcher = watchProject({config:app.config,async build(args) {
    max = Math.max(++active,max);
    try {
      const result = await app.build(args);
      if (pending) { started(); await pending; pending = null; }
      return result;
    } finally { active--; }
  }},error=>events.dispatchEvent(new CustomEvent('built',{detail:error})),25);
  t.after(() => watcher.close());
  const next = step => new Promise((resolve,reject) => {
    const timer = setTimeout(()=>reject(Error('Missing watch event for ' + step)),2500);
    events.addEventListener('built',e=>{ clearTimeout(timer); resolve(e.detail); },{once:true});
  });
  try {
    await entered;
    write('pages/temp','New');
    fs.renameSync(src('pages/temp'),src(first));
    release();
    await watcher.ready;
    await next('atomic source replacement');
    assert.match(read('dist/a.html'),/New/);
    for (const base of ['a','b']) {
      const complete = next('config '+base);
      put('tmp.json',JSON.stringify({base:'/'+base+'/'}));
      fs.renameSync(path('tmp.json'),path('netbaui.config.json'));
      assert.equal(await complete,null);
      assert.ok(read('dist/a.html').includes('/'+base+'/'));
    }
    const broken = next('invalid config');
    put('netbaui.config.json','{\n  "cssMode": "bad"\n}');
    assert.equal((await broken).line,2);
    const done = next('config recovery');
    put('netbaui.config.json','{}');
    assert.equal(await done,null);
    assert.equal(max,1);
  } finally { watcher.close(); }
});

test('concurrent watchers reconcile same-size atomic saves while the first build is pending', {timeout:10000}, async t => {
  // Reproduce missing and partial FSEvents notifications without relying on timing.
  const events = new Map();
  if (process.platform === 'darwin') {
    const watch = t.mock.method(fs,'watch',(root,options,notify) => {
      events.set(root,notify);
      return Object.assign(new EventEmitter(),{close:()=>events.delete(root)});
    });
    syncBuiltinESMExports();
    t.after(()=>{watch.mock.restore(); syncBuiltinESMExports();});
  }
  await Promise.all(Array.from({length:5},async (_,index)=>{
    const {create,write,src,read} = setup(t);
    const app = create();
    let builds = 0;
    const updated = Promise.withResolvers();
    const watcher = watchProject({config:app.config,dispose:app.dispose,async build(args) {
      const result = await app.build(args);
      if (++builds === 1) {
        write('pages/temp','<nb-button>'+index+'</nb-button>');
        fs.renameSync(src('pages/temp'),src(first));
        if (index % 2) events.get(app.config.src)?.('rename','pages/temp');
      }
      return result;
    }},error=>{
      if (error) updated.reject(error);
      else if (builds > 1) updated.resolve();
    },25);
    t.after(watcher.close);
    await watcher.ready;
    await updated.promise;
    assert.ok(read('dist/a.html').includes('>'+index+'</button>'));
    watcher.close();
    assert.equal(app.stats().pages,0);
  }));
  assert.equal(events.size,0);
});

test('nested resource errors refer to the current importer and original source location', async t => {
  const {write,create,src} = setup(t);
  write(first,'<script type="module" src="../app.js"></script>');
  write(second,'<script type="module" src="../app.js"></script>');
  write('app.js','// common\nimport "./missing.js";');
  write('missing.js','export const x=1;');
  const app = create();
  await app.build();
  fs.unlinkSync(src(first));
  fs.unlinkSync(src('missing.js'));
  await assert.rejects(app.build({changes:[first,'missing.js']}),error => {
    assert.equal(error.code,'NB2001');
    assert.match(error.message,/app.js:2:9.*missing.js.*\n.*import.*\n.*pages\/b.html → app.js/);
    return true;
  });
});

test('failed publication rolls back replaced files and the private state', async t => {
  const {write,read,create,path} = setup(t);
  write(second,'initial B');
  const app = create({manifest:true});
  await app.build();
  const snapshot = () => ['dist/a.html','dist/b.html','dist/netbaui-manifest.json','.dist.netbaui-state.json'].map(read);
  const before = snapshot();
  write(first,'new A');
  write(second,'new B');
  // The Rust publication unit test injects a failure during rename. Exercise
  // the same state/retry contract across the API with a real ownership conflict.
  fs.writeFileSync(path('dist/b.html'),'external edit');
  await assert.rejects(app.build({changes:[first,second]}),{code:'NB5001'});
  assert.equal(read('dist/b.html'),'external edit');
  fs.writeFileSync(path('dist/b.html'),before[1]);
  assert.deepEqual(snapshot(),before);
  await app.build({changes:[]});
  assert.match(read('dist/a.html'),/new A/);
  assert.match(read('dist/b.html'),/new B/);
});
