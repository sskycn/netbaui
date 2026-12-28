import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, rmSync, symlinkSync, renameSync } from 'node:fs';
import { project, version } from '../src/index.mjs';
import { preview, watchProject } from '../src/dev.mjs';

function fixture(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(),'netba-project-')));
  t.after(() => rmSync(cwd,{recursive:true,force:true}));
  const path = name => join(cwd,name);
  function put(name,content) {
    mkdirSync(dirname(path(name)),{recursive:true});
    writeFileSync(path(name),content);
  }
  const read = name => readFileSync(path(name),'utf8');
  return {cwd,path,put,read,src:(name,data) => put('src/'+name,data),app:options => project({cwd,...options})};
}
const page = 'pages/index.html';
const layout = '<!doctype html><html><head><title>{{nb:title}}</title></head><body><nb-include src="nav.html"></nb-include><nb-slot></nb-slot><footer><nb-slot name="foot">Fallback</nb-slot></footer></body></html>';
const layoutPage = body => '<nb-layout src="../layouts/base.html" title="Plot">'+body+'</nb-layout>';
const use = '<nb-use src="../components/card.html" name="&lt;茶&gt; &amp; &quot;">A<nb-slot name="footer">B</nb-slot></nb-use>';

test('layouts, nested includes, component projections, parameter escaping and fallbacks', async t => {
  const {src,read,app} = fixture(t);
  src('layouts/base.html',layout);
  src('layouts/nav.html','<nb-include src="logo.html"></nb-include>');
  src('layouts/logo.html','<strong>{{nb:title}}</strong>');
  src('components/card.html','<nb-card><nb-use src="name.html" text="{{nb:name}}"></nb-use><nb-slot></nb-slot><nb-slot name="footer"></nb-slot></nb-card>');
  src('components/name.html','<i title="{{nb:text}}">{{nb:text}}</i><nb-input label="X"></nb-input>');
  src(page,layoutPage(use.repeat(2)));
  src('pages/a.html',layoutPage('<nb-slot name="foot">Own</nb-slot>'));
  await app().build();
  const output = read('dist/index.html');
  assert.match(output,/<title>Plot<\/title>.*<strong>Plot<\/strong>/);
  assert.match(output,/&quot;">&lt;茶&gt; &amp; "<\/i>/);
  assert.match(output,/id="nb-1".*A<\/div><footer class="nb-card-footer">B.*id="nb-2"/);
  assert.match(output,/<footer>Fallback<\/footer>/);
  assert.match(read('dist/a.html'),/<footer>Own<\/footer>/);
  assert.doesNotMatch(output,/<nb-/);
});

test('errors identify the originating fragment and guard include paths and limits', async t => {
  const {path,src,app} = fixture(t);
  src(page,'<nb-include src="../a.html"></nb-include>');
  src('a.html','<nb-include src="b.html"></nb-include>');
  const fails = (code,options) => assert.rejects(app(options).build(),{code});
  await fails('NB2001');
  src('b.html','\n  <nb-missing></nb-missing>');
  await assert.rejects(app().build(),e => {
    assert.match(e.message,/b.html:2:3 error NB1001.*\n.*nb-missing.*\n.*pages\/index.html → a.html → b.html/);
    return true;
  });
  src('b.html','<nb-include src="a.html"></nb-include>');
  await fails('NB2002');
  await fails('NB2004',{depth:2});
  await fails('NB2004',{maxBytes:30});
  for (const ref of ['../../x.html','/etc/x.html','https://local/x.html','link.html','a.txt']) {
    if (ref === 'link.html') symlinkSync(path('src/a.html'),path('src/link.html'));
    src('b.html','<nb-include src="'+ref+'"></nb-include>');
    await fails('NB2003');
  }
  src('b.html','<nb-input id="x"></nb-input>');
  src(page,'<nb-include src="../a.html"></nb-include>'.repeat(2));
  await fails('NB3001');
});

test('unknown slots, unsafe substitutions and missing parameters fail closed', async t => {
  const {src,app} = fixture(t);
  src(page,use);
  for (const [body,code] of [
    ['{{nb:missing}}','NB4001'],['<nb-slot></nb-slot>','NB4002'],['<nb-slot></nb-slot>'.repeat(2),'NB4002'],
    ['<b onclick="{{nb:name}}"></b>','NB4003'],['<a href="javascript:{{nb:name}}">Bad</a>','NB4003'],
    ['<nb-include src="{{nb:name}}"></nb-include>','NB4003']
  ]) {
    src('components/card.html',body);
    await assert.rejects(app().build(),{code});
  }
});

test('nested assets retain URL suffixes and relative CSS, module and page dependencies', async t => {
  const {src,read,app,cwd} = fixture(t);
  src('pages/deep/a.html','<nb-include src="../../parts/bar.html"></nb-include>');
  src(page,'<img src="../images/a.svg">');
  src('parts/bar.html','<a href="../pages/index.html?x=1#b">Home</a><a href="#b">B</a><a href="https://example.org/">X</a>'+
    '<video poster="../images/a.svg#hi"></video><img srcset="../images/a.svg 1x, ../images/b.svg?v=2 2x">'+
    '<link rel="stylesheet" href="../css/main.css"><script type="module" src="../js/start.js"></script>');
  src('css/main.css','@import "./font.css"; body { background:url(../images/a.svg#test) }');
  src('css/font.css','@font-face{font-family:a;src:url(../fonts/x.woff2)}');
  for (const f of ['images/a.svg','images/b.svg','fonts/x.woff2','extra.bin']) src(f,'sample');
  src('js/start.js','import { dialog } from "@netba/ui/components/dialog"; import "./shared.js"; console.log(dialog);');
  src('js/shared.js','export const x = 1;');
  const settings = {base:'/team/',modules:['select'],extra:['extra.bin'],manifest:true};
  const {manifest} = await app(settings).build();
  const output = read('dist/deep/a.html');
  assert.match(output,/\/team\/index.html\?x=1#b.*href="#b".*https:\/\/example.org\//);
  assert.match(output,/\/team\/images\/a.svg#hi.*\/team\/images\/a.svg 1x, \/team\/images\/b.svg\?v=2 2x/);
  assert.match(read('dist/js/start.js'),/\.\.\/_netba\/components\/dialog.js/);
  for (const path of ['js/shared.js','images/a.svg','css/font.css','fonts/x.woff2','extra.bin','_netba/components/select.js','_netba/core/dom.js']) {
    assert.equal(manifest.files.filter(f => f.path === path).length,1,path);
  }
  assert.deepEqual(JSON.parse(read('dist/netbaui-manifest.json')),manifest);
  assert.ok(!read('dist/netbaui-manifest.json').includes(cwd));
  assert.deepEqual((await app({...settings,outDir:'clean'}).build()).manifest,manifest);
  for (const {path} of manifest.files) assert.equal(read('dist/'+path),read('clean/'+path));
});

test('auto, full and manual generation separate script-free pages, shared imports and application options', async t => {
  const {src,app,read,path} = fixture(t);
  src(page,'<nb-button open="x">A</nb-button>'.repeat(2)+'<nb-dialog id="x" title="X"></nb-dialog>');
  src('pages/data.html','<nb-table id="t"><nb-column field="id"></nb-column></nb-table><script type="module" src="../go.js"></script>');
  src('go.js','import {tOptions} from "@netba/options"; console.log(tOptions);');
  src('pages/b.html','<nb-card></nb-card>');
  const {manifest} = await app().build();
  assert.equal(read('dist/index.init.js').match(/import /g).length,1);
  assert.match(read('dist/go.js'),/\.\/data.options.js/);
  assert.match(read('dist/data.options.js'),/export const tOptions/);
  assert.equal(manifest.pages.find(p => p.html === 'b.html').scriptFree,true);
  assert.ok(!existsSync(path('dist/_netba/components/drawer.js')));
  await app({assetMode:'full',minify:true}).build();
  assert.ok(existsSync(path('dist/_netba/declarative.js')));
  assert.ok(existsSync(path('dist/_netba/netbaui.min.css')));
  assert.ok(!existsSync(path('dist/_netba/netbaui.css')));
  await app({manual:true}).build();
  assert.doesNotMatch(read('dist/index.html'),/<script/);
  assert.ok(!existsSync(path('dist/index.init.js')));
  assert.ok(!existsSync(path('dist/_netba/declarative.js')));
});

test('output ownership protects inputs, user files and externally modified outputs', async t => {
  const {path,put,src,app,read} = fixture(t);
  src(page,'<p>A</p>');
  put('dist/notes','keep');
  put('dist/index.html','mine');
  assert.throws(() => app({outDir:'src/dist'}),{code:'NB5001'});
  assert.throws(() => app({outDir:'.'}),{code:'NB5001'});
  symlinkSync(path('dist'),path('link'));
  assert.throws(() => app({outDir:'link'}),{code:'NB5001'});
  await assert.rejects(app().build(),{code:'NB5001'});
  assert.equal(read('dist/index.html'),'mine');
  rmSync(path('dist/index.html'));
  await app().build();
  assert.equal(read('src/'+page),'<p>A</p>');
  put('dist/index.html','changed');
  src(page,'<p>B</p>');
  await assert.rejects(app().build(),{code:'NB5001'});
  assert.equal(read('dist/index.html'),'changed');
  assert.equal(read('dist/notes'),'keep');
  src('pages/other.html','<script type="module" src="../index.init.js"></script>');
  src('index.init.js','console.log(1)');
  src(page,'<nb-tooltip text="X">?</nb-tooltip>');
  await assert.rejects(app().build(),/Two outputs/);
});

test('incremental edits, reverse page links, removal and recovery match clean bytes', async t => {
  const {path,src,app,read} = fixture(t);
  src('layouts/base.html',layout);
  src('layouts/nav.html','<a href="../pages/index.html">Home</a>');
  src('components/card.html','<nb-include src="logo.html"></nb-include>');
  src('components/logo.html','<img src="a.svg">');
  src('components/a.svg','X');
  const card = '<nb-use src="../components/card.html"></nb-use>';
  const b = 'pages/b.html', c = 'pages/c.html';
  src(page,layoutPage(card));
  src(b,layoutPage('B'));
  src(c,'C');
  const {build} = app({manifest:true});
  const edit = async (name,value) => {
    src(name,value);
    return (await build({changes:[name]})).rebuilt;
  };
  assert.deepEqual((await build()).rebuilt,[b,c,page]);
  assert.deepEqual(await edit(page,layoutPage(card+'!')),[page]);
  assert.deepEqual(await edit('unused.txt','Y'),[]);
  assert.deepEqual(await edit('components/a.svg','Y'),[page]);
  assert.deepEqual(await edit('layouts/nav.html','<a href="../pages/index.html">Index</a>'),[b,page]);
  assert.deepEqual(await edit('components/logo.html','<b>Logo</b>'),[page]);
  assert.ok(!existsSync(path('dist/components/a.svg')));
  const before = read('dist/netbaui-manifest.json');
  src(c,'changed');
  src(page,'<nb-wrong></nb-wrong>');
  await assert.rejects(build({changes:[c,page]}),{code:'NB1001'});
  assert.equal(read('dist/netbaui-manifest.json'),before);
  assert.deepEqual(await edit(page,layoutPage('OK')),[c,page]);
  assert.deepEqual(await edit('components/logo.html','unused'),[]);
  renameSync(path('src/'+c),path('src/pages/d.html'));
  assert.deepEqual((await build({changes:[c,'pages/d.html']})).rebuilt,['pages/d.html']);
  assert.ok(!existsSync(path('dist/c.html')));
  rmSync(path('src/'+page));
  await assert.rejects(build({changes:[page]}),{code:'NB2001'});
  const result = await edit('layouts/nav.html','Index');
  assert.deepEqual(result,[b]);
  assert.ok(!existsSync(path('dist/index.html')));
  const fresh = await app({outDir:'clean',manifest:true}).build();
  for (const {path} of fresh.manifest.files) assert.equal(read('dist/'+path),read('clean/'+path));
  assert.equal(read('dist/netbaui-manifest.json'),read('clean/netbaui-manifest.json'));
});

test('real watcher coalesces rapid edits, handles errors and releases the preview', {timeout:12000}, async t => {
  const {src,app,read} = fixture(t);
  src(page,'First');
  const application = app({base:'/farm/'});
  const updates = new EventTarget();
  const next = () => new Promise(resolve => updates.addEventListener('update',e => resolve(e.detail),{once:true}));
  const watcher = watchProject(application,error => updates.dispatchEvent(new CustomEvent('update',{detail:error})));
  const server = preview({...application.config,port:0});
  try {
    await Promise.all([once(server,'listening'),watcher.ready]);
    const url = 'http://127.0.0.1:' + server.address().port;
    assert.equal((await fetch(url+'/src/pages/index.html')).status,404);
    assert.match(await (await fetch(url+'/farm/')).text(),/First/);
    const failed = next();
    src(page,'<nb-not-real></nb-not-real>');
    assert.equal((await failed).code,'NB1001');
    assert.match(read('dist/index.html'),/First/);
    const recovered = next();
    for (let i=0;i<20;i++) src(page,'Edit '+i);
    assert.equal(await recovered,null);
    assert.match(read('dist/index.html'),/Edit 19/);
  } finally {
    watcher.close();
    server.close();
  }
});

test('CLI scaffolds without replacement, reports, validates and compiles independently', t => {
  const {cwd,read,put,path} = fixture(t);
  const cli = fileURLToPath(new URL('../src/cli.mjs',import.meta.url));
  function run(args,expected = 0) {
    const result = spawnSync(process.execPath,[cli,...args.split(' ')],{cwd,encoding:'utf8'});
    assert.equal(result.status,expected,result.stderr);
    return result.stdout + result.stderr;
  }
  assert.match(run('--help'),/compile/);
  assert.equal(run('--version').trim(),version);
  run('init');
  assert.match(run('init',1),/NB5001/);
  run('check');
  assert.match(run('analyze'),/No JS: index.html/);
  assert.ok(!existsSync(path('dist')));
  run('build --manifest --minify');
  assert.ok(existsSync(path('dist/netbaui-manifest.json')));
  run('compile src/pages/index.html -o output/single.html');
  assert.match(read('output/single.html'),/nb-button-primary/);
  put('netbaui.config.json','{"unsupported":0}');
  assert.match(run('check',1),/NB5002/);
  put('netbaui.config.json','{');
  assert.match(run('build',1),/NB5002/);
  assert.match(run('compile',1),/compiler/);
});

test('standalone example graph has no tooling, machine paths or unresolved directives', async t => {
  const {cwd,read} = fixture(t);
  const config = fileURLToPath(new URL('../examples/netbaui.config.json',import.meta.url));
  const {manifest} = await project({config,outDir:join(cwd,'site')}).build();
  assert.equal(manifest.pages.length,11);
  assert.deepEqual(manifest.pages.filter(p => p.scriptFree).map(p => p.html),
    ['index.html','native.html','static/about.html','static/index.html']);
  for (const entry of manifest.files) {
    const value = read('site/'+entry.path);
    assert.ok(!value.includes(dirname(config)));
    assert.doesNotMatch(value,/parse5|node:fs|node_modules|@netba\/(ui|options)|<nb-|{{nb:/);
    assert.equal(Buffer.byteLength(value),entry.bytes);
  }
  const docs = readFileSync(new URL('../../docs/compiler-components.md',import.meta.url),'utf8');
  assert.ok(docs.includes(read('site/index.html')));
  const fixtures = JSON.parse(readFileSync(new URL('./mappings.json',import.meta.url)));
  for (const {source,html} of Object.values(fixtures)) {
    assert.ok(docs.includes(source));
    assert.ok(docs.includes(html));
  }
});
