import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, platform, arch } from 'node:os';
import { join, dirname } from 'node:path';
import assert from 'node:assert/strict';
import { project, version } from './src/index.mjs';

const runs = 5;
const median = values => Number(values.sort((a,b) => a-b)[Math.floor(values.length/2)].toFixed(2));
async function measure(pages, copies = 3) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(),'netba-timing-')));
  function write(file,value) {
    const path = join(cwd,'src',file);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,value);
  }
  const layout = 'layouts/base.html', first = 'pages/0.html';
  const template = '<!doctype html><html><head><title>Page {{nb:id}}</title></head><body><nb-include src="header.html"></nb-include><main><nb-slot></nb-slot></main></body></html>';
  const entry = id => '<nb-layout src="../layouts/base.html" id="'+id+'">' +
    '<nb-use src="../components/field.html" label="Plot">Tea</nb-use>'.repeat(copies) + '</nb-layout>';
  const create = outDir => project({cwd,outDir,minify:true});
  const samples = {fullMs:[],oneMs:[],layoutMs:[],retainedMiB:[]};
  async function time(key,fn,count) {
    const begin = performance.now();
    const result = await fn();
    samples[key].push(performance.now()-begin);
    assert.equal(result.rebuilt.length,count);
    return result.manifest;
  }
  try {
    write('layouts/header.html','<header><nb-include src="brand.html"></nb-include></header>');
    write('layouts/brand.html','<nb-tag>Farm</nb-tag>');
    write('components/field.html','<nb-card title="{{nb:label}}"><nb-input label="{{nb:label}}"></nb-input><nb-slot></nb-slot></nb-card>');
    for (let i=1;i<pages;i++) write('pages/'+i+'.html',entry(i));
    let totals;
    async function run(i) {
      write(first,entry(0));
      write(layout,template);
      const outDir = 'site'+i;
      global.gc();
      const start = process.memoryUsage().heapUsed;
      let app;
      const initial = await time('fullMs',() => (app = create(outDir)).build(),pages);
      totals = initial.totals;
      global.gc();
      samples.retainedMiB.push((process.memoryUsage().heapUsed-start)/1048576);
      write(first,entry('X'));
      await time('oneMs',() => app.build({changes:[first]}),1);
      write(layout,template.replace('Page','Site'));
      const actual = await time('layoutMs',() => app.build({changes:[layout]}),pages);
      if (i === runs-1) {
        const { manifest } = await create('verify').build();
        assert.deepEqual(actual,manifest);
        for (const {path} of manifest.files) {
          assert.deepEqual(readFileSync(join(cwd,outDir,path)),readFileSync(join(cwd,'verify',path)));
        }
      }
    }
    for (let i=0;i<runs;i++) await run(i);
    return {pages,copies,...Object.fromEntries(Object.entries(samples).map(([k,v]) => [k,median(v)])),totals};
  } finally {
    rmSync(cwd,{force:true,recursive:true});
  }
}
const results = [];
for (const pages of [1,10,100,1000]) results.push(await measure(pages));
results.push(await measure(1,50));
console.log(JSON.stringify({version,node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0].model,
  runs,results,processMaxRssKiB:process.resourceUsage().maxRSS},null,2));
