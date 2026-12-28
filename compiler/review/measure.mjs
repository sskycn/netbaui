import fs from 'node:fs';
import assert from 'node:assert/strict';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { begin, end, instrument } from './profile.mjs';

const root = resolve(process.argv[2] || '.');
const url = pathToFileURL(root + '/compiler/src/').href;
const mode = process.argv[3] ?? 'timing';
const profile = mode === 'profile';
if (profile) instrument(url);
const start = performance.now();
const {project, version} = await import(url+'index.mjs');
const importMs = performance.now()-start;
const {watchProject} = await import(url+'dev.mjs');
const median = values => +values.sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(3);
const memory = () => {
  global.gc();
  const {heapUsed,external,rss} = process.memoryUsage();
  return {heapUsed,external,rss};
};
const samples = {};
const fixture = fs.realpathSync(fs.mkdtempSync(join(tmpdir(),'netba-review-')));
const entry = 'pages/0.html', layout = 'layouts/base.html', component = 'components/field.html';
const card = '<nb-card title="{{nb:label}}"><nb-input label="{{nb:label}}"></nb-input><nb-slot></nb-slot></nb-card>';
const template = '<!doctype html><html><head><title>Page {{nb:id}}</title></head><body><nb-include src="header.html"></nb-include><main><nb-slot></nb-slot></main></body></html>';
const page = id => '<nb-layout src="../layouts/base.html" id="'+id+'">' +
  '<nb-use src="../components/field.html" label="Plot">Tea</nb-use>'.repeat(3) + '</nb-layout>';
let cwd, app;
const path = name => join(cwd,'src',name);
function write(name,value) {
  fs.mkdirSync(dirname(path(name)),{recursive:true});
  fs.writeFileSync(path(name),value);
}
function setup(i,count) {
  cwd = join(fixture,String(i));
  write(layout,template);
  write('layouts/header.html','<header><nb-include src="brand.html"></nb-include></header>');
  write('layouts/brand.html','<nb-tag>Farm</nb-tag>');
  write(component,card);
  for (let j=0;j<count;j++) write('pages/'+j+'.html',count === 5000 ? '<p>'+j+'</p>' : page(j));
  app = project({cwd,outDir:'site',minify:true});
}
let warmup = false;
function record(name,key,value) {
  if (!warmup) ((samples[name] ??= {})[key] ??= []).push(value);
}
async function measure(name,changes) {
  if (profile) begin();
  const cpu = process.cpuUsage();
  const before = performance.now();
  const {manifest,rebuilt} = await app.build({changes});
  const elapsed = performance.now()-before, usage = process.cpuUsage(cpu);
  record(name,'ms',elapsed);
  record(name,'cpuMs',(usage.user+usage.system)/1000);
  record(name,'pages',rebuilt.length);
  if (profile) record(name,'io',end());
  return manifest;
}
async function verify(manifest) {
  const clean = project({cwd,outDir:'clean',minify:true});
  const before = performance.now();
  const result = await clean.build();
  record('clean','ms',performance.now()-before);
  assert.deepEqual(result.manifest,manifest);
  for (const {path} of manifest.files) {
    assert.deepEqual(fs.readFileSync(join(cwd,'site',path)),fs.readFileSync(join(cwd,'clean',path)));
  }
}
async function sequence(i,count) {
  setup(i,count);
  await measure('full');
  await measure('warmFull');
  await measure('noChange',[]);
  write(entry,count === 5000 ? 'changed' : page('X'));
  const changed = await measure('one',[entry]);
  if (count === 5000) return verify(changed);
  write(layout,template.replace('Page','Site'));
  await measure('layout',[layout]);
  write(component,card+'!');
  await measure('component',[component]);
  write('img.svg','<svg/>');
  write(entry,'<img src="../img.svg">');
  await measure('addAsset',[entry,'img.svg']);
  write('img.svg','<svg> </svg>');
  await measure('asset',['img.svg']);
  write('pages/new.html','New');
  await measure('create',['pages/new.html']);
  fs.renameSync(path('pages/new.html'),path('pages/moved.html'));
  await measure('rename',['pages/new.html','pages/moved.html']);
  fs.unlinkSync(path('pages/moved.html'));
  await measure('delete',['pages/moved.html']);
  write(entry,'<nb-bad></nb-bad>');
  await assert.rejects(app.build({changes:[entry]}),{code:'NB1001'});
  write(entry,page('Recovered'));
  await verify(await measure('recovery',[entry]));
}
async function navigation(i) {
  setup('nav'+i,25);
  for (let j=0;j<16;j++) {
    write('layouts/nav'+j+'.html',j===15 ? '<img src="../shared.svg">' :
      '<nb-include src="nav'+(j+1)+'.html"></nb-include>');
  }
  write('shared.svg','<svg/>');
  write('layouts/header.html','<nb-include src="nav0.html"></nb-include><nav>'+
    '<a class="nb-link" href="#section">Area</a>'.repeat(150)+'</nav>');
  await measure('largeNavigation');
  write('shared.svg','<svg>updated</svg>');
  await measure('sharedAsset',['shared.svg']);
}
async function agri(i) {
  cwd = join(fixture,'agri'+i);
  fs.cpSync(join(root,'compiler/examples/src'),path(''),{recursive:true});
  for (const file of fs.readdirSync(path('pages'))) if (file !== 'agri') fs.rmSync(path('pages/'+file),{recursive:true});
  app = project({cwd,outDir:'site',minify:true});
  const manifest = await measure('agriFull');
  const names = new Set(manifest.pages.flatMap(p=>p.dependencies));
  record('agriFull','sourceBytes',[...names].reduce((n,f)=>n+fs.statSync(path(f)).size,0));
  for (const [key,file] of [['agriPage','pages/agri/farm.html'],['agriLayout','layouts/agri.html']]) {
    write(file,fs.readFileSync(path(file),'utf8').replace('农场','茶园'));
    await measure(key,[file]);
  }
}
async function stress() {
  setup(0,50);
  await app.build();
  const checkpoints = [];
  for (let i=1;i<=1000;i++) {
    const other = 'pages/'+(i%50)+'.html';
    const name = 'fragment'+i+'.html';
    write(name,'<img src="image.svg">');
    write('image.svg',String(i));
    write(other,page(i));
    write(entry,'<nb-include src="../'+name+'"></nb-include>');
    if (!(i%10)) write(layout,template.replace('Page','Round '+i));
    await app.build({changes:[entry,other,name,'image.svg',...(i%10?[]:[layout])]});
    fs.unlinkSync(path(name));
    await assert.rejects(app.build({changes:[name]}),{code:'NB2001'});
    write(entry,page(i));
    await app.build({changes:[entry]});
    if (!(i%100)) checkpoints.push({i,...memory(),...app.stats?.()});
  }
  app.dispose?.();
  return {checkpoints,disposed:app.stats?.()};
}
async function watch() {
  setup(0,100);
  let start, detected, finished, firstEvent;
  const observer = fs.watch(path('pages'),(_,name) => {
    if (name === '0.html') firstEvent ??= performance.now();
  });
  const watcher = watchProject({config:app.config,build(args) {
    detected = performance.now();
    return app.build(args);
  }},error => { if (error) throw error; finished?.(); });
  try {
    await watcher.ready;
    for (let i=0;i<10;i++) {
      await new Promise(resolve => {
        finished = resolve;
        firstEvent = undefined;
        start = performance.now();
        write(entry,page('Edit'+i));
      });
      const stop = performance.now();
      if (firstEvent) record('watch','eventMs',firstEvent-start);
      record('watch','detectionAndDebounce',detected-start);
      record('watch','buildMs',stop-detected);
      record('watch','totalMs',stop-start);
    }
  } finally { observer.close(); watcher.close(); }
}
try {
  const data = {version,mode,importMs};
  if (mode === 'stress') Object.assign(data,await stress());
  else if (mode === 'watch') await watch();
  else {
    const n = mode === 'large' ? 5000 : 1000;
    for (let i=0;i<=(profile ? 1 : 5);i++) {
      warmup = !i;
      if (!profile) {
        const start = performance.now();
        execFileSync(process.execPath,['-e','']);
        record('startup','ms',performance.now()-start);
      }
      await sequence(i,i ? n : 50);
      if (!profile && mode !== 'large') { await agri(i); await navigation(i); }
      app = null;
      global.gc();
    }
  }
  for (const fields of Object.values(samples)) {
    for (const [key,items] of Object.entries(fields)) fields[key] = key === 'io' ? items[0] : median(items);
  }
  console.log(JSON.stringify({...data,samples,peakKiB:process.resourceUsage().maxRSS},null,2));
} finally {
  fs.rmSync(fixture,{recursive:true,force:true});
}
