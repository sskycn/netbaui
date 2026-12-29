import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { parseFragment } from '../review/dom.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { readdirSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, rmSync, symlinkSync, renameSync } from 'node:fs';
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

for (const [template, directory, count, name, content] of [
  ['shell', 'shell', 1, 'about', /项目简介/],
  ['admin', 'console', 9, 'reports', /本月报表/]
]) {
  test(template + ' init ships the editable sources and the documented extension works', t => {
    const {cwd, path, read, put} = fixture(t);
    const cli = fileURLToPath(new URL('../src/cli.mjs',import.meta.url));
    const run = (...args) => {
      const result = spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      return result.stdout;
    };
    assert.match(run('--help'), /--template minimal\|shell\|admin/);
    put('.gitignore','keep\n');
    put('package.json','{}');
    run('init','--template='+template);
    assert.equal(read('.gitignore'),'keep\n');
    assert.equal(read('package.json'),'{}');
    const example = fileURLToPath(new URL('../../examples/applications/'+directory+'/src/',import.meta.url));
    assert.equal(read('APP-SHELL.md'),readFileSync(join(example,'../APP-SHELL.md'),'utf8'));
    const files = dir => readdirSync(dir,{recursive:true}).sort();
    assert.deepEqual(files(path('src')),files(example));
    for (const file of files(example).filter(file => /\.(html|js|css)$/.test(file))) {
      assert.equal(read('src/'+file),readFileSync(join(example,file),'utf8'),file);
    }
    assert.ok(run('check').includes('Verified '+count+' pages'));
    assert.ok(!existsSync(path('dist')));
    const [link, page] = [...read('APP-SHELL.md').matchAll(/```html\n([\s\S]+?)\n```/g)].map(match => match[1]);
    const menu = 'src/layouts/menu.html';
    put(menu,read(menu).replace('</nb-menu>',link+'\n</nb-menu>'));
    put('src/pages/'+name+'.html',page);
    assert.ok(run('build').includes('Verified '+(count+1)+' pages'));
    assert.match(read('dist/index.html'), new RegExp('href="?'+name+'\\.html'));
    const output = read('dist/'+name+'.html');
    assert.match(output, content);
    assert.match(output, new RegExp('data-section="?'+name));
  });
}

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

test('nested URLs, suffixed ESM, dependency keys and preview agree with the deployed tree', async t => {
  const {app,src,read,path} = fixture(t);
  const entry = 'pages/team/deep/a b.html';
  src(entry,'<nb-include src="../../../parts/heading.html"></nb-include>'+
    '<nb-tooltip text="More">?</nb-tooltip><nb-select id="tea" searchable></nb-select>');
  src('parts/heading.html','<a href="../pages/index.html?q=%23#list">Back</a>'+
    '<a href="/keep?q=1#x">Root</a><a href="//example.org/logo">CDN</a>'+
    '<link rel="stylesheet" href="../css/a.css"><video poster="../assets/茶%20%23.svg"></video>'+
    '<img srcset="../assets/茶%20%23.svg 1x, ../assets/logo.svg 2x" src="../assets/茶%20%23.svg?x=1#y"><script type="module" src="../js/app.js?m=1#start"></script>');
  src(page,'Home');
  src('assets/茶 #.svg','<svg/>');
  src('assets/logo.svg','<svg/>');
  src('css/a.css','@import "./theme.css?v=1";');
  src('css/theme.css','body{background:url("../assets/茶%20%23.svg#logo")}');
  src('js/app.js','import "./.local.js"; import {teaOptions} from "@netba/options";'+
    'export const load = async () => [teaOptions.searchable,(await import("../other/a%20b.js?v=1#x")).value];');
  src('js/.local.js','export const hidden = 1;');
  src('other/a b.js','export const value = 42;');
  for (const base of ['', '/', '/console/', '/team/netba/']) {
    const options = {base,manifest:true,jsMode:'shared'};
    const builder = app(options);
    const {manifest} = await builder.build();
    const record = manifest.pages.find(p => p.entry === entry);
    assert.equal(record.html,'team/deep/a b.html');
    assert.deepEqual(record.links,[page]);
    assert.ok(record.dependencies.includes('other/a b.js'));
    assert.doesNotMatch(read('dist/netbaui-manifest.json'),/\\|%5c/i);
    const html = read('dist/'+record.html);
    const nodes = parseFragment(html).childNodes;
    const attribute = (tag,name) => nodes.find(n => n.tagName === tag).attrs.find(a => a.name === name).value;
    const prefix = base || '../../';
    for (const ref of ['index.html?q=%23#list','_netba/netbaui.css','assets/%E8%8C%B6%20%23.svg?x=1#y','js/app.js?m=1#start']) {
      assert.ok(html.includes(prefix+ref),ref);
    }
    assert.equal(attribute('script','src'),(base ? base+'team/deep/' : '')+'a%20b.init.js');
    assert.equal(attribute('video','poster'),prefix+'assets/%E8%8C%B6%20%23.svg');
    assert.equal(attribute('img','srcset'),prefix+'assets/%E8%8C%B6%20%23.svg 1x, '+prefix+'assets/logo.svg 2x');
    assert.ok(read('dist/css/a.css').includes('theme.css?v=1'));
    assert.ok(read('dist/css/theme.css').includes('../assets/茶%20%23.svg#logo'));
    assert.match(html,/href="\/keep\?q=1#x".*href="\/\/example.org\/logo"/);
    const js = read('dist/js/app.js');
    for (const ref of ['./.local.js','../other/a%20b.js?v=1#x','../team/deep/a%20b.options.js']) assert.ok(js.includes(ref),js);
    assert.match(read('dist/team/deep/a b.init.js'),/\.\.\/\.\.\/_netba\/components\/tooltip\.js/);
    if (!base) {
      const entryModule = await import(pathToFileURL(path('dist/js/app.js')));
      assert.deepEqual(await entryModule.load(),[true,42]);
    }
    const server = preview({...builder.config,port:0});
    try {
      await once(server,'listening');
      const root = 'http://127.0.0.1:'+server.address().port+(base || '/');
      const address = new URL('team/deep/a%20b.html',root);
      assert.equal(await (await fetch(address)).text(),html);
      for (const {path} of manifest.files) {
        const address = new URL(path.split('/').map(encodeURIComponent).join('/'),root);
        assert.equal((await fetch(address)).status,200,path);
      }
      for (const [,ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        if (ref.startsWith('/keep') || ref.startsWith('//')) continue;
        assert.equal((await fetch(new URL(ref,address))).status,200,ref);
      }
    } finally { server.close(); server.closeAllConnections(); }
    src('other/a b.js','export const value = '+(base.length+1)+';');
    src('css/theme.css','body{background:url("../assets/茶%20%23.svg#logo"); padding:'+base.length+'px}');
    const updated = await builder.build({changes:[join('other','a b.js'),join('css','theme.css')]});
    assert.deepEqual(updated.rebuilt,[entry]);
    const cleanDir = 'clean-'+base.length;
    assert.deepEqual(updated.manifest,(await app({...options,outDir:cleanDir}).build()).manifest);
    for (const {path} of updated.manifest.files) assert.equal(read('dist/'+path),read(cleanDir+'/'+path),path);
  }
});

test('nested shared JS chunks use portable logical names through replacement and retirement', async t => {
  const {app,src,read,path} = fixture(t);
  for (const id of ['one','two']) {
    src('pages/'+id+'/index.html','<script type="module" src="../../scripts/'+id+'/app.js"></script>');
    src('scripts/'+id+'/app.js','import { value } from "../shared.js"; console.log(value);');
  }
  const common = 'scripts/shared.js';
  src(common,'export const value = {revision:1};');
  const builder = app({jsMode:'shared',manifest:true});
  const first = await builder.build();
  const chunk = first.manifest.files.find(f => f.path.startsWith('_netba/chunks/')).path;
  for (const page of first.manifest.pages) {
    assert.ok(Object.hasOwn(page.assets,chunk));
    assert.ok(page.dependencies.includes(common));
  }
  assert.ok(read('dist/scripts/one/app.js').includes('../../'+chunk));
  src(common,'export const value = {revision:2};');
  const changed = await builder.build({changes:[join('scripts','shared.js')]});
  assert.deepEqual(changed.rebuilt,['pages/one/index.html','pages/two/index.html']);
  assert.ok(!existsSync(path('dist/'+chunk)));
  assert.deepEqual(changed.manifest,(await app({jsMode:'shared',manifest:true,outDir:'fresh'}).build()).manifest);
});

test('single-file builds retain unrelated owned output and canonical module paths', async t => {
  const {app,src,read} = fixture(t);
  src('docs/first.html','<nb-button>Static</nb-button>');
  src('docs/second.html','<nb-tooltip text="Help">?</nb-tooltip>');
  const compile = name => app({input:join('src','docs',name+'.html'),
    output:join('public','nested',name+'.html')}).build();
  const first = await compile('first');
  const retained = read('public/nested/first.html');
  assert.deepEqual(first.rebuilt,['docs/first.html']);
  assert.equal(first.manifest.pages[0].scriptFree,true);
  assert.ok(!first.manifest.files.some(f => f.path.endsWith('.js')));
  await compile('second');
  assert.equal(read('public/nested/first.html'),retained);
  assert.ok(read('public/nested/second.init.js').includes('./_netba/components/tooltip.js'));
  const state = JSON.parse(read('public/.nested.netbaui-state.json'));
  assert.equal(state.source,'../src');
  assert.ok(Object.hasOwn(state.files,'first.html'));
  assert.ok(Object.hasOwn(state.files,'_netba/components/tooltip.js'));
});

test('case-only page renames preserve ownership across incremental and cold builds', async t => {
  const { src, path, read, put, app } = fixture(t);
  src('pages/Farm.html', '<nb-button>Save</nb-button>');
  const builder = app();
  await builder.build();
  const before = read('dist/Farm.html');
  renameSync(path('src/pages/Farm.html'), path('src/pages/farm.html'));
  if (!existsSync(path('dist/farm.html'))) {
    // A distinct destination on a case-sensitive filesystem is never ours.
    put('dist/farm.html', 'unmanaged');
    await assert.rejects(app().build(), { code: 'NB5001' });
    assert.equal(read('dist/farm.html'), 'unmanaged');
    assert.equal(read('dist/Farm.html'), before);
    rmSync(path('dist/farm.html'));
  }
  await builder.build({ changes: ['pages/Farm.html', 'pages/farm.html'] });
  assert.deepEqual(readdirSync(path('dist')).filter(n => n.toLowerCase() === 'farm.html'), ['farm.html']);
  assert.equal(read('dist/farm.html'), before);
  renameSync(path('src/pages/farm.html'), path('src/pages/Farm.html'));
  await app().build();
  assert.ok(readdirSync(path('dist')).includes('Farm.html'));
  put('dist/Farm.html', 'external edit');
  renameSync(path('src/pages/Farm.html'), path('src/pages/farm.html'));
  await assert.rejects(app().build(), /NB5001/);
  assert.equal(read('dist/Farm.html'), 'external edit');
});
