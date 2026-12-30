// Compare optimized publications even when the UI or the compiler changes.
// Run from the checkout with two unpacked native kits of the same API version.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const ci=process.argv[2]==='--ci';
const kits=process.argv.slice(ci?3:2).map(path=>resolve(path));
assert.equal(kits.length,ci?1:2,'Usage: node scripts/review/packing.mjs BASELINE_KIT|--ci CANDIDATE_KIT');
const env={...process.env,LC_ALL:'C',PATH:''};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const median=samples=>{
  const a=samples.toSorted((x,y)=>x-y);
  return +((a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2).toFixed(3);
};

function outputs(dir) {
  return readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{
    const path=join(e.parentPath,e.name);
    return path.slice(dir.length+1)+' '+hash(readFileSync(path));
  }).sort();
}

const staticPages={
  fleetdesk:['brief.html','errors/404.html','guide.html'],
  examples:['index.html','native.html','static/about.html','static/index.html'],
  privateNames:['index.html']
};

function sizes(dir,site) {
  const manifest=JSON.parse(readFileSync(join(dir,'netbaui-manifest.json')));
  const {files,pages}=manifest;
  for (const html of staticPages[site]??[]) {
    const page=pages.find(p=>p.html===html);
    assert.ok(page?.scriptFree,html);
    assert.doesNotMatch(readFileSync(join(dir,html),'utf8'),/<script[\s>]/i);
    assert.ok(!Object.keys(page.assets).some(path=>/\.[cm]?js$/.test(path)),html);
  }
  const result={pages:pages.length,scriptFree:pages.filter(p=>p.scriptFree).length,files:files.length,
    raw:files.reduce((sum,f)=>sum+f.bytes,0)};
  for(const [name,ext,decode] of [['gzip','.gz',gunzipSync],['brotli','.br',brotliDecompressSync]]) {
    const variants=new Map((manifest[name]||[]).map(file=>[file.path,file]));
    result[name]=files.reduce((sum,file)=>{
      const original=readFileSync(join(dir,file.path));
      assert.equal(hash(original),file.hash);
      const variant=variants.get(file.path+ext);
      if (!variant) return sum+original.length;
      const bytes=readFileSync(join(dir,variant.path));
      assert.equal(hash(bytes),variant.hash);
      assert.deepEqual(decode(bytes),original);
      return sum+bytes.length;
    },0);
  }
  return result;
}

function prepare(cwd,site) {
  const copy=(from,to)=>cpSync(from,join(cwd,to),{recursive:true});
  if(site==='fleetdesk') {
    for(const name of ['netbaui.config.json','src']) copy(join(kits[0],'fleetdesk',name),name);
    return ['pages/brief.nbhtml','交班简报预览'];
  }
  if(site==='examples') {
    copy('compiler/examples/src','src');
    return ['pages/agri/settings.html','工作区名称'];
  }
  mkdirSync(join(cwd,'src/pages'),{recursive:true});
  if(site==='features') {
    writeFileSync(join(cwd,'src/pages/index.html'),'<select id="c"><option>Apple</option></select><form id="f"><input name="x"></form>'+
      '<table id="t"></table><script type="module" src="../app.js"></script>');
    writeFileSync(join(cwd,'src/app.js'),'import {createForm} from "@netba/ui/form";'+
      'import {createSelect} from "@netba/ui/select";import {createTable} from "@netba/ui/table";'+
      'createSelect("#c",{searchable:true});createForm("#f",{});'+
      'createTable("#t",{pagination:false,columns:[{field:"name",label:"Name"}],data:[{name:"Pear"}]});');
    return ['pages/index.html','Apple'];
  }
  if(site==='privateNames') {
    writeFileSync(join(cwd,'src/pages/index.html'),'<!doctype html><html data-nb-private="local-"><head><link rel="stylesheet" href="../site.css"></head>'+
      '<body><label for="local-search-input">Search</label><input id="local-search-input" class="local-long-search-control"></body></html>');
    writeFileSync(join(cwd,'src/site.css'),'.local-long-search-control{--local-brand-color:#235;color:var(--local-brand-color)}'+
      '#local-search-input{padding:1em}.local-unused-control{border-color:red}');
    return ['pages/index.html','Search'];
  }
  writeFileSync(join(cwd,'src/pages/index.html'),'<button id="status">Confirm</button><script type="module" src="../status.ts"></script>');
  writeFileSync(join(cwd,'src/status.ts'),'const el=document.getElementById("status");const tone=location.hash?"danger":"primary";'+
    'el.className=`nb-button nb-button-${tone}`;el.classList.toggle("nb-button-block",!!location.hash);');
  return ['pages/index.html','Confirm'];
}

async function compiler(kit,index) {
  // One native bridge per kit. Pass each bridge its own matching UI distribution.
  const prev=process.env.NETBAUI_RS;
  process.env.NETBAUI_RS=join(kit,process.platform==='win32'?'netbaui-rs.exe':'netbaui-rs');
  const api=await import('../../compiler/src/native.mjs?packing='+index);
  if(prev===undefined) delete process.env.NETBAUI_RS;
  else process.env.NETBAUI_RS=prev;
  api.checkCompiler();
  return api;
}

function instance(api,index,cwd,site) {
  const [entry,marker]=prepare(cwd,site);
  const page=join(cwd,'src',entry);
  const original=readFileSync(page,'utf8');
  assert.ok(original.includes(marker));
  const settings={cwd,uiRoot:join(kits[index],'ui'),overrides:{maxCompress:true,manifest:true}};
  const args=['build','--manifest','--ui-root',settings.uiRoot];
  const opts={cwd,env,timeout:60000,encoding:'utf8'};
  const run=(...flags)=>execFileSync(api.binary,[...args,...flags],opts);
  const build=async changes=>api.unwrap((await api.request({op:'build',id:1,settings,changes,check:false})).report);
  const clean=()=>{
    rmSync(join(cwd,'dist'),{recursive:true,force:true});
    rmSync(join(cwd,'.dist.netbaui-state.json'),{force:true});
  };
  function rss(){
    clean();
    const mac=process.platform==='darwin';
    const timed=spawnSync('/usr/bin/time',[mac?'-l':'-v',api.binary,...args],opts);
    assert.equal(timed.status,0,timed.stderr);
    const match=timed.stderr.match(mac?/(\d+)\s+maximum resident set size/:/Maximum resident set size \(kbytes\):\s+(\d+)/);
    assert.ok(match,timed.stderr);
    return Number(match[1])/(mac?1048576:1024);
  }
  const dist=join(cwd,'dist');
  return {entry,dist,build,run,clean,rss,dispose:()=>api.release(1),
    edit:i=>writeFileSync(page,original.replace(marker,marker+' '+i)),
    verify(){
      if(index===kits.length-1) execFileSync(api.binary,['check','--deep',...args.slice(1)],opts);
      run('--out-dir','reference');
      assert.deepEqual(outputs(dist),outputs(join(cwd,'reference')),site+' incremental/clean mismatch');
    }};
}

const apis=[];
for(const [i,kit] of kits.entries()) apis.push(await compiler(kit,i));
const results={platform:process.platform,arch:process.arch,
  binaries:apis.map(api=>hash(readFileSync(api.binary))),sites:{}};
const work=mkdtempSync(join(tmpdir(),'netbaui-packing-review-'));
try {
  for(const site of ['fleetdesk','examples','finiteClasses','features','privateNames']) {
    const cases=apis.map((api,index)=>instance(api,index,join(work,site,String(index)),site));
    const data=results.sites[site]={};
    const order=i=>ci?[0]:i%2?[1,0]:[0,1];
    for(const name of ['cleanMs','restartMs','editMs','peakMiB']){
      const samples=cases.map(()=>[]);
      if(name==='peakMiB' && !['darwin','linux'].includes(process.platform)) continue;
      if(name==='editMs') for(const c of cases) await c.build();
      for(let i=0;i<12;i++) for(const index of order(i)){
        const c=cases[index];
        if(name==='cleanMs') c.clean();
        if(name==='editMs') c.edit(i);
        const start=performance.now();
        let value;
        if(name==='peakMiB') value=c.rss();
        else if(name==='editMs'){
          const report=await c.build([c.entry]);
          value=performance.now()-start;
          assert.deepEqual(report.rebuilt,[c.entry]);
        } else {
          c.run();
          value=performance.now()-start;
        }
        if(i>=2) samples[index].push(+value.toFixed(3));
      }
      data[name]={medians:samples.map(median),samples};
      if(name==='cleanMs') data.bytes=cases.map(c=>sizes(c.dist,site));
      if(name==='editMs') for(const c of cases) {c.verify();c.dispose();}
    }
  }
  console.log(JSON.stringify(results,null,2));
  if(ci){
    // Keep timings as observations. Size budgets are based on measured distributions.
    for (const [site,limit] of Object.entries({fleetdesk:36000,examples:46501,finiteClasses:1600})) {
      const {bytes:[size]}=results.sites[site];
      assert.ok(size.brotli<=limit,site+' Brotli bytes: '+size.brotli);
    }
  }
} finally {
  rmSync(work,{recursive:true,force:true});
}
