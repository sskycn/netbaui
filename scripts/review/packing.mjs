// Compare optimized publications even when the UI or the compiler changes.
// Run from the checkout with two unpacked native kits of the same API version.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const kits=process.argv.slice(2).map(path=>resolve(path));
assert.equal(kits.length,2,'Usage: node scripts/review/packing.mjs BASELINE_KIT CANDIDATE_KIT');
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

function sizes(dir) {
  const manifest=JSON.parse(readFileSync(join(dir,'netbaui-manifest.json')));
  const {files,pages}=manifest;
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
  for(const site of ['fleetdesk','examples','finiteClasses']) {
    const cases=apis.map((api,index)=>instance(api,index,join(work,site,String(index)),site));
    const data=results.sites[site]={};
    const order=i=>i%2?[1,0]:[0,1];
    for(const name of ['cleanMs','restartMs','editMs','peakMiB']){
      const samples=[[],[]];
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
      if(name==='cleanMs') data.bytes=cases.map(c=>sizes(c.dist));
      if(name==='editMs') for(const c of cases) {c.verify();c.dispose();}
    }
  }
  console.log(JSON.stringify(results,null,2));
} finally {
  rmSync(work,{recursive:true,force:true});
}
