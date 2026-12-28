// Execute the native binary with an empty PATH from a consumer outside the checkout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL, fileURLToPath } from 'node:url';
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

function fixture() {
  const cwd = mkdtempSync(join(work,'consumer-'));
  const path = name => join(cwd,name);
  const put = (name,data) => {
    mkdirSync(dirname(path(name)),{recursive:true});
    writeFileSync(path(name),data);
  };
  const src = (name,data) => put('src/'+name,data);
  const read = name => readFileSync(path(name),'utf8');
  const run = (args,error) => {
    const result = spawnSync(binary,args,{cwd,encoding:'utf8',env:{...process.env,PATH:''}});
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
  assert.deepEqual(files,[...expected.keys(),'netbaui-manifest.json'].sort());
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
  for (const args of [['--css-mode','page'],['--js-mode','shared'],['--optimize'],['--base','/../'],['--other']]) {
    f.run(['build',...args],/NB5002/);
  }
  for (const value of ['{','{"manual":"0"}','{"extra":["../x"]}','{"unknown":false}','{"maxBytes":0}']){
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
