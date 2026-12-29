// Execute the native binary with an empty PATH from a consumer outside the checkout.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, watch, writeFileSync
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { stylesheet } from '../../../scripts/compiler.mjs';
import { parse, serialize } from '../../review/dom.mjs';
import { analyze, project, version } from '../../src/index.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = resolve(process.env.CARGO_TARGET_DIR || join(root,'compiler/rust/target'));
const work = realpathSync(mkdtempSync(join(tmpdir(),'netbaui-native-')));
after(() => rmSync(work,{recursive:true,force:true}));
const exe = process.platform === 'win32' ? 'netbaui-rs.exe' : 'netbaui-rs';
const binary = join(work,exe);
copyFileSync(process.env.NETBAUI_RS || join(target,'debug',exe),binary);
const ui = join(work,'ui');
mkdirSync(ui);
copyFileSync(join(root,'package.json'),join(ui,'package.json'));
cpSync(join(root,'dist'),join(ui,'dist'),{recursive:true});
const hash = data => createHash('sha256').update(data).digest('hex');

function fixture({production = false} = {}) {
  const cwd = mkdtempSync(join(work,'consumer-'));
  const path = name => join(cwd,name);
  const put = (name,data) => {
    mkdirSync(dirname(path(name)),{recursive:true});
    writeFileSync(path(name),data);
  };
  const src = (name,data) => put('src/'+name,data);
  const read = name => readFileSync(path(name),'utf8');
  const run = (args,error) => {
    // Compatibility fixtures exercise the original explicit presets and the
    // same defaults as Project::open and watch. Production is tested below.
    if (!production && ['build','check','analyze','compile'].includes(args[0]) &&
        !args.includes('--max-compress') && !args.includes('--no-max-compress')) args = [...args,'--no-max-compress'];
    const result = spawnSync(binary,args,{cwd,encoding:'utf8',env:{...process.env,PATH:''},timeout:15000,killSignal:'SIGKILL'});
    assert.equal(result.status,error ? 1 : 0,args.join(' ')+'\n'+(result.error || result.stderr));
    if (error) assert.match(result.stderr,error);
    return result.stdout+result.stderr;
  };
  const manifest = (dir='dist') => JSON.parse(read(dir+'/netbaui-manifest.json'));
  return {cwd,path,put,src,read,run,manifest};
}

function verify(dir,manifest) {
  const expected = new Map(manifest.files.map(f=>[f.path,f]));
  assert.equal(expected.size,manifest.files.length);
  const files = readdirSync(dir,{recursive:true}).filter(f=>statSync(join(dir,f)).isFile())
    .map(f=>f.replaceAll('\\','/')).sort();
  const variants = [...manifest.brotli??[],...manifest.gzip??[]];
  assert.deepEqual(files,[...expected.keys(),...variants.map(f=>f.path),'netbaui-manifest.json'].sort());
  for (const {path,bytes,hash:digest} of variants) {
    assert.match(path,/\.(br|gz)$/);
    const original = path.slice(0,-3);
    assert.ok(bytes < expected.get(original).bytes,path);
    const compressed = readFileSync(join(dir,path));
    assert.equal(compressed.length,bytes);
    assert.equal(hash(compressed),digest);
    assert.deepEqual((path.endsWith('.br') ? brotliDecompressSync : gunzipSync)(compressed),readFileSync(join(dir,original)),path);
  }
  const totals = {html:0,css:0,js:0,other:0};
  for (const {path,bytes,hash:digest} of expected.values()) {
    const data = readFileSync(join(dir,path));
    assert.equal(data.length,bytes,path);
    assert.equal(hash(data),digest,path);
    const type = /\.html?$/i.test(path) ? 'html' : /\.css$/i.test(path) ? 'css' : /\.[cm]?js$/i.test(path) ? 'js' : 'other';
    totals[type] += bytes;
    if (type!=='other') assert.doesNotMatch(data.toString(),/parse5|node:fs|node_modules|@netba\/(ui|options)|<nb-|{{nb:/);
  }
  assert.deepEqual(totals,manifest.totals);
}

async function compare(f,cli=[],settings={}) {
  const {manifest:node} = await project({cwd:f.cwd,outDir:'reference',manifest:true,...settings}).build();
  f.run(['build','--manifest',...cli]);
  const native = f.manifest();
  assert.equal(native.version,version);
  assert.deepEqual(native.pages,node.pages);
  assert.deepEqual(native.files.map(file=>file.path),node.files.map(file=>file.path));
  for (const {path} of node.files) {
    if (/\.[cm]?js$/.test(path) && (settings.minify!==false || !/\.(init|options)\.js$/.test(path))) continue;
    if (path.startsWith('_netba/styles-') && !path.startsWith('_netba/styles-all.')) {
      // Normalize formatting and declaration order with one printer on both sides.
      const normalize = dir => stylesheet(f.path(dir+'/'+path)).min;
      assert.deepEqual(normalize('dist'),normalize('reference'),path);
      continue;
    }
    if (path.endsWith('.css') && !path.startsWith('_netba/')) continue;
    assert.deepEqual(readFileSync(f.path('dist/'+path)),readFileSync(f.path('reference/'+path)),path);
  }
  verify(f.path('dist'),native);
  const report = f.run(['analyze',...cli]);
  assert.ok(report.endsWith(analyze(native)+'\n'),report.slice(0,240));
  return native;
}

test('portable build, check, analyze and Node → Rust → Node ownership handoff',async () => {
  const f = fixture();
  cpSync(join(root,'compiler/examples/src'),f.path('src'),{recursive:true});
  f.put('netbaui.config.json',JSON.stringify({manifest:true,minify:true}));
  assert.equal(f.run(['--version']).trim(),version);
  assert.match(f.run(['--help']),/compile/);
  f.run(['check']);
  f.run(['analyze']);
  assert.ok(!existsSync(f.path('dist')) && !existsSync(f.path('.dist.netbaui-state.json')));
  const first = await compare(f);
  assert.equal(first.pages.length,11);
  assert.equal(first.pages.flatMap(p=>p.components).length,92);
  assert.deepEqual(first.pages.filter(p=>p.scriptFree).map(p=>p.html),
    ['index.html','native.html','static/about.html','static/index.html']);
  const before = statSync(f.path('dist/index.html'),{bigint:true}).mtimeNs;
  f.run(['build']);
  assert.equal(statSync(f.path('dist/index.html'),{bigint:true}).mtimeNs,before);
  f.run(['build','--out-dir','clean']);
  assert.deepEqual(f.manifest('clean'),first);
  const node = await project({cwd:f.cwd}).build();
  assert.deepEqual(node.manifest,f.manifest('reference'));
  f.run(['build']);
  assert.deepEqual(f.manifest(),first);
  await project({cwd:f.cwd}).build();
  assert.deepEqual(f.manifest(),node.manifest);
  for (const [args,options] of [
    [['--no-minify'],{minify:false}],
    [['--asset-mode','full','--html-mode','compact','--base','/team/'],{assetMode:'full',htmlMode:'compact',base:'/team/'}],
    [['--manual'],{manual:true}]
  ]) await compare(f,args,options);
});

test('resolve URLs at the declaring file and preserve real ESM edges and option identity',async () => {
  const f=fixture();
  f.put('netbaui.config.json',JSON.stringify({minify:false,extra:['extra.bin'],modules:['select']}));
  f.src('pages/team/deep/a b.html','<nb-include src="../../../parts/heading.html"></nb-include>'+
    '<nb-tooltip text="More">?</nb-tooltip><nb-select id="tea" searchable></nb-select>');
  f.src('parts/heading.html','<a href="../pages/index.html?q=%23#list">Back</a><a href="/keep">Root</a>'+
    '<link rel="stylesheet" href="../css/a.css"><video poster="../assets/茶%20%23.svg"></video>'+
    '<img srcset="data:image/svg+xml,test 1x, ../assets/logo.svg 2x"><script type="module" src="../js/app.js?m=1#start"></script>');
  f.src('pages/index.html','Home');
  f.src('assets/茶 #.svg','<svg/>');
  f.src('assets/logo.svg','<svg/>');
  f.src('extra.bin',Buffer.from([0,255]));
  f.src('css/a.css','@import "./theme.css?v=1";');
  f.src('css/theme.css','body{background:url("../assets/茶%20%23.svg#logo")}');
  f.src('js/app.js','// import "./missing.js"\nimport "./.local.js"; import {teaOptions} from "@netba/options";'+
    'export {x} from "./export.js"; export * from "./star.js";'+
    'export const load = async () => [teaOptions.searchable,(await import("../other/a%20b.js?v=1#x")).value];');
  f.src('js/.local.js','export const hidden = 1;');
  f.src('js/export.js','export const x = "import(\\"not-a-path\\")";');
  f.src('js/star.js','export const y = 3;');
  f.src('other/a b.js','export const value = 42;');
  for (const base of ['', '/', '/team/app/']) {
    await compare(f,['--base='+base],{base,minify:false});
    const js=f.read('dist/js/app.js');
    for (const ref of ['./.local.js','../other/a%20b.js?v=1#x','../team/deep/a%20b.options.js']) assert.ok(js.includes(ref),js);
    assert.match(f.read('dist/css/a.css'),/theme\.css\?v=1/);
    assert.match(f.read('dist/css/theme.css'),/茶%20%23\.svg#logo/);
  }
  const app=await import(pathToFileURL(f.path('dist/js/app.js')));
  assert.deepEqual(await app.load(),[true,42]);
  assert.equal(app.y,3);
});


test('single-file compilation preserves other owned files and handles configuration-relative paths',()=>{
  const f=fixture();
  f.src('docs/first.html','<nb-button>Static</nb-button>');
  f.src('docs/second.html','<nb-tooltip text="Help">?</nb-tooltip>');
  const compile = name => f.run(['compile','src/docs/'+name+'.html','-o','public/nested/'+name+'.html']);
  compile('first');
  const retained=f.read('public/nested/first.html');
  compile('second');
  assert.equal(f.read('public/nested/first.html'),retained);
  assert.ok(f.read('public/nested/second.init.js').includes('./_netba/components/tooltip.js'));
  const state=JSON.parse(f.read('public/.nested.netbaui-state.json'));
  assert.equal(state.source,'../src');
  assert.ok(Object.hasOwn(state.files,'first.html'));
  f.put('app/demo.html','<nb-card></nb-card>');
  f.run(['compile','app/demo.html','--output','elsewhere/demo.html']);
  f.put('project/app.json',JSON.stringify({src:'../src',pages:'docs',outDir:'build',manifest:true}));
  f.run(['build','--config','project/app.json']);
  assert.equal(f.manifest('project/build').pages.length,2);
});

test('preflight protects unmanaged, edited, stale and symlinked outputs',()=>{
  const f=fixture();
  f.src('pages/a.html','A');
  f.src('pages/b.html','B');
  f.put('dist/notes','owned by the user');
  f.put('dist/a.html','existing');
  for (const out of ['src/dist','.']) f.run(['build','--out-dir',out],/NB5001/);
  f.run(['build'],/NB5001/);
  assert.equal(f.read('dist/a.html'),'existing');
  rmSync(f.path('dist/a.html'));
  f.run(['build','--manifest']);
  const previous = f.read('.dist.netbaui-state.json');
  const before=f.read('dist/a.html');
  const oldB=f.read('dist/b.html');
  f.src('pages/a.html','updated A');
  f.put('dist/b.html',oldB.replace('B','C'));
  rmSync(f.path('src/pages/b.html'));
  for(const cmd of ['check','analyze','build']) f.run([cmd],/NB5001/);
  assert.equal(f.read('.dist.netbaui-state.json'),previous);
  assert.equal(f.read('dist/a.html'),before);
  f.put('dist/b.html',oldB);
  f.run(['build']);
  assert.ok(!existsSync(f.path('dist/b.html')) && !existsSync(f.path('dist/netbaui-manifest.json')));
  assert.equal(f.read('dist/notes'),'owned by the user');
  if(process.platform!=='win32'){
    symlinkSync(f.path('dist'),f.path('link'));
    f.run(['build','--out-dir','link/site'],/NB5001/);
    symlinkSync(f.path('dist/a.html'),f.path('src/picture.jpg'));
    f.src('pages/picture.html','<img src="../picture.jpg">');
    f.run(['build'],/NB2003/);
    rmSync(f.path('src/pages/picture.html'));
  }
  const state=JSON.parse(f.read('.dist.netbaui-state.json'));
  for (const name of ['../outside','a.html/foo','A.html','__proto__']) {
    f.put('.dist.netbaui-state.json',JSON.stringify({...state,files:{...state.files,[name]:hash('x')}}));
    f.run(['build'],/NB5001/);
  }
});

test('invalid settings, conflicts and module diagnostics fail before writing',()=>{
  const f=fixture();
  f.src('pages/a.html','<nb-button>Save</nb-button>');
  for (const args of [['--css-mode','unknown'],['--js-mode','unknown'],['--base','/../'],['--other']]) {
    f.run(['build',...args],/NB5002/);
  }
  for (const value of ['{','{"manual":"0"}','{"extra":["../x"]}','{"unknown":false}','{"maxBytes":0}','{"styles":["bogus"]}']){
    f.put('netbaui.config.json',value);
    f.run(['build'],/netbaui\.config\.json:\d+:\d+ error NB5002/);
  }
  f.put('netbaui.config.json','{}');
  f.put('fake/package.json','{"version":"0.0.0","exports":{}}');
  f.run(['build','--ui-root','fake'],/NB5002/);
  for(const [html,code] of [
    ['<base href="/">',/NB1004/], ['<a href="missing.html">Go</a>',/NB2001/],
    ['<img src="%Q0">',/NB2003/], ['<img src="%2e%2e/%2e%2e/outside">',/NB2003/]
  ]){
    f.src('pages/a.html',html);
    f.run(['build'],code);
  }
  const script='<script type="module" src="../app.js"></script>';
  f.src('pages/a.html',script);
  for(const [js,code] of [
    ['import "package"',/NB2003/], ['import "@netba/ui/auto"',/NB2003/],
    ['import "@netba/options"',/NB3002/], ['import "../outside.js"',/NB2003/],
    ['const =',/app\.js:1:\d+ error NB2005/], ['require("./file.js")',/NB2005/],
    ['// an import\nimport "./missing.js";',/app\.js:2:9.*NB2001.*missing\.js.*\n.*import.*\n.*pages\/a\.html → app\.js/]
  ]) {
    f.src('app.js',js);
    f.run(['build'],code);
  }
  const data='<nb-select searchable></nb-select>'+script;
  f.src('pages/a.html',data);
  f.src('pages/b.html',data);
  f.src('app.js','import {nb_1Options} from "@netba/options";console.log(nb_1Options)');
  f.run(['build'],/NB5001.*Two outputs/);
  assert.ok(!existsSync(f.path('dist')) && !existsSync(f.path('.dist.netbaui-state.json')));
});

test('case-only renames transfer managed outputs between Node and Rust', async () => {
  const f = fixture();
  f.src('pages/Farm.html','<nb-button>Save</nb-button>');
  await project({cwd:f.cwd}).build();
  const html = f.read('dist/Farm.html');
  renameSync(f.path('src/pages/Farm.html'), f.path('src/pages/farm.html'));
  f.run(['check']);
  assert.ok(readdirSync(f.path('dist')).includes('Farm.html'));
  f.run(['build']);
  assert.deepEqual(readdirSync(f.path('dist')).filter(n => n.toLowerCase() === 'farm.html'), ['farm.html']);
  assert.equal(f.read('dist/farm.html'), html);
  renameSync(f.path('src/pages/farm.html'), f.path('src/pages/Farm.html'));
  await project({cwd:f.cwd}).build();
  f.put('dist/Farm.html','external edit');
  renameSync(f.path('src/pages/Farm.html'), f.path('src/pages/farm.html'));
  f.run(['build'], /NB5001/);
  assert.equal(f.read('dist/Farm.html'), 'external edit');
});

test('init matches Node and refuses existing directories, files and dangling links',async () => {
  const f = fixture(), reference = fixture();
  const cli = join(root,'compiler/src/cli.mjs');
  const result = spawnSync(process.execPath,[cli,'init'],{cwd:reference.cwd,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  f.run(['init','--ui-root','absent']);
  for (const file of ['netbaui.config.json','src/pages/index.html']) {
    assert.equal(f.read(file),reference.read(file));
  }
  f.run(['init'],/NB5001/);
  await compare(f);
  for (const name of ['src','netbaui.config.json']) {
    const occupied = fixture();
    occupied.put(name,'keep');
    occupied.run(['init'],/NB5001/);
    assert.deepEqual(readdirSync(occupied.cwd),[name]);
    assert.equal(occupied.read(name),'keep');
    if (process.platform !== 'win32') {
      const link = fixture();
      symlinkSync('absent',link.path(name));
      link.run(['init'],/NB5001/);
      assert.deepEqual(readdirSync(link.cwd),[name]);
    }
  }
  for (const args of [['init','-o','x'],['watch','x'],['dev','-o','dir'],['dev','--port','0']]) {
    f.run(args,/NB5002/);
  }
});

test('standalone shell init ships one empty workbench without application modules', () => {
  const f = fixture({production:true});
  f.run(['init','--template=shell','--ui-root','absent']);
  assert.match(f.read('.gitignore'),/\.dist\.netbaui-state\.json/);
  assert.deepEqual(readdirSync(f.path('src/pages')),['index.html']);
  assert.deepEqual(readdirSync(f.path('src/scripts')),['shell.js']);
  assert.deepEqual(readdirSync(f.path('src/layouts')).sort(),['menu.html','shell.html']);
  assert.deepEqual(readdirSync(f.path('src/assets')),['shell.css']);
  f.run(['check']);
  assert.ok(!existsSync(f.path('dist')));
  f.run(['build','--manifest']);
  const manifest = f.manifest();
  assert.deepEqual(manifest.pages.map(p => p.html),['index.html']);
  assert.deepEqual(manifest.files.filter(f => f.path.endsWith('.js')).map(f => f.path),['scripts/shell.js']);
  for (const {path} of manifest.files) {
    assert.doesNotMatch(f.read('dist/'+path),/netbaui\.console|Netba Console|设备列表|告警|团队成员|个人资料|云栖产业园/);
  }
  verify(f.path('dist'),manifest);
});

test('standalone App Shell init validates arguments and leaves occupied targets intact', () => {
  const f = fixture({production:true});
  for (const args of [
    ['init','new','--template','unknown'], ['init','--template'], ['init','--template='],
    ['init','--template=admin','--template=minimal'], ['build','--template=admin'],
    ['init','first','second'], ['init','--template','admin','--out-dir','out']
  ]) {
    f.run(args,/NB5002/);
    assert.deepEqual(readdirSync(f.cwd),[]);
  }
  for (const name of ['src','netbaui.config.json','APP-SHELL.md']) {
    const occupied = fixture();
    occupied.put(name,'keep');
    occupied.run(['init','--template','shell'],/NB5001/);
    occupied.run(['init','--template','admin'],/NB5001/);
    assert.deepEqual(readdirSync(occupied.cwd),[name]);
    assert.equal(occupied.read(name),'keep');
  }
  if (process.platform !== 'win32') {
    const link = fixture();
    symlinkSync('absent',link.path('src'));
    link.run(['init','--template=admin'],/NB5001/);
    assert.deepEqual(readdirSync(link.cwd),['src']);
    symlinkSync(f.cwd,link.path('alias'));
    link.run(['init','alias','--template=admin'],/NB5001/);
    assert.deepEqual(readdirSync(f.cwd),[]);
  }
  f.run(['init','--template','admin','--ui-root','absent']);
  assert.match(f.read('.gitignore'),/\.dist\.netbaui-state\.json/);
  f.run(['init','--template','admin'],/NB5001/);
  f.run(['build','--manifest']);
  assert.equal(f.manifest().pages.length,9);
  verify(f.path('dist'),f.manifest());
});

function start(t,f,...args) {
  const child = spawn(binary,args,{cwd:f.cwd,env:{...process.env,PATH:''},stdio:['ignore','pipe','pipe']});
  const closed = once(child,'close');
  const lines = [];
  for (const input of [child.stdout,child.stderr]) {
    createInterface({input}).on('line',line => lines.push(line));
  }
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  });
  let cursor = 0;
  async function next(pattern) {
    const end = Date.now()+6000;
    while (Date.now()<end && child.exitCode===null && child.signalCode===null) {
      while (cursor<lines.length) {
        const line = lines[cursor++];
        if (pattern.test(line)) return line;
      }
      await delay(15);
    }
    assert.fail('Waiting for '+pattern+'\n'+lines.join('\n'));
  }
  async function stop(signal) {
    assert.ok(child.kill(signal));
    assert.deepEqual(await closed,[0,null],lines.join('\n'));
  }
  return {lines,next,stop};
}

// Compare every file, including the manifest, with a new build in a fresh directory.
function compareClean(f,dir='dist',args=[]) {
  const clean = mkdtempSync(f.path('fresh-'));
  f.run(['build','--manifest',...args,'--out-dir',clean]);
  const actual = f.manifest(dir);
  verify(f.path(dir),actual);
  for (const path of ['netbaui-manifest.json',...actual.files.map(file=>file.path),...[...actual.brotli??[],...actual.gzip??[]].map(file=>file.path)]) {
    assert.deepEqual(readFileSync(f.path(dir+'/'+path)),readFileSync(join(clean,path)),path);
  }
}

const watchTest = {timeout:30000,skip:process.platform==='win32' && 'requires POSIX process signals'};

test('watch coalesces edits, tracks dependencies, retires entries and recovers from errors',watchTest,async t => {
  const f = fixture();
  f.src('pages/a.html','<nb-include src="../parts/common.html"></nb-include>');
  f.src('pages/b.html','<nb-include src="../parts/common.html"></nb-include>');
  f.src('pages/team/c.html','C');
  f.src('parts/common.html','First');
  const proc = start(t,f,'watch','--manifest');
  async function built(count,rebuilt) {
    await proc.next(new RegExp('^Verified '+count+' pages, compiled '+rebuilt+'$'));
    compareClean(f);
  }
  await built(3,3);
  for (let i=0;i<20;i++) f.src('parts/common.html','Update '+i);
  await built(3,2);
  assert.match(f.read('dist/a.html'),/Update 19/);
  await delay(220);
  assert.equal(proc.lines.filter(s=>s.startsWith('Verified')).length,2,proc.lines.join('\n'));
  f.put('swap','Replaced');
  renameSync(f.path('swap'),f.path('src/pages/team/c.html'));
  await built(3,1);
  f.src('pages/a.html','<nb-invalid></nb-invalid>');
  f.src('pages/b.html','Pending');
  await proc.next(/NB1001/);
  assert.match(f.read('dist/b.html'),/Update 19/);
  f.src('pages/a.html','Fixed');
  await built(3,2);
  renameSync(f.path('src/pages/team'),f.path('src/pages/moved'));
  await built(3,1);
  assert.ok(!existsSync(f.path('dist/team/c.html')));
  f.src('pages/moved/c.html','Edited inside moved directory');
  await built(3,1);
  rmSync(f.path('src/pages/b.html'));
  await built(2,0);
  f.src('pages/more.html','More');
  await built(3,1);
  renameSync(f.path('src'),f.path('previous'));
  await proc.next(/NB5002/);
  f.src('pages/more.html','New tree');
  await built(1,1);
  f.src('pages/more.html','Edit after root replacement');
  await built(1,1);
  await proc.stop('SIGTERM');
  const before = f.read('dist/more.html');
  f.src('pages/more.html','After shutdown');
  await delay(200);
  assert.equal(f.read('dist/more.html'),before);
});

async function listen(port=0) {
  const socket = createServer();
  socket.listen(port,'127.0.0.1');
  await once(socket,'listening');
  return socket;
}

test('Studio reviews custom roots in isolation, rejects stale writes and stays out of production',watchTest,async t=>{
  const f = fixture();
  f.put('netbaui.config.json',JSON.stringify({src:'web',pages:'views',layouts:'parts',assets:'styles'}));
  const original = '<!doctype html><html><head><title>Home</title></head><body>Home</body></html>';
  f.put('web/views/index.html',original);
  f.run(['check','--no-studio'],/only valid with dev/);
  const socket = await listen();
  const args = ['dev','--port',String(socket.address().port),'--manifest'];
  await new Promise(resolve=>socket.close(resolve));
  const plain = start(t,f,...args,'--no-studio');
  await plain.next(/^Verified/);
  assert(!plain.lines.some(line=>line.includes('Studio')));
  await plain.stop('SIGTERM');
  const dev = start(t,f,...args);
  const editor = (await dev.next(/^NetbaUI Studio: /)).split(' ').at(-1);
  const app = await dev.next(/^http:/);
  await dev.next(/^Verified/);
  assert.match(editor,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  const html = await (await fetch(editor)).text();
  const session = html.match(/name="studio-token" content="([a-f0-9]+)"/)[1];
  const headers = {'Content-Type':'application/json','X-Netba-Studio':session,Origin:new URL(editor).origin};
  const call = async (path,body={},expected=200,options=headers)=>{
    const result = await fetch(editor+path,{method:'POST',headers:options,body:JSON.stringify(body)});
    const text = await result.text();
    assert.equal(result.status,expected,text.slice(0,200));
    return expected===403 ? text : JSON.parse(text);
  };
  assert.equal((await fetch(app+'apply',{method:'POST'})).status,405);
  await call('plan',{},403,{...headers,Origin:new URL(app).origin});
  await call('plan',{},403,{...headers,'X-Netba-Studio':''});
  await call('document',{},403,{...headers,Origin:new URL(app).origin});
  await call('document',{},403,{...headers,'X-Netba-Studio':''});
  await call('document',{url:'file:///spec.yaml'},422);
  assert.equal((await call('document',{url:editor+'example.json'})).format,'JSON');
  const {revision} = await call('state');
  const theme = {mode:'light',density:'normal',font:'serif',radius:8,padding:24,sidebar:224,size:14,colors:{primary:['#2563eb','#92bbff']}};
  const draft = { revision, theme, menu:false, attach:true };
  const first = await call('plan',draft);
  const path = 'web/styles/generated/theme.css';
  assert(first.changes.some(c=>c.file===path));
  assert(!existsSync(f.path('.netbaui/studio.json')));
  assert(!existsSync(f.path(path)));
  f.put('web/views/index.html',original+'\n');
  await call('apply',{id:first.id},409);
  assert(!existsSync(f.path(path)));
  assert.equal(f.read('web/views/index.html'),original+'\n');
  await call('plan',{...draft,theme:{...theme,colors:{unknown:['#000000','#ffffff']}}},409);
  const second = await call('plan',draft);
  await call('apply',{id:second.id});
  await call('apply',{id:second.id},409);
  assert.match(f.read(path),/--nb-color-primary/);
  assert.match(f.read('web/views/index.html'),/\.\.\/styles\/generated\/theme\.css/);
  assert.ok(existsSync(f.path('.netbaui/studio.json')));
  await dev.stop('SIGINT');
  f.run(['build','--manifest']);
  assert.doesNotMatch(JSON.stringify(f.manifest()),/studio|example\.json|SESSION_TOKEN/i);
});

test('dev serves the published base, switches roots on config replacement and releases its port',watchTest,async t => {
  const f = fixture();
  const socket = await listen();
  const port = socket.address().port;
  const origin = 'http://127.0.0.1:'+port;
  f.src('pages/index.html','Hello');
  f.src('pages/guide/index.html','<nb-tooltip text="Help">?</nb-tooltip>');
  f.src('pages/茶 #.html','Tea');
  const config = 'netbaui.config.json';
  const replace = data => {
    f.put('next.json',data);
    renameSync(f.path('next.json'),f.path(config));
  };
  replace('{"base":"/demo/"}');
  const args = ['dev','--port',String(port),'--manifest'];
  try {
    f.run(args,/Cannot listen/);
    assert.ok(!existsSync(f.path('dist')));
  } finally {
    await new Promise(resolve=>socket.close(resolve));
  }
  const proc = start(t,f,...args);
  assert.equal(await proc.next(/^http:/),origin+'/demo/');
  await proc.next(/^Verified 3 pages/);
  compareClean(f);
  const get = (path,method='GET')=>fetch(origin+path,{method,signal:AbortSignal.timeout(3000)});
  for (const [path,file,type] of [
    ['/demo/','index.html','text/html'],
    ['/demo/guide/','guide/index.html','text/html'],
    ['/demo/guide/index.init.js?cache=1','guide/index.init.js','text/javascript'],
    ['/demo/_netba/netbaui.css','_netba/netbaui.css','text/css'],
    ['/demo/'+encodeURIComponent('茶 #.html'),'茶 #.html','text/html'],
    ['/demo/netbaui-manifest.json','netbaui-manifest.json','application/json']
  ]) {
    const response = await get(path);
    assert.equal(response.status,200,path);
    assert.equal(response.headers.get('content-type'),type);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(await response.text(),f.read('dist/'+file));
  }
  const head = await get('/demo/','HEAD');
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal((await get('/demo/','POST')).status,405);
  symlinkSync(f.path('src/pages'),f.path('dist/linked'));
  for (const path of ['/','/demo','/demo/linked/index.html','/demo/%2E%2E%2fnetbaui.config.json',
    '/demo//index.html','/demo/guide%2Findex.html','/demo/%00','/demo/%FF','/demo/%zz','/demo/.dist.netbaui-state.json',
    '/src/pages/index.html','/demo/src/pages/index.html']) {
    assert.equal((await get(path)).status,404,path);
  }
  rmSync(f.path('dist/linked'));
  replace('{\n  "cssMode":"bad"\n}');
  await proc.next(/netbaui\.config\.json:2:3 error NB5002/);
  assert.equal(await (await get('/demo/')).text(),f.read('dist/index.html'));
  f.put('new/pages/index.html','<nb-wrong></nb-wrong>');
  replace('{"base":"/next/","src":"new","outDir":"site"}');
  await proc.next(/NB1001/);
  assert.equal((await get('/demo/')).status,200);
  assert.equal((await get('/next/')).status,404);
  f.put('new/pages/index.html','Next');
  await proc.next(/^Verified 1 pages, compiled 1/);
  compareClean(f,'site');
  assert.equal((await get('/demo/')).status,404);
  assert.match(await (await get('/next/')).text(),/Next/);
  f.put('new/pages/index.html','New source edit');
  await proc.next(/^Verified 1 pages, compiled 1/);
  assert.match(await (await get('/next/')).text(),/New source edit/);
  compareClean(f,'site');
  rmSync(f.path(config));
  await proc.next(/^Verified 3 pages/);
  compareClean(f);
  assert.equal((await get('/')).status,200);
  await proc.stop('SIGINT');
  const released = await listen(port);
  await new Promise(resolve=>released.close(resolve));
});

test('watch queues edits during publication and finishes a publication on shutdown',watchTest,async t => {
  const f = fixture();
  const page = '<nb-include src="../layout.html"></nb-include>';
  f.src('layout.html','First');
  for (let i=0;i<300;i++) f.src('pages/'+i+'.html',page);
  // The sibling staging directory appears only once the build has read all inputs.
  function staging() {
    const events = watch(f.cwd);
    t.after(()=>events.close());
    return new Promise(resolve=>events.on('change',(_,name)=>{
      if (name?.startsWith('.netbaui-stage-') && existsSync(f.path(name))) {
        events.close();
        resolve();
      }
    }));
  }
  const proc = start(t,f,'watch','--manifest');
  await proc.next(/^Verified 300 pages, compiled 300$/);
  compareClean(f);
  // Trigger a known full-page edit after startup, separate from fixture creation.
  const first = staging();
  f.src('layout.html','Updated');
  await first;
  f.src('pages/20.html','Queued');
  await proc.next(/^Verified 300 pages, compiled 300$/);
  await proc.next(/^Verified 300 pages, compiled 1$/);
  assert.match(f.read('dist/20.html'),/Queued/);
  compareClean(f);
  const last = staging();
  f.src('layout.html','Second');
  await last;
  await proc.stop('SIGTERM');
  assert.match(f.read('dist/10.html'),/Second/);
  assert.ok(!readdirSync(f.cwd).some(name=>name.startsWith('.netbaui-stage-')));
  compareClean(f);
});

test('per-page CSS matches all 19 Node groups and their transitive dependencies',async () => {
  const f = fixture();
  const mappings = JSON.parse(readFileSync(join(root,'compiler/tests/mappings.json'),'utf8'));
  for (const [name,{source}] of Object.entries(mappings)) f.src('pages/components/'+name+'.html',source);
  const stems = [
    'code','grid','button-primary','link','divider','checkbox','field','card','tag','table','dialog',
    'tooltip','accordion','toast','data','form','tree','menu','form-footer'
  ];
  for (const stem of stems) f.src('pages/'+stem+'.html','<div class="nb-'+stem+'"></div>');
  f.src('pages/button.html','<nb-button>Save</nb-button>');
  f.src('pages/help.html','<nb-tooltip text="Tip">?</nb-tooltip>');
  f.src('pages/loader.html','<div data-nb-loading></div>');
  f.src('pages/nav.html','<button data-nb-sidebar-toggle>Menu</button>');
  for (const [name,source] of [
    ['script','<script>console.log(1)</script>'],['template','<template></template>'],
    ['unknown','<span class="nb-external"></span>'],['inline','<button onclick="save()">Save</button>'],
    ['dynamic','<div class="{{ custom }}"></div>']
  ]) f.src('pages/'+name+'.html',source);
  const page = await compare(f,['--css-mode','page'],{cssMode:'page',minify:false});
  const style = name => Object.keys(page.pages.find(p=>p.html===name+'.html').assets).find(s=>s.endsWith('.css'));
  assert.equal(style('button'),style('button-primary'));
  for (const name of ['script','template','unknown','inline','dynamic']) {
    assert.equal(style(name),'_netba/styles-all.css');
  }
  const button = f.read('dist/'+style('button'));
  for (const token of ['--nb-color-primary','data-nb-density','data-nb-theme','forced-colors',':focus-visible',':disabled']) {
    assert.ok(button.includes(token),token);
  }
  assert.doesNotMatch(button,/\.nb-tree/);
  assert.match(f.read('dist/'+style('help')),/\.nb-tooltip/);
  f.put('netbaui.config.json','{"cssMode":"page","styles":["advanced","data"]}');
  const explicit = await compare(f,['--minify'],{minify:true});
  const asset = name => Object.keys(explicit.pages.find(p=>p.html===name+'.html').assets)[0];
  assert.equal(asset('unknown'),'_netba/styles-all.min.css');
  assert.notEqual(asset('script'),asset('unknown'));
  const css = f.read('dist/'+asset('script'));
  for (const cls of ['.nb-tree','.nb-upload','.nb-pagination','.nb-popover','.nb-loading']) assert.ok(css.includes(cls));
});

test('example CSS modes, single-page scope and optimize preset follow Node configuration',async () => {
  const f = fixture();
  cpSync(join(root,'compiler/examples/src'),f.path('src'),{recursive:true});
  for (const minify of [false,true]) {
    await compare(f,['--css-mode','page',minify?'--minify':'--no-minify'],{cssMode:'page',minify});
  }
  const shared = await compare(f,['--optimize'],{optimize:true});
  assert.equal(shared.files.filter(file=>file.path.startsWith('_netba/styles-')).length,1);
  assert.equal(f.read('dist/_netba/styles-shared.min.css'),readFileSync(join(ui,'dist/netbaui.min.css'),'utf8'));
  f.put('netbaui.config.json','{"optimize":true,"minify":false,"htmlMode":"readable"}');
  await compare(f,[],{minify:false});
  assert.match(f.read('dist/index.html'),/href="_netba\/styles-shared\.css"/);
  await compare(f,['--no-optimize'],{optimize:false,minify:false});
  assert.match(f.read('dist/index.html'),/href="_netba\/netbaui\.css"/);
  f.run(['compile','src/pages/index.html','--css-mode','shared','-o','single/preview.html']);
  assert.match(f.read('single/preview.html'),/href="_netba\/styles-(?!shared)[a-z0-9]+\.css"/);
});

test('shared CSS unions include untouched pages, shrink on removal and preserve output ownership',watchTest,async t => {
  const f = fixture();
  f.src('pages/a.html','<nb-button>Save</nb-button>');
  f.src('pages/b.html','<nb-divider></nb-divider>');
  f.put('netbaui.config.json','{"cssMode":"shared"}');
  await compare(f,[],{minify:false});
  const path = '_netba/styles-shared.css';
  const css = () => f.read('dist/'+path);
  const initial = css();
  // The foundation theme mentions .nb-divider even without its component rules.
  assert.match(initial,/\.nb-divider-vertical/);
  assert.doesNotMatch(initial,/\.nb-tree/);
  const proc = start(t,f,'watch','--manifest');
  await proc.next(/^Verified 2 pages, compiled 2/);
  f.src('pages/a.html','<nb-tooltip text="Help">?</nb-tooltip>');
  await proc.next(/^Verified 2 pages, compiled 1/);
  compareClean(f);
  assert.match(css(),/\.nb-tooltip/);
  assert.match(css(),/\.nb-divider-vertical/);
  rmSync(f.path('src/pages/b.html'));
  await proc.next(/^Verified 1 pages, compiled 0/);
  compareClean(f);
  assert.doesNotMatch(css(),/\.nb-divider-vertical/);
  f.src('pages/c.html','<div class="nb-unknown"></div>');
  await proc.next(/^Verified 2 pages, compiled 1/);
  compareClean(f);
  assert.equal(css(),readFileSync(join(ui,'dist/netbaui.css'),'utf8'));
  await proc.stop('SIGTERM');
  f.put('dist/'+path,'user edit');
  f.run(['build'],/NB5001/);
  assert.equal(css(),'user edit');
  const collision = fixture();
  collision.src('pages/index.html','<link rel="stylesheet" href="../'+path+'">');
  collision.src(path,'body{}');
  collision.run(['build','--css-mode','shared'],/NB5001/);
  assert.ok(!existsSync(collision.path('dist')));
});

const isChunk = path => /^_netba\/(chunks|c)\//.test(path);

test('shared JS matches Node public entries and survives a Node → Rust → Node deployment',async () => {
  const f = fixture();
  cpSync(join(root,'compiler/examples/src'),f.path('src'),{recursive:true});
  f.put('netbaui.config.json',JSON.stringify({manifest:true,optimize:true,jsMode:'shared',base:'/guide/'}));
  f.run(['check']);
  const report = f.run(['analyze']);
  assert.ok(!existsSync(f.path('dist')) && !existsSync(f.path('.dist.netbaui-state.json')));
  const reference = (await project({cwd:f.cwd}).build()).manifest;
  const html = reference.pages.map(page => f.read('dist/'+page.html));
  f.run(['build']);
  const native = f.manifest();
  assert.ok(report.endsWith(analyze(native)+'\n'));
  assert.deepEqual(native.pages.map(page => f.read('dist/'+page.html)),html);
  const publicPages = manifest => manifest.pages.map(({assets,...page}) => ({
    ...page,assets:Object.fromEntries(Object.entries(assets).filter(([name]) => !isChunk(name)))
  }));
  assert.deepEqual(publicPages(native),publicPages(reference));
  const used = new Set(native.pages.flatMap(page => [page.html,...Object.keys(page.assets)]));
  assert.deepEqual([...used].sort(),native.files.map(file => file.path));
  assert.ok([...used].some(isChunk));
  for (const page of native.pages) {
    if (page.scriptFree) assert.ok(!Object.keys(page.assets).some(file=>file.endsWith('.js')));
  }
  compareClean(f);
  await project({cwd:f.cwd}).build();
  assert.deepEqual(f.manifest(),reference);
  verify(f.path('dist'),reference);
});

test('shared JS preserves live exports, execution order, lazy imports and a single module instance',async () => {
  const f = fixture();
  for (const id of ['one','two']) {
    f.src('pages/'+id+'/index.html','<script type="module" src="../../scripts/'+id+'/app.js?v=2"></script>');
    f.src('scripts/'+id+'/app.js','import {events} from "../state.js"; events.push("'+id+'");'+
      'export {events,count,bump} from "../state.js";'+
      (id==='one' ? 'export const load = () => import("../lazy.js");' : ''));
  }
  f.src('scripts/state.js','export const events = ["init"]; export let count=0; export function bump(){count++}');
  f.src('scripts/lazy.js','import {events} from "./state.js"; events.push("lazy"); export {events};');
  f.put('netbaui.config.json',JSON.stringify({manifest:true,jsMode:'shared'}));
  await project({cwd:f.cwd,outDir:'reference'}).build();
  f.run(['build']);
  f.run(['build','--minify','--out-dir','min']);
  for (const dir of ['reference','dist','min']) {
    const manifest = f.manifest(dir);
    verify(f.path(dir),manifest);
    const [first,second] = manifest.pages;
    const shared = Object.keys(second.assets).filter(isChunk);
    assert.ok(shared.length && shared.every(path => Object.hasOwn(first.assets,path)));
    assert.ok(Object.keys(first.assets).some(path => isChunk(path) && !Object.hasOwn(second.assets,path)));
    assert.ok(!existsSync(f.path(dir+'/scripts/state.js')));
    const load = id => import(pathToFileURL(f.path(dir+'/scripts/'+id+'/app.js')));
    const one = await load('one'), two = await load('two');
    assert.equal(one.events,two.events);
    assert.deepEqual(one.events,['init','one','two']);
    one.bump();
    assert.equal(two.count,1);
    assert.equal((await one.load()).events,two.events);
    assert.deepEqual(one.events,['init','one','two','lazy']);
  }
});

test('shared JS keeps encoded entries, options, explicit exports and external URLs',async () => {
  const f = fixture();
  f.put('netbaui.config.json',JSON.stringify({modules:['select'],extra:['extra.js.js','raw.txt'],manifest:true}));
  f.src('pages/茶 #.html','<nb-select searchable id="tea"></nb-select>'+
    '<script type="module" src="../js/a%20%23.js"></script><script src="../classic.js"></script>');
  f.src('js/a #.js','export {teaOptions} from "@netba/options"; export {value} from "../extra.js.js";'+
    'export const load = () => import("https://example.invalid/a.js?remote=1");');
  f.src('extra.js.js','export const value = 42;');
  f.src('classic.js','/* classic */ var a = 1;');
  f.src('raw.txt','keep');
  f.run(['build','--js-mode','shared']);
  const m = f.manifest();
  verify(f.path('dist'),m);
  assert.equal(f.read('dist/classic.js'),f.read('src/classic.js'));
  assert.ok(existsSync(f.path('dist/_netba/components/select.js')));
  assert.ok(existsSync(f.path('dist/extra.js.js')));
  assert.match(f.read('dist/茶 #.html'),/js\/a%20%23\.js/);
  const load = path => import(pathToFileURL(f.path('dist/'+path)));
  const entry = await load('js/a #.js');
  assert.equal(entry.value,42);
  assert.equal(entry.teaOptions,(await load('茶 #.options.js')).teaOptions);
  assert.equal(entry.teaOptions.searchable,true);
  assert.match(entry.load.toString(),/https:\/\/example.invalid\/a\.js\?remote=1/);
});

test('shared JS preserves the whole modular graph when any module depends on its URL',async () => {
  for (const [name,tail,expr] of [
    ['other.js','','import.meta.url'],['other.mjs','','2'],['other.js','?v=1','3'],['other.js','#here','4']
  ]) {
    const f = fixture();
    f.src('pages/index.html','<script type="module" src="../main.js"></script>');
    f.src('pages/other.html','<script type="module" src="../second.js"></script>');
    f.src('main.js','export {x} from "./dep.js";');
    f.src('dep.js','export const x = 1;');
    f.src('second.js','export * from "./'+name+tail+'";');
    f.src(name,'export const url = '+expr+';');
    const shared = await compare(f,['--js-mode','shared'],{jsMode:'shared'});
    f.run(['build','--manifest','--js-mode','modules']);
    assert.deepEqual(f.manifest(),shared);
    assert.ok(existsSync(f.path('dist/dep.js')));
  }
});


test('shared JS watch recovers from link errors and retires obsolete chunks on page removal',watchTest,async t => {
  const f = fixture();
  for (const id of ['one','two']) {
    f.src('pages/'+id+'/index.html','<script type="module" src="../../scripts/'+id+'/app.js"></script>');
    f.src('scripts/'+id+'/app.js','export {value} from "../shared.js";');
  }
  const common = 'scripts/shared.js';
  f.src(common,'export const value = 1;');
  const args = ['--js-mode','shared'];
  const proc = start(t,f,'watch','--manifest',...args);
  await proc.next(/^Verified 2 pages, compiled 2$/);
  const initial = f.manifest();
  const chunk = initial.files.find(file => isChunk(file.path)).path;
  for (const page of initial.pages) {
    assert.ok(Object.hasOwn(page.assets,chunk));
    assert.ok(page.dependencies.includes(common));
  }
  assert.ok(f.read('dist/scripts/one/app.js').includes('../../'+chunk));
  f.src(common,'export const missing = 0;');
  await proc.next(/NB2005/);
  assert.deepEqual(f.manifest(),initial);
  verify(f.path('dist'),initial);
  f.run(['check',...args],/NB2005/);
  f.src(common,'export const value = 2;');
  await proc.next(/^Verified 2 pages, compiled 2$/);
  assert.ok(!existsSync(f.path('dist/'+chunk)));
  compareClean(f,'dist',args);
  rmSync(f.path('src/pages/two/index.html'));
  await proc.next(/^Verified 1 pages, compiled 0$/);
  compareClean(f,'dist',args);
  assert.ok(!f.manifest().files.some(file=>isChunk(file.path)));
  await proc.stop('SIGTERM');
});

test('maximum compression preserves the DOM, CSS, public entries and all decoded bytes',async () => {
  const f = fixture();
  cpSync(join(root,'compiler/examples/src'),f.path('src'),{recursive:true});
  f.src('pages/edge.html','<!doctype html><html lang="zh"><head><title>A &amp; B</title></head><body>'+
    '<p title="a &quot;b&quot; &amp; c" data-key="茶,100%!?">1 &gt; 0&nbsp; 茶</p><p> B </p>'+
    '<ul><li>a</li><!--between--><li>b</li> \n<li>c</li></ul>'+
    '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>'+
    '<select><optgroup label="A"><option>1</option><option>2</option></optgroup></select>'+
    '<pre>\n\n  hello &amp; &lt;world&gt;</pre><textarea>\n\n  a   b</textarea>'+
    '<template><div title="a"> &lt; </div></template><svg viewBox="0 0 2 2"><title>X</title></svg>'+
    '<script type="application/json"> {"a": "1 > 0"} </script><style>p { white-space: pre }</style></body></html>');
  const flags = ['--max-compress','--manifest','--css-mode','shared'];
  const reference = (await project({cwd:f.cwd,optimize:true,jsMode:'shared',manifest:true}).build()).manifest;
  function rendered(page) {
    const tree=parse(f.read('dist/'+page.html));
    const init=Object.keys(page.assets).find(name=>page.assets[name]==='interaction bindings');
    function inspect(node) {
      if (node.tagName==='script' && init) {
        const src=node.attrs.find(a=>a.name==='src');
        if (src && new URL(src.value,'https://example.invalid/'+page.html).pathname==='/'+init) {
          assert.ok(existsSync(f.path('dist/'+init)));
          src.value='[bindings]';
        }
      }
      node.childNodes?.forEach(inspect);
    }
    inspect(tree);
    return serialize(tree);
  }
  const dom = reference.pages.map(rendered);
  f.run(['build',...flags]);
  const m = f.manifest();
  verify(f.path('dist'),m);
  assert.deepEqual(m.pages.map(rendered),dom);
  assert.ok(m.totals.html < reference.totals.html);
  assert.deepEqual(m.files.filter(f=>f.path.endsWith('.css')),reference.files.filter(f=>f.path.endsWith('.css')));
  for (const ext of ['html','js','css','svg']) assert.ok(m.brotli.some(f=>f.path.endsWith('.'+ext+'.br')),ext);
  assert.ok(m.files.some(f=>isChunk(f.path)));
  assert.ok(!m.files.some(f=>isChunk(f.path) && f.path.includes('/chunk-')));
  assert.ok(m.files.filter(f=>f.path.endsWith('.js')).every(file=>!f.read('dist/'+file.path).includes('@__PURE__')));
  assert.ok(!f.read('dist/netbaui-manifest.json').includes('\n'));
  const byName = new Map(m.files.map(f=>[f.path,f.bytes]));
  const saved = m.brotli.reduce((n,f)=>n+byName.get(f.path.slice(0,-3))-f.bytes,0);
  const total = Object.values(m.totals).reduce((a,b)=>a+b);
  assert.ok(f.run(['analyze',...flags]).includes((total-saved)+' bytes with identity fallback, '+saved+' bytes saved'));
  f.run(['build',...flags,'--no-precompress']);
  const {brotli,gzip,...plain} = m;
  assert.deepEqual(f.manifest(),plain);
  assert.ok([...brotli,...gzip].every(file=>!existsSync(f.path('dist/'+file.path))));
  await project({cwd:f.cwd,optimize:true,jsMode:'shared',manifest:true}).build();
  assert.deepEqual(f.manifest(),reference);
  verify(f.path('dist'),reference);
});

test('Brotli is independent of minification and respects reservations, opt-outs and modified outputs',()=>{
  const f = fixture({production:true});
  f.src('pages/index.html','<nb-card title="Example">Text</nb-card>');
  f.src('data.json','{"a":"'+ 'ab'.repeat(200)+'"}');
  f.src('tiny.txt','a');
  f.src('photo.png',Buffer.alloc(4096));
  f.put('netbaui.config.json',JSON.stringify({manifest:true,maxCompress:true,minify:false,htmlMode:'readable',
    cssMode:'full',jsMode:'modules',extra:['tiny.txt','photo.png','data.json']}));
  f.run(['check']);
  assert.ok(!existsSync(f.path('dist')));
  f.run(['build']);
  const m = f.manifest();
  verify(f.path('dist'),m);
  assert.ok(f.read('dist/index.html').includes('class="nb-card"'));
  assert.ok(m.brotli.some(f=>f.path==='_netba/netbaui.css.br'));
  assert.ok(m.brotli.some(f=>f.path==='data.json.br'));
  assert.ok(!m.brotli.some(f=>/tiny|photo/.test(f.path)));
  f.run(['build','--no-max-compress','--precompress']);
  assert.deepEqual(f.manifest(),m);
  f.put('dist/data.json.br','user edit');
  f.run(['build','--no-precompress'],/NB5001/);
  assert.equal(f.read('dist/data.json.br'),'user edit');
  const clash = fixture();
  clash.src('pages/index.html','<a href="../index.html.br">Download</a>');
  clash.src('index.html.br','user asset');
  clash.run(['build','--precompress'],/NB5001/);
  assert.ok(!existsSync(clash.path('dist')));
});

test('single-file builds retire only their own encodings across Node and Rust',async()=>{
  const f = fixture();
  for (const id of ['a','b','c']) {
    f.src('pages/'+id+'.html','<p>'+id.repeat(300)+'</p>');
    f.run(['compile','src/pages/'+id+'.html','--precompress']);
  }
  const encoded = id=>existsSync(f.path('dist/'+id+'.html.br'));
  assert.ok(encoded('a') && encoded('b') && encoded('c'));
  f.src('pages/a.html','<p>edited</p>');
  await project({cwd:f.cwd,input:'src/pages/a.html'}).build();
  assert.ok(!encoded('a') && encoded('b') && encoded('c'));
  f.run(['compile','src/pages/b.html']);
  assert.ok(!encoded('b') && encoded('c'));
});

test('minified shared entries defer side effects only when required by import order',async()=>{
  const f = fixture();
  for(const id of ['a','b']) f.src('pages/'+id+'.html','<script type="module" src="../'+id+'.js"></script>');
  f.src('log.js','export const events=[];');
  f.src('before.js','import {events} from "./log.js"; events.push("before");');
  f.src('shared.js','import {events} from "./log.js"; events.push("shared"); export {events};');
  f.src('a.js','import "./before.js"; import {events} from "./shared.js"; events.push("a"); export {events};');
  f.src('b.js','import {events} from "./shared.js"; events.push("b"); export {events};');
  for(const [first,second,expected] of [['a','b',['before','shared','a','b']],['b','a',['shared','b','before','a']]]) {
    f.run(['build','--minify','--js-mode','shared','--out-dir',first]);
    const load = name => import(pathToFileURL(f.path(first+'/'+name+'.js')));
    const one = await load(first), two = await load(second);
    assert.equal(one.events,two.events);
    assert.deepEqual(one.events,expected);
  }
});

test('dev negotiates published Brotli variants and updates them after edits',watchTest,async t=>{
  const f = fixture();
  const socket = await listen();
  const port = socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  f.src('pages/index.html','<p>'+'hello'.repeat(100)+'</p>');
  const proc=start(t,f,'dev','--base','/demo/','--manifest','--port',String(port),'--precompress');
  const url=await proc.next(/^http:/);
  await proc.next(/^Verified 1 page/);
  const get = (encoding,method='GET')=>fetch(url+'?test=1',{method,headers:{'Accept-Encoding':encoding},signal:AbortSignal.timeout(3000)});
  for(const [encoding,br] of [['identity',false],['gzip, br',true],['BR;q=1',true],['*;q=1, br;q=0','gzip'],['gzip','gzip'],
      ['br;q=0.2, identity;q=0.8',false]]) {
    const response=await get(encoding);
    assert.equal(response.headers.get('vary'),'Accept-Encoding');
    assert.equal(response.headers.get('content-encoding'),br===true?'br':br||null);
    assert.equal(response.headers.get('content-type'),'text/html');
    assert.equal(await response.text(),f.read('dist/index.html'));
  }
  assert.equal((await get('identity;q=0, br;q=0')).status,406);
  const head=await get('br','HEAD');
  assert.equal(head.headers.get('content-encoding'),'br');
  assert.equal(Number(head.headers.get('content-length')),statSync(f.path('dist/index.html.br')).size);
  f.src('pages/index.html','<p>'+'updated'.repeat(100)+'</p>');
  await proc.next(/^Verified 1 page.*compiled 1/);
  assert.equal(await (await get('br')).text(),f.read('dist/index.html'));
  compareClean(f,'dist',['--base','/demo/','--precompress']);
  await proc.stop('SIGTERM');
});

test('minified initializers preserve lookup order, custom IDs and different trigger targets',()=>{
  const f = fixture();
  const tip = id=>'<nb-tooltip id="'+id+'" text="Help">?</nb-tooltip>';
  const open = (id,target)=>'<nb-button id="'+id+'" open="'+target+'">More</nb-button>';
  const range = Array.from({length:100},(_,i)=>'nb-'+(i+5));
  const custom = ['nb-01','nb-2','nb-4','custom'];
  f.src('pages/index.html',range.map(tip).join('')+open('a','one')+open('b','one')+open('c','two')+
    custom.map(tip).join('')+'<dialog id="one"></dialog><dialog id="two"></dialog>');
  // Observe the generated module's calls with a minimal consumer, independently
  // of the UI library's own DOM queries.
  f.put('ui/package.json',JSON.stringify({version,exports:{}}));
  f.put('ui/dist/netbaui.min.css','button{}');
  f.put('ui/dist/components/tooltip.js','export const tooltip={init(host){console.log("tip",host.id)}}');
  f.put('ui/dist/components/dialog.js','export const dialog={init(target){return {toggle(host){console.log(target,host.id)}}}}');
  f.put('probe.mjs',[
    'globalThis.document = { getElementById(id) {',
    '  console.log("get",id);',
    '  return {id,matches:()=>false,addEventListener(type,fn){',
    '    fn({currentTarget:this,preventDefault(){}});',
    '  }};',
    '}};',
    'await import("./dist/index.init.js");'
  ].join('\n'));
  for (const mode of ['modules','shared']) {
    f.run(['build','--ui-root','ui','--minify','--js-mode',mode]);
    const result = spawnSync(process.execPath,['probe.mjs'],{cwd:f.cwd,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const tips = ids=>ids.flatMap(id=>['get '+id,'tip '+id]);
    assert.deepEqual(result.stdout.trim().split(/\r?\n/),[
      ...tips(range),'get a','#one a','get b','#one b','get c','#two c',...tips(custom)
    ]);
    assert.ok(!f.read('dist/index.init.js').includes('nb-104'));
  }
});

test('maximum compression synchronizes generated IDs and removes only provably unused UI selectors',async()=>{
  const f=fixture();
  const source='<div id="a"></div><nb-input label="Tea" help="Pick one"></nb-input><nb-button variant="primary">Save</nb-button>';
  f.src('pages/index.html',source);
  const builder=project({cwd:f.cwd,maxCompress:true,precompress:false,manifest:true});
  const build=async()=> (await builder.build({changes:['pages/index.html']})).manifest;
  const sheet=()=>f.read('dist/_netba/styles-shared.min.css');
  const m=await build();
  const html=f.read('dist/index.html');
  assert.match(html,/for=b>/);
  assert.match(html,/<input[^>]+id=b\b/);
  assert.match(html,/aria-describedby=c\b/);
  assert.match(html,/id=c\b/);
  assert.equal(m.totals.js,0);
  assert.match(sheet(),/\.nb-button-primary/);
  assert.doesNotMatch(sheet(),/\.nb-button-danger/);
  f.src('pages/index.html',source.replace('variant="primary"','variant="danger"'));
  await build();
  assert.match(sheet(),/\.nb-button-danger/);
  f.src('pages/index.html',source+'<script>document.querySelector("#nb-1")</script>');
  await build();
  assert.match(f.read('dist/index.html'),/for=nb-1>/);
  assert.match(sheet(),/\.nb-button-danger/);
  f.src('pages/index.html',source+'<label for="nb-1">Name</label>');
  await build();
  assert.match(f.read('dist/index.html'),/for=nb-1>/);
  builder.dispose();
});

test('SWC processes inline languages and keeps protected data, licenses and CSP content',()=>{
  const f=fixture();
  const code='function sum(a, b) { return a + b; } window.total = sum(1, 2);';
  f.src('pages/a.html','<!doctype html><html><head><title>A</title>'+
    '<style type="text/css"> .mine { padding: 0px; color: #ff0000; } </style></head><body>'+
    '<!-- drop --><!--! license --><input required="required" class="mine">'+
    '<script type="module">'+code+'</script><script type="application/json"> {"a": 2} </script></body></html>');
  f.src('pages/b.html','<script nonce="example">'+code+'</script>');
  f.run(['build','--max-compress','--no-precompress']);
  const html=f.read('dist/a.html');
  assert.doesNotMatch(html,/<!-- drop|text\/css|function sum|0px|#ff0000|required=/);
  assert.match(html,/<!--! license -->/);
  assert.match(html,/window.total=3/);
  assert.match(html,/\{"a": 2\}/);
  assert.ok(f.read('dist/b.html').includes(code));
});

test('private initializers share one file, retire on the final edit and leave public entries intact',async()=>{
  const f=fixture();
  const page='<nb-tooltip text="More">?</nb-tooltip>';
  for (const name of ['a','b']) f.src('pages/'+name+'.html',page);
  const builder=project({cwd:f.cwd,maxCompress:true,precompress:false,manifest:true});
  const {manifest}=await builder.build();
  const scripts=manifest.pages.map(p=>Object.keys(p.assets).find(name=>p.assets[name]==='interaction bindings'));
  assert.ok(scripts[0] && scripts[0]===scripts[1]);
  for (const name of ['a','b']) {
    f.src('pages/'+name+'.html','plain');
    await builder.build({changes:['pages/'+name+'.html']});
    assert.equal(existsSync(f.path('dist/'+scripts[0])),name==='a');
  }
  builder.dispose();
});

test('inline modules, declarations and CSS resolve from their fragment with a deployment prefix',()=>{
  const f=fixture({production:true});
  f.src('pages/sub/index.html','<nb-include src="../../parts/view.html"></nb-include>');
  f.src('parts/view.html','<style>@import "./common.css";.badge{background:url(./tea.svg#icon)}</style>'+
    '<div class="badge" style="background-image:url(./tea.svg)"></div>'+
    '<script type="module">import {label} from "./data.ts"; document.title=label; '+
    'window.load=()=>import("./later.js");</script>');
  f.src('parts/common.css','@font-face{font-family:demo;src:url(./demo.woff2)}');
  f.src('parts/demo.woff2','local font fixture');
  f.src('parts/tea.svg','<svg xmlns="http://www.w3.org/2000/svg" id="icon"/>');
  f.src('parts/data.ts','export const label:string = "Tea";');
  f.src('parts/later.js','export const later = true;');
  f.run(['build','--manifest','--base','/base/','--no-precompress']);
  const page=f.manifest().pages[0], html=f.read('dist/sub/index.html');
  for (const file of ['data.js','common.css','demo.woff2','later.js','tea.svg']) {
    assert.ok(Object.hasOwn(page.assets,'parts/'+file),file);
    if (!file.endsWith('woff2')) assert.ok(html.includes('/base/parts/'+file),html);
  }
  assert.ok(page.dependencies.includes('parts/data.ts'));
  assert.equal(html.split('/base/parts/tea.svg').length,3,html);
  assert.ok(html.includes('tea.svg#icon'));
  assert.doesNotMatch(f.read('dist/parts/data.js'),/:string/);
});

test('inline SVG keeps namespaces, accessible titles, path data and surrounding HTML',()=>{
  const f=fixture({production:true});
  const svg='<svg viewBox="0 0 10 10" role="img" aria-labelledby="label"><title id="label">A &amp; B</title>'+
    '<g fill="#123456"><path d="M1,1 L9,9"></path><circle cx="1" cy="1" r="1"></circle></g></svg>';
  f.src('pages/index.html','<!doctype html><html><head><title>Icon</title></head><body>'+svg+'<p>After</p></body></html>');
  f.run(['build','--no-precompress']);
  f.run(['build','--no-precompress','--html-mode','readable','--out-dir','plain']);
  const html=f.read('dist/index.html'), plain=f.read('plain/index.html');
  assert.deepEqual(parse(html),parse(plain),html);
  assert.ok(html.length<plain.length);
});

test('incremental changes invalidate nested source assets, including failed edits and directory events',async t=>{
  const f=fixture();
  f.src('pages/index.html','<script type="module" src="../scripts/a.js"></script>');
  f.src('scripts/a.js','import {v} from "./data/value.ts";document.title=v');
  const file='scripts/data/value.ts';
  f.src(file,'export const v:string="First";');
  const p=project({cwd:f.cwd,maxCompress:true,precompress:false,manifest:true});
  t.after(()=>p.dispose());
  await p.build();
  assert.match(f.read('dist/scripts/a.js'),/First/);
  f.src(file,'export const v:');
  await assert.rejects(p.build({changes:[file]}),/NB2005/);
  f.src(file,'export const v:string="Second";');
  await p.build({changes:[]});
  assert.match(f.read('dist/scripts/a.js'),/Second/);
  f.src(file,'export const v:string="Third";');
  const edited=await p.build({changes:['scripts/data']});
  assert.match(f.read('dist/scripts/a.js'),/Third/);
  assert.deepEqual(edited.manifest,(await p.build()).manifest);
});

test('embed confines generated files to Cargo OUT_DIR and keeps the last good module on failure', () => {
  const f = fixture();
  f.src('pages/index.html','<nb-button>Save</nb-button>');
  f.put('netbaui.config.json',JSON.stringify({outDir:'public',manifest:true}));
  const out = f.path('build output');
  const embed = (dir, args = []) => spawnSync(binary,['embed',...args],{
    cwd:f.cwd, encoding:'utf8', env:{...process.env, PATH:'', OUT_DIR:dir}
  });
  assert.match(embed('').stderr,/NB5002.*OUT_DIR/);
  assert.match(embed(out,['--out-dir','elsewhere']).stderr,/NB5002.*--out-dir/);
  f.put('build output/netbaui.rs','// caller file');
  assert.match(embed(out).stderr,/NB5001.*unrelated/);
  assert.equal(f.read('build output/netbaui.rs'),'// caller file');
  rmSync(join(out,'netbaui.rs'));
  const result = embed(out);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/cargo::rerun-if-changed=.*netbaui.config.json/);
  assert.match(result.stdout,/cargo::rerun-if-changed=.*ui[/\\]dist/);
  assert.ok(!existsSync(f.path('public')));
  const module = f.read('build output/netbaui.rs');
  assert.doesNotMatch(module,/manifest\.json|netbaui-state|\.br"/);
  assert.ok(module.includes('index.html'));
  const html = f.read('build output/netbaui-site/index.html');
  f.src('pages/index.html','<nb-unknown></nb-unknown>');
  assert.equal(embed(out).status,1);
  assert.equal(f.read('build output/netbaui.rs'),module);
  assert.equal(f.read('build output/netbaui-site/index.html'),html);
});

test('the offline Cargo example embeds only public originals and rebuilds after source edits', () => {
  const f = fixture();
  const sample = join(root,'compiler/examples/cargo');
  for (const name of ['Cargo.toml','Cargo.lock','build.rs','netbaui.config.json','src','web']) {
    cpSync(join(sample,name),f.path(name),{recursive:true});
  }
  const config = JSON.parse(f.read('netbaui.config.json'));
  // These names sort differently under UTF-8 and UTF-16. Exercise literal escaping too.
  const extra = ['\uE000.txt','🍃.txt',process.platform === 'win32' ? 'a b.txt' : 'a"b.txt'];
  extra.forEach((file,i) => f.put('web/'+file,String(i)));
  f.put('netbaui.config.json',JSON.stringify({...config,extra,manifest:true}));
  const build = () => {
    const result = spawnSync('cargo',['build','--quiet','--locked','--offline'],{
      cwd:f.cwd,encoding:'utf8',env:{...process.env,NETBAUI_RS:binary,CARGO_TARGET_DIR:f.path('target')}
    });
    assert.equal(result.status,0,String(result.error || result.stderr));
  };
  const file = f.path('target/debug/embedded-site'+(process.platform === 'win32' ? '.exe' : ''));
  const get = (...args) => spawnSync(file,args,{cwd:f.cwd,env:{PATH:''}});
  build();
  const html = get('index.html');
  assert.equal(html.status,0,html.stderr.toString());
  assert.match(html.stderr.toString(),/Content-Type: text\/html/);
  assert.match(html.stdout.toString(),/class=.?nb-dialog/);
  const compressed = get('index.html','br');
  assert.match(compressed.stderr.toString(),/Content-Encoding: br/);
  assert.deepEqual(brotliDecompressSync(compressed.stdout),html.stdout);
  const zipped = get('index.html','gzip');
  assert.match(zipped.stderr.toString(),/Content-Encoding: gzip/);
  assert.deepEqual(gunzipSync(zipped.stdout),html.stdout);
  for (const [i,name] of extra.entries()) {
    const tiny = get(name,'br');
    assert.equal(tiny.stdout.toString(),String(i));
    assert.doesNotMatch(tiny.stderr.toString(),/Content-Encoding/);
  }
  for (const path of ['index.html.br','index.html.gz','netbaui-manifest.json','/index.html','missing']) {
    assert.equal(get(path).status,1,path);
  }
  f.put('web/pages/index.html','<h1>Updated</h1>');
  f.put('web/pages/new.html','<p>Second page</p>');
  build();
  assert.match(get('index.html').stdout.toString(),/Updated/);
  assert.match(get('new.html').stdout.toString(),/Second page/);
  assert.equal(get('index.init.js').status,1);
  rmSync(f.path('web/pages/new.html'));
  build();
  assert.equal(get('new.html').status,1);
  rmSync(f.path('target/debug/build'),{recursive:true});
  assert.match(get('index.html').stdout.toString(),/Updated/);
});

test('a local integrity attribute protects bytes across pages and disables linking through the protected URL',()=>{
  const f=fixture({production:true});
  const css='/* keep exact */ .test { color: #ff0000; }\n';
  const js='import { label } from "./label.js"; document.title = label;\n';
  const integrity=text=>'sha256-'+createHash('sha256').update(text).digest('base64');
  f.src('pages/a.html','<script type="module" src="../main.js"></script><link rel="stylesheet" href="../theme.css">');
  f.src('pages/b.html','<script type="module" src="../main.js" integrity="'+integrity(js)+'"></script>'+
    '<link rel="stylesheet" href="../theme.css" integrity="'+integrity(css)+'">');
  f.src('theme.css',css);
  f.src('main.js',js);
  f.src('label.js','export const label="Tea";');
  f.run(['build','--manifest','--no-precompress']);
  assert.equal(f.read('dist/main.js'),js);
  assert.equal(f.read('dist/theme.css'),css);
  assert.ok(existsSync(f.path('dist/label.js')));
  assert.ok(f.read('dist/b.html').includes(integrity(css)));
  f.src('main.js','import {label} from "./data.ts"; document.title=label;');
  f.src('data.ts','export const label:string="Tea";');
  f.run(['build','--no-precompress'],/NB2005.*Integrity/);
  assert.equal(f.read('dist/main.js'),js);
});

test('tree shaking retires unreachable lazy graphs and retains them for surviving consumers',async t=>{
  const f=fixture();
  const entry=enabled=>'export function load(){ if('+enabled+') return import("./optional.js"); return 0; }';
  for(const id of ['left','right']) {
    f.src('pages/'+id+'.html','<script type="module" src="../'+id+'.js"></script>');
    f.src(id+'.js',entry(false));
  }
  f.src('optional.js','export const label="Lazy"; export function next(){return import("./nested.js");}');
  f.src('nested.js','export const value="Nested";');
  const p=project({cwd:f.cwd,maxCompress:true,precompress:true,manifest:true});
  t.after(()=>p.dispose());
  const initial=(await p.build()).manifest;
  assert.deepEqual(initial.files.filter(f=>f.path.endsWith('.js')).map(f=>f.path),['left.js','right.js']);
  assert.ok(initial.pages[0].dependencies.includes('optional.js'));
  f.src('right.js',entry(true));
  const live=(await p.build({changes:['right.js']})).manifest;
  const chunks=live.files.map(f=>f.path).filter(isChunk);
  assert.equal(chunks.length,2);
  for(const path of chunks) {
    assert.ok(!Object.hasOwn(live.pages[0].assets,path));
    assert.ok(Object.hasOwn(live.pages[1].assets,path));
  }
  const right=await import(pathToFileURL(f.path('dist/right.js')));
  assert.equal((await (await right.load()).next()).value,'Nested');
  f.src('right.js',entry(false));
  const final=(await p.build({changes:['right.js']})).manifest;
  assert.deepEqual(final,initial);
  verify(f.path('dist'),final);
});

test('entry URL aliases bypass cached linking only when one document needs multiple module instances', async t => {
  const f = fixture();
  const script = tail => '<script type="module" src="../app.js' + tail + '"></script>';
  f.src('app.js', 'import {state} from "./shared.js"; state.push("entry"); export {state};');
  f.src('shared.js', 'export const state = [];');
  f.src('pages/other.html', script('?other'));
  const builder = project({ cwd: f.cwd, maxCompress: true, precompress: false, manifest: true });
  t.after(() => builder.dispose());
  const build = async (html, modular) => {
    f.src('pages/index.html', html);
    const { manifest } = await builder.build({ changes: ['pages/index.html'] });
    verify(f.path('dist'), manifest);
    assert.equal(existsSync(f.path('dist/shared.js')), modular);
    f.run(['build', '--max-compress', '--no-precompress', '--manifest', '--out-dir', 'fresh']);
    assert.deepEqual(f.manifest('fresh'), manifest);
  };
  await build(script('?one') + script('?one'), false);
  await build(script('?one') + script('?two'), true);
  const url = pathToFileURL(f.path('dist/app.js'));
  const first = await import(url + '?one'), second = await import(url + '?two');
  assert.equal(first.state, second.state);
  assert.deepEqual(first.state, ['entry', 'entry']);
  await build(script(''), false);
  await build(script('') + '<script type="module">import "../app.js#again";</script>', true);
  await build(script('#one') + script('#two'), true);
  await build(script(''), false);
});

test('production hints cover static shared chunks without preloading lazy or protected scripts', () => {
  const f = fixture({production:true});
  const page = (src,attrs='',extra='') => '<!doctype html><html><head><meta charset="utf-8">'+extra+
    '<title>Entry</title></head><body><script type="module" src="'+src+'"'+attrs+'></script></body></html>';
  f.src('pages/sub/index.html',page('../../a.js'));
  f.src('pages/b.html',page('../b.js'));
  f.src('pages/credentials.html',page('../a.js',' crossorigin="use-credentials"'));
  f.src('classic.js','window.started = true;');
  f.src('pages/preload.html',page('../a.js','','<link rel="preload" as="script" href="../classic.js">'));
  f.src('pages/template.html',page('../a.js','','<template></template>'));
  f.src('pages/nonce.html',page('../a.js',' nonce="trusted"'));
  f.src('pages/user.html',page('../a.js','','<link rel="modulepreload" href="../b.js">'));
  f.src('pages/inline.html',page('../a.js','','<script type="importmap">{"imports":{}}</script>'));
  f.src('pages/plain.html','<h1>Static</h1>');
  f.src('a.js','import {shared} from "./common.js";export const a=shared();export const later=()=>import("./later.js");');
  f.src('b.js','import {shared} from "./common.js";export const b=shared();');
  f.src('common.js','export function shared(){return "'+'abc123'.repeat(400)+'"}');
  f.src('later.js','export const lazy="'+'xyz789'.repeat(400)+'";');
  for (const base of ['/site/', '']) {
    f.run(['build','--base',base,'--manifest']);
    const chunks=f.manifest().files.filter(file=>file.path.startsWith('_netba/c/'));
    const common=chunks.find(({path})=>f.read('dist/'+path).includes('abc123'));
    assert.ok(common);
    const html=f.read('dist/sub/index.html');
    assert.equal(html.match(/modulepreload/g)?.length,1,html);
    assert.ok(html.slice(0,html.indexOf('<body')).includes((base||'../')+common.path),html);
    for(const file of ['credentials','nonce','inline','plain','template','preload']) assert.doesNotMatch(f.read('dist/'+file+'.html'),/modulepreload/);
    assert.equal(f.read('dist/user.html').match(/modulepreload/g)?.length,1);
    verify(f.path('dist'),f.manifest());
  }
  f.run(['build','--no-max-compress','--optimize','--js-mode','shared']);
  assert.doesNotMatch(f.read('dist/sub/index.html'),/modulepreload/);
});

test('modulepreload follows the emitted JS entry including typed paths, base and suffix', () => {
  for (const ext of ['js', 'ts', 'mts']) {
    const f = fixture();
    const ref = '../../scripts/app.' + ext + '?rev=2#main';
    f.src('pages/sub/index.html', '<link rel="  ModulePreload\t" href="' + ref + '">' +
      '<script type="module" src="' + ref + '"></script>');
    f.src('scripts/app.' + ext, 'export const answer' + (ext === 'js' ? '' : ': number') + ' = 42;');
    for (const mode of ['modules', 'shared']) {
      const args = ['--base', '/guide/', '--js-mode', mode, '--manifest'];
      f.run(['check', ...args]);
      f.run(['build', ...args]);
      const html = f.read('dist/sub/index.html');
      assert.ok(html.includes('href="/guide/scripts/app.js?rev=2#main"'), html);
      assert.ok(html.includes('src="/guide/scripts/app.js?rev=2#main"'), html);
      assert.deepEqual(f.manifest().files.filter(file => file.path.startsWith('scripts/')).map(file => file.path),
        ['scripts/app.js']);
    }
  }
});

test('UTF-8 BOM and non-ASCII text retain JS rewrite spans and dependency diagnostic positions', async () => {
  const f = fixture();
  f.src('pages/index.html', '<script type="module" src="../app.js"></script>');
  f.src('app.js', '\uFEFF/* 茶园 */ import {x} from "./a.ts";\nexport {x}; export const read = () => import(\x60./b.mts\x60);');
  f.src('a.ts', 'export const x: number = 1;');
  f.src('b.mts', 'export const y: number = 2;');
  f.run(['build']);
  const app = await import(pathToFileURL(f.path('dist/app.js')));
  assert.equal(app.x, 1);
  assert.equal((await app.read()).y, 2);
  assert.match(f.read('dist/app.js'), /^\uFEFF\/\* 茶园 \*\//);
  f.src('app.js', '\uFEFF// 茶\nimport "./missing.ts";');
  f.run(['check'], /app.js:2:9 error NB2001/);
});

test('JSON diagnostics agree across check, release and preview verification',()=>{
  const f=fixture();
  const command=(...args)=>spawnSync(binary,args,{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  const failure=(...args)=>{
    const p=command(...args,'--json');
    assert.equal(p.status,1);
    return JSON.parse(p.stdout).error;
  };
  f.src('pages/index.html','<p>Hello</p>\n<nb-unknown></nb-unknown>');
  const source=failure('check');
  assert.equal(source.code,'NB1001');
  assert.deepEqual(failure('release','site'),source);
  assert.equal(existsSync(f.path('site')),false);
  assert.equal(failure('check','--nonsense').code,'NB5002');
  assert.equal(failure('serve','--check').code,'NB8003');
  f.src('pages/index.html','<p>OK</p>');
  assert.equal(JSON.parse(command('release','site','--json').stdout).manifest.pages.length,1);
  for(const name of ['preview','serve']) {
    const result=JSON.parse(command(name,'--out-dir','site','--check','--json').stdout);
    assert.equal(result.verified,true);
    assert.equal(result.base,'/');
  }
  assert.equal(failure('release','site').code,'NB5001');
});

test('project JSON reports use the same manifest, warnings and source diagnostics as the compiler',()=>{
  const f = fixture();
  f.put('project/site.json','{"src":"web","pages":"views","outDir":"public","manifest":true}');
  f.put('project/web/views/home.html','<nb-button>Save</nb-button>');
  const flags = ['--config','project/site.json','--json'];
  const before = JSON.parse(f.run(['check',...flags]));
  assert.deepEqual(before.rebuilt,['views/home.html']);
  assert.deepEqual(before.warnings,[]);
  assert(!existsSync(f.path('project/public')));
  const {transfer,...analysis}=JSON.parse(f.run(['analyze',...flags]));
  assert.deepEqual(analysis,before);
  const bytes=before.manifest.files.reduce((n,f)=>n+f.bytes,0);
  assert.deepEqual(transfer,[{html:'home.html',files:2,identity:bytes,brotli:bytes,gzip:bytes}]);
  assert.deepEqual(JSON.parse(f.run(['build',...flags])),before);
  assert.deepEqual(f.manifest('project/public'),before.manifest);
  f.put('project/web/views/home.html','<p>One</p>\n<nb-missing></nb-missing>');
  const {error} = JSON.parse(f.run(['check',...flags],/^(?:)$/));
  assert.equal(error.file,'views/home.html');
  assert.equal(error.line,2);
  assert.equal(error.column,1);
  assert.equal(error.code,'NB1001');
  assert.equal(error.severity,'error');
  assert.deepEqual(f.manifest('project/public'),before.manifest);
  f.run(['serve','--json'],/NB5002/);
});

test('per-page transfer counts every reachable URL once with encoding fallback',()=>{
  const f=fixture({production:true});
  f.src('pages/a.html','<img src="../logo.png" alt=""><img src="../logo.png" alt="">');
  f.src('pages/b.html','<p>'+('Example '.repeat(150))+'</p>');
  f.src('logo.png',Buffer.from([1,2,3]));
  const {manifest,transfer}=JSON.parse(f.run(['analyze','--json']));
  assert.equal(transfer.length,2);
  for (const {html,assets} of manifest.pages) {
    const files=[html,...Object.keys(assets)];
    const bytes=(variants,ext)=>files.reduce((n,path)=>n+(variants?.find(v=>v.path===path+ext)
      ?? manifest.files.find(v=>v.path===path)).bytes,0);
    assert.deepEqual(transfer.find(row=>row.html===html),{html,files:files.length,identity:bytes(),
      brotli:bytes(manifest.brotli,'.br'),gzip:bytes(manifest.gzip,'.gz')});
  }
  assert(!existsSync(f.path('dist')));
});

test('native workflow tests expanded pages and publishes a fresh verified site without Node', () => {
  for (const template of ['minimal','shell','admin','workshop']) {
    const f = fixture({production:true});
    f.run(['init','--template',template]);
    const result=JSON.parse(f.run(['test','--json']));
    assert.deepEqual(result.warnings,[]);
    assert.equal(existsSync(f.path('dist')),false);
    if (template!=='workshop') continue;
    assert.equal(result.manifest.pages.filter(p=>p.scriptFree).length,2);
    assert.match(f.run(['release','v1']),/Verified release/);
    assert.deepEqual(f.manifest('v1'),result.manifest);
    verify(f.path('v1'),f.manifest('v1'));
    assert.match(f.run(['preview','--out-dir','v1','--check']),/workshop/);
    const before=f.read('v1/index.html');
    f.src('data/sessions.json','{"sessions":[]}');
    f.run(['release','v1'],/NB5001/);
    assert.equal(f.read('v1/index.html'),before);
    f.run(['release','src/oops'],/disjoint/);
    for (const args of [['release','v2','--no-manifest'],['release','v2','--out-dir','v3'],
      ['release','v2','--check'],['preview','--reload'],['build','--reload'],['dev','--reload','--reload']]) {
      f.run(args,/NB5002/);
    }
    assert.equal(existsSync(f.path('v2')),false);
    f.run(['release','v2']);
    assert.match(f.read('v2/index.html'),/No sessions scheduled/);
    assert.equal(existsSync(f.path('dist')),false);
    assert.ok(!readdirSync(f.cwd).some(name=>name.startsWith('.netbaui-release-')));
  }
});

test('page test diagnostics keep include locations and leave compatibility checks unchanged',()=>{
  const f=fixture();
  f.src('pages/index.html','<!doctype html><html><head><title> </title></head><body>\n'+
    '<nb-include src="../part.html"></nb-include></body></html>');
  f.src('part.html','<center>old</center>\n<img>\n<button><span aria-hidden="true">×</span></button>'+
    '<img alt=""><button aria-label="Close"></button><button>Go</button><template><img></template>');
  f.run(['check']);
  f.run(['test'],/part.html:2:1 warning NB7004/);
  const result=spawnSync(binary,['test','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  assert.equal(result.status,1);
  assert.equal(result.stderr,'');
  const {warnings}=JSON.parse(result.stdout);
  assert.deepEqual(warnings.map(w=>w.code).sort(),['NB7001','NB7002','NB7003','NB7004','NB7005','NB7101']);
  assert.equal(existsSync(f.path('dist')),false);
});

test('Front Matter selects an App Shell menu item in a CSR page',()=>{
  const f=fixture({production:true});
  f.run(['init','--template=shell']);
  const board='---\nlayout: ../layouts/shell.html\ntitle: Board\nrender: csr\nsection: home\n---\n<h1>Board</h1>';
  f.src('pages/board.nbhtml',board);
  f.run(['build','--manifest']);
  assert.match(f.read('dist/board.html'),/data-section=["']?home\b/);
  assert.equal(f.manifest().pages.find(p=>p.html==='board.html').render,'csr');
  for (const extra of ['section: other','section: true','section: ""','sections: other']) {
    f.src('pages/board.nbhtml',board.replace('section: home','section: home\n'+extra));
    f.run(['check'],/NB6001/);
  }
});

test('test recognizes label associations across components and reports unnamed controls and links',()=>{
  const f=fixture();
  f.src('pages/index.html','<!doctype html><html lang="en"><head><title>Test</title>'+
    '<meta name="viewport" content="width=device-width"></head><body>'+
    '<input id="name"><nb-include src="../part.html"></nb-include></body></html>');
  const valid='<label for="name"><span>Device</span></label><label>Zone<select></select></label>'+
    '<input type="HIDDEN"><input type="submit"><input type="reset"><input type="button" value="Save">'+
    '<input type="image" alt="Save"><textarea aria-label="Notes"></textarea><input title="Code">'+
    '<span id="target">Team</span><select aria-labelledby="target"></select>'+
    '<template><input></template><div hidden><input></div><a id="start"></a><a href="#start"><img alt="Home"></a>';
  f.src('part.html',valid);
  f.run(['test']);
  f.src('part.html',valid+'\n<input placeholder="Name"><label><select><option>Region</option></select></label>'+
    '<textarea>init</textarea><input type="button"><a href="#start"><span aria-hidden="true">!</span></a>');
  f.run(['check']);
  f.run(['test'],/part.html:2:1 warning NB7006/);
  const {status,stdout}=spawnSync(binary,['test','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  assert.equal(status,1);
  assert.deepEqual(JSON.parse(stdout).warnings.map(w=>w.code).sort(),[...Array(4).fill('NB7006'),'NB7007']);
});

test('explicit runtime groups stay available in mixed and static-only builds',()=>{
  const f=fixture({production:true});
  f.put('netbaui.config.json','{"styles":["advanced","data"]}');
  f.src('pages/guide.html','<nb-button>Read</nb-button>');
  const build=()=>JSON.parse(f.run(['build','--json'])).manifest;
  const shared='_netba/styles-shared.min.css';
  assert.ok(build().pages[0].assets[shared]);
  assert.match(f.read('dist/'+shared),/\.nb-calendar/);
  f.src('pages/app.html','<script type="module" src="../app.js"></script>');
  f.src('app.js','document.body.className=location.hash;');
  const {pages}=build();
  const small=Object.keys(pages.find(p=>p.html==='guide.html').assets).find(k=>k.endsWith('.css'));
  assert.notEqual(small,shared);
  assert.doesNotMatch(f.read('dist/'+small),/\.nb-calendar/);
  assert.match(f.read('dist/'+shared),/\.nb-calendar/);
  f.run(['build','--css-mode','shared','--manifest']);
  assert.ok(f.manifest().pages.every(p=>p.assets[shared]));
});

test('a local stylesheet permits static UI splitting without rewriting IDs or author selectors',()=>{
  const f=fixture({production:true});
  const link='<link rel="stylesheet" href="../theme.css">';
  const body='<nb-input label="Name"></nb-input><nb-button variant="primary">Save</nb-button>';
  f.src('theme.css','#nb-1 { color: green } .unused { display:none }');
  f.src('pages/guide.html',link+body);
  const build=()=>JSON.parse(f.run(['build','--json'])).manifest;
  build();
  assert.match(f.read('dist/guide.html'),/for=nb-1\b/);
  assert.match(f.read('dist/theme.css'),/#nb-1/);
  assert.match(f.read('dist/theme.css'),/\.unused/);
  f.src('pages/app.html','<script type="module" src="../app.js"></script>');
  f.src('app.js','document.body.className=location.hash;');
  const manifest=build();
  const page=manifest.pages.find(p=>p.html==='guide.html');
  const small=Object.keys(page.assets).find(k=>k.endsWith('.css') && k.startsWith('_netba/'));
  assert.ok(page.scriptFree);
  assert.ok(small && !small.includes('shared'),JSON.stringify(page));
  assert.match(f.read('dist/'+small),/\.nb-button-primary/);
  assert.doesNotMatch(f.read('dist/'+small),/\.nb-button-danger/);
  assert.match(f.read('dist/_netba/styles-shared.min.css'),/\.nb-button-danger/);
  f.src('pages/guide.html',link.replace('<link','<link onload="change()"')+body);
  assert.ok(build().pages.find(p=>p.html==='guide.html').assets['_netba/styles-shared.min.css']);
});

test('SSG audits only rendered arms and restores original locations through loops and a layout',()=>{
  const f=fixture({production:true});
  f.put('netbaui.config.json',JSON.stringify({base:'/site/',manifest:true}));
  f.src('layouts/site.nbhtml','<!doctype html><html lang="en"><head><title>@(Model.title ?? "")</title>'+
    '<meta name="viewport" content="width=device-width"></head><body>\n@RenderBody()\n</body></html>');
  f.src('pages/a.nbhtml',[
    '---','layout: ../layouts/site.nbhtml','render: ssg','model: ../data.json','---',
    '@if (Model.show) {','<button><span>@Model.action</span></button>',
    '} else {','<img>','}',
    '@foreach (var row in Model.rows) {','@if (row.enabled) {',
    '<a href="#top"><span>@row.name</span></a>','} else {','<center>Old</center>','}',
    '} @empty {','<input>','}'
  ].join('\n'));
  function run(model,status) {
    f.src('data.json',JSON.stringify(model));
    const result=spawnSync(binary,['test','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
    assert.equal(result.status,status,result.stderr+result.stdout.slice(-450));
    return JSON.parse(result.stdout).warnings.map(w=>[w.code,w.file,w.line,w.column]).sort();
  }
  const data={show:true,title:'Page',action:'Go',rows:[{enabled:true,name:'<not-a-tag>'}]};
  assert.deepEqual(run(data,0),[]);
  assert.deepEqual(run({...data,title:'',action:' ',rows:[]},1),[
    ['NB7002','layouts/site.nbhtml',1,16],['NB7005','pages/a.nbhtml',7,1],['NB7006','pages/a.nbhtml',18,1]
  ]);
  assert.deepEqual(run({...data,show:false,rows:[{enabled:true,name:'Good'},{enabled:false},
    {enabled:true,name:''},{enabled:true,name:''}]},1),[
    ['NB7004','pages/a.nbhtml',9,1],['NB7007','pages/a.nbhtml',13,1],['NB7101','pages/a.nbhtml',15,1]
  ]);
  assert(!existsSync(f.path('dist')));
  f.run(['check']);
});

test('SSR audits all possible branches and CSR checks just the static shell',()=>{
  const f=fixture();
  f.put('netbaui.config.json',JSON.stringify({base:'/',manifest:true}));
  f.src('pages/live.nbhtml','---\nrender: ssr\n---\n<!doctype html><html lang="en"><head><title>Page</title><meta name="viewport" content="width=device-width"></head><body><main>\n@if (Model.on) {\n<img>\n} else {\n<button></button>\n}\n</main></body></html>');
  f.src('pages/client.nbhtml','---\nrender: csr\n---\n<!doctype html><html lang="en"><head><title>Page</title><meta name="viewport" content="width=device-width"></head><body><input><script type="module" src="../app.js"></script></body></html>');
  f.src('app.js','export const source="<img>";');
  const r=spawnSync(binary,['test','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  assert.equal(r.status,1,r.stderr);
  assert.ok(JSON.parse(r.stdout).warnings,r.stdout);
  assert.deepEqual(JSON.parse(r.stdout).warnings.map(w=>[w.code,w.file,w.line]).sort(),[
    ['NB7004','pages/live.nbhtml',6],['NB7005','pages/live.nbhtml',8],['NB7006','pages/client.nbhtml',4]
  ]);
});

test('restarting the compiler reuses only verified variants and matches a clean publication',()=>{
  const f=fixture({production:true});
  const build=['build','--manifest'];
  const state='.dist.netbaui-state.json';
  const page=text=>'<p>'+text.repeat(240)+'</p>';
  f.src('pages/index.html',page('Hello World'));
  f.src('pages/other.html',page('Are you there?'));
  f.run(build);
  const before=f.manifest();
  const saved=JSON.parse(f.read(state));
  assert.match(saved.encoder,/^[a-f0-9]{64}$/);
  f.run(build);
  assert.deepEqual(f.manifest(),before);
  f.src('pages/other.html',page('New content'));
  f.run(build);
  f.run([...build,'--out-dir','clean']);
  assert.deepEqual(f.manifest(),f.manifest('clean'));
  verify(f.path('dist'),f.manifest());
  const variant='index.html.br';
  const br=readFileSync(f.path('dist/'+variant));
  f.put('dist/'+variant,'broken');
  f.run(build,/NB5001/);
  assert.equal(f.read('dist/'+variant),'broken');
  const changed=JSON.parse(f.read(state));
  // Even an internally consistent ownership record cannot vouch for decoded bytes.
  changed.files[variant]=hash('broken');
  f.put(state,JSON.stringify(changed));
  f.run(build);
  assert.deepEqual(readFileSync(f.path('dist/'+variant)),br);
  for(const encoder of [undefined,'obsolete']){
    f.put(state,JSON.stringify({...JSON.parse(f.read(state)),encoder}));
    f.run(build);
    assert.equal(JSON.parse(f.read(state)).encoder,saved.encoder);
    assert.deepEqual(f.manifest(),f.manifest('clean'));
  }
  rmSync(f.path('dist/index.html.gz'));
  f.run(build);
  verify(f.path('dist'),f.manifest());
});

test('test checks visible frames and disclosure names after SSG rendering with original locations',()=>{
  const f=fixture({production:true});
  f.src('pages/report.nbhtml',[
    '---','render: ssg','model: ../model.json','---',
    '<!doctype html><html lang="en"><head><title>Report</title><meta name="viewport" content="width=device-width"></head><body><main>','@if (Model.show) {','<iframe></iframe>','}',
    '<details><summary><span>@Model.label</span></summary>Info</details>',
    '<section hidden><iframe></iframe><details><summary></summary></details></section>',
    '<iframe aria-label="Calendar"></iframe><details><summary><img alt="Open"></summary></details></main></body></html>'
  ].join('\n'));
  f.src('model.json',JSON.stringify({show:true,label:' '}));
  f.run(['check']);
  const result=spawnSync(binary,['test','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  assert.deepEqual(JSON.parse(result.stdout).warnings.map(w=>[w.code,w.file,w.line,w.column]),[
    ['NB7009','pages/report.nbhtml',7,1],['NB7010','pages/report.nbhtml',9,10]
  ]);
  assert.equal(result.status,1);
  f.src('model.json',JSON.stringify({show:false,label:'Date'}));
  f.run(['test']);
  assert.equal(existsSync(f.path('dist')),false);
});

test('a persisted graph verifies inputs, shared entries, model data and all published bytes',()=>{
  const f=fixture({production:true});
  const run=(args=[])=>JSON.parse(f.run(['build','--manifest','--json',...args]));
  const state='.dist.netbaui-state.json';
  f.src('pages/index.html','<img><script type="module" src="../app.js"></script>');
  f.src('app.js','import {label} from "./lib.js"; document.title=label;');
  f.src('lib.js','export const label="abc";');
  f.src('pages/data.nbhtml','---\nrender: ssg\nmodel: ../data.json\n---\n<!doctype html><html><head><title>Data</title></head><body><p>@Model.name</p></body></html>');
  f.src('data.json','{"name":"Alice"}');
  const first=run();
  assert.equal(first.rebuilt.length,2);
  assert.equal(JSON.parse(f.read(state)).graph.version,1);
  assert.deepEqual(run().rebuilt,[]);
  // The input graph is clean, but an audit must still visit the markup.
  const audit=spawnSync(binary,['test','--manifest','--json'],{cwd:f.cwd,encoding:'utf8',env:{...process.env,PATH:''}});
  assert.equal(audit.status,1,audit.stderr);
  assert.ok(JSON.parse(audit.stdout).warnings.some(w=>w.file==='pages/index.html'));
  f.src('unrelated.md','Ignored');
  assert.deepEqual(run().rebuilt,[]);
  f.src('data.json','{"name":"Bobby"}');
  assert.deepEqual(run().manifest,run(['--out-dir','clean']).manifest);
  assert.match(f.read('dist/data.html'),/Bobby/);
  f.src('lib.js','export const label="xyz";');
  assert.deepEqual(run().manifest,run(['--out-dir','clean']).manifest);
  assert.match(f.read('dist/app.js'),/xyz/);
  f.src('pages/extra.html','<h2>Extra</h2>');
  assert.equal(run().manifest.pages.length,3);
  rmSync(f.path('src/pages/extra.html'));
  assert.equal(run().manifest.pages.length,2);
  assert.ok(!existsSync(f.path('dist/extra.html')));
  assert.ok(run(['--base','/web/']).rebuilt.length);
  run();
  const saved=JSON.parse(f.read(state));
  assert.ok(saved.graph.bundle);
  f.put(state,JSON.stringify({...saved,graph:{...saved.graph,signature:'invalid'}}));
  assert.ok(run().rebuilt.length);
  assert.deepEqual(run().rebuilt,[]);
  f.put('dist/index.html','handwritten');
  f.run(['build','--manifest'],/NB5001/);
  assert.equal(f.read('dist/index.html'),'handwritten');
});

test('default builds persist a private dependency index without publishing a manifest or source',()=>{
  const f=fixture({production:true});
  f.src('pages/index.html','<nb-button>Only in source and output</nb-button>');
  const run=(args=[])=>JSON.parse(f.run(['build','--no-manifest','--json',...args]));
  const a=run();
  const b=run();
  assert.deepEqual(b.rebuilt,[]);
  assert.deepEqual(b.manifest,a.manifest);
  assert.ok(!existsSync(f.path('dist/netbaui-manifest.json')));
  const journal=f.read('.dist.netbaui-state.json');
  assert.doesNotMatch(journal,/Only in source and output/);
  const state=JSON.parse(journal);
  state.graph.index.pages[0].html='stale.html';
  f.put('.dist.netbaui-state.json',JSON.stringify(state));
  assert.deepEqual(run(),a);
  f.src('pages/index.html','<nb-button>Updated</nb-button>');
  assert.deepEqual(run().manifest,run(['--out-dir','clean']).manifest);
  assert.match(f.read('dist/index.html'),/Updated/);
  assert.deepEqual(run().rebuilt,[]);
});

test('large graph inputs and outputs are verified across chunk boundaries including the last byte',()=>{
  const f=fixture({production:true});
  const run=(...args)=>JSON.parse(f.run(['build','--manifest','--json',...args]));
  f.src('pages/index.html','<a href="../assets/manual.pdf" download>Manual</a>');
  const data=Buffer.alloc(3*65536+1,0x33);
  f.src('assets/manual.pdf',data);
  const first=run();
  assert.deepEqual(run().rebuilt,[]);
  const output=first.manifest.files.find(item=>item.bytes===data.length).path;
  data[data.length-1]++;
  f.src('assets/manual.pdf',data);
  const edited=run();
  assert.ok(edited.rebuilt.length);
  assert.deepEqual(edited.manifest,run('--out-dir','clean').manifest);
  verify(f.path('dist'),edited.manifest);
  const target='dist/'+output;
  assert.deepEqual(readFileSync(f.path(target)),data);
  for (const manual of [data.subarray(0,-1),Buffer.concat([data,Buffer.of(1)]),Buffer.from(data)]) {
    if (manual.length===data.length) manual[65536]++;
    f.put(target,manual);
    f.run(['build','--manifest'],/NB5001/);
    assert.deepEqual(readFileSync(f.path(target)),manual);
  }
  f.put(target,data);
  assert.deepEqual(run().rebuilt,[]);
});
