// Compare two native kits against identical generated Fleetdesk sources.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const kits=process.argv.slice(2);
assert.equal(kits.length,2,'Usage: node scripts/review/restart.mjs BASELINE_KIT CANDIDATE_KIT');
const work=mkdtempSync(join(tmpdir(),'netbaui-restart-'));
const cli=process.platform==='win32'?'netbaui-rs.exe':'netbaui-rs';
const env={...process.env,PATH:''};
const median=values=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return (sorted[4]+sorted[5])/2;
};

function outputs(cwd) {
  const dir=join(cwd,'dist');
  return readdirSync(dir,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()).map(entry=>{
    const file=join(entry.parentPath,entry.name);
    return file.slice(dir.length+1)+' '+createHash('sha256').update(readFileSync(file)).digest('hex');
  }).sort();
}

try {
  const cases=kits.map((kit,index)=>{
    const cwd=join(work,String(index));
    for (const file of ['netbaui.config.json','src','operations.yaml']) {
      cpSync(join(kits[0],'fleetdesk',file),join(cwd,file),{recursive:true});
    }
    const editor=join(cwd,'src/pages/brief.nbhtml');
    const original=readFileSync(editor,'utf8');
    assert.ok(original.includes('交班简报预览'));
    const run=args=>execFileSync(resolve(kit,cli),args,{cwd,env,encoding:'utf8',timeout:60000});
    return {cwd,run,editor,original,version:run(['--version']).trim()};
  });
  const result={versions:cases.map(c=>c.version),milliseconds:{}};
  for(const [name,args] of [
    ['clean',['build','--manifest']],['restart',['build','--manifest']],
    ['check',['check','--json']],['openapi',['openapi','operations.yaml','--list','--json']],
    ['edit',['build','--manifest']]
  ]) {
    const samples=[[],[]];
    for(let i=0;i<12;i++){
      for(const index of i%2 ? [1,0] : [0,1]){
        const {cwd,run,editor,original}=cases[index];
        if(name==='clean'){
          rmSync(join(cwd,'dist'),{recursive:true,force:true});
          rmSync(join(cwd,'.dist.netbaui-state.json'),{force:true});
        }
        if(name==='edit') writeFileSync(editor,original.replace('交班简报预览','交班简报预览 '+i));
        const start=performance.now();
        run(args);
        if(i>=2) samples[index].push(+(performance.now()-start).toFixed(3));
      }
      if(args[0]==='build'){
        const [prior,current]=cases.map(c=>outputs(c.cwd));
        assert.deepEqual(current,prior,name+' publication differs');
        result.files=prior.length;
      }
    }
    result.milliseconds[name]={medians:samples.map(median),samples};
    if(name==='clean'){
      const manifest=JSON.parse(readFileSync(join(cases[1].cwd,'dist/netbaui-manifest.json'),'utf8'));
      result.bytes={};
      for(const [name,ext] of [['files',''],['brotli','.br'],['gzip','.gz']]){
        const sizes=new Map((manifest[name]||[]).map(file=>[file.path,file.bytes]));
        result.bytes[name]=manifest.files.reduce((sum,file)=>sum+(sizes.get(file.path+ext)??file.bytes),0);
      }
    }
  }
  console.log(JSON.stringify(result,null,2));
} finally {
  rmSync(work,{recursive:true,force:true});
}
