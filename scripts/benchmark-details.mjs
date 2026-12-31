import {chromium, webkit} from '@playwright/test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {listen} from '../tests/serve-site.mjs';

const probe=createServer();
const origin=await listen(probe);
await new Promise(resolve=>probe.close(resolve));
const server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:new URL(origin).port}});
try{
  await once(server.stdout,'data');
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try{
      const page=await browser.newPage();
      await page.goto(origin+'/src/data/details.js');
      for(const n of [500,1000,2000]){
        const sample=await page.evaluate(async n=>{
          const {detailRows}=await import('/src/data/details.js');
          const form=document.createElement('form'),table=document.createElement('table');
          form.append(table);
          document.body.replaceChildren(form);
          const controller=new AbortController();
          const columns=[
            {name:'id',kind:'decimal',unique:true},
            {name:'limit',kind:'integer',readonly:true,min:1},
            {name:'qty',kind:'integer',min:1,atMost:'limit',total:true},
            {name:'price',kind:'decimal',total:true},
            {name:'cost',op:'multiply',left:'qty',right:'price',kind:'decimal',total:true},
            ...['a','b','c','d'].map(name=>({kind:'string',name}))
          ];
          const patches=[];
          const update=detailRows(table,{columns,incremental:true,uniqueBy:[['a','b']]},p=>patches.push(p),controller.signal);
          const rows=Array.from({length:n},(_,i)=>({id:i+1,qty:2,limit:100,price:'0.099'}));
          const start=performance.now();
          update(rows);
          const init=performance.now()-start, nodes=table.querySelectorAll('*').length;
          const input=table.querySelector('[aria-label="qty · 1"]');
          function edit(el,value){
            el.value=value;
            el.dispatchEvent(new Event('input',{bubbles:true}));
          }
          const times=[];
          for(let i=1;i<=60;i++){
            const before=performance.now();
            edit(input,i);
            times.push(performance.now()-before);
          }
          await Promise.resolve();
          const merged=patches.length===1 && patches[0].changes.length===1 && patches[0].changes[0].row.qty===60;
          const paste=(field,items)=>{
            const event=new Event('paste',{bubbles:true,cancelable:true});
            Object.defineProperty(event,'clipboardData',{value:{getData:()=>items.join('\\n')}});
            field.dispatchEvent(event);
          };
          const first=()=>table.querySelector('[aria-label="id · 1"]');
          const before=performance.now();
          paste(first(),Array(n).fill('1.00'));
          const repeated=!form.checkValidity();
          paste(first(),rows.map(r=>r.id));
          paste(table.querySelector('[aria-label="a · 1"]'),rows.map((r,i)=>'item\\t'+(i===n-1?1:r.id)));
          const hidden=!form.checkValidity();
          const pasteMs=performance.now()-before;
          update.reportValidity();
          const viewport=table.parentElement;
          for(const ratio of [1,0.5,0,1]){
            viewport.scrollTop=viewport.scrollHeight*ratio;
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          }
          const last=table.querySelector('[aria-label="b · '+n+'"]');
          const scroll=last?.getAttribute('aria-invalid')==='true';
          if(last)edit(last,'last');
          const valid=form.checkValidity() && update.snapshot().at(-1).b==='last';
          update(rows);
          edit(table.querySelector('[aria-label="id · 2"]'),'1.00');
          const duplicate=!form.checkValidity();
          update([{...rows[0],limit:0,qty:0}]);
          const readonly=table.querySelector('td:nth-child(2)').getAttribute('aria-invalid');
          controller.abort();
          return {n,init,nodes,merged,repeated,hidden,scroll,valid,pasteMs,p95:times.sort((a,b)=>a-b)[56],duplicate,readonly};
        },n);
        console.log(engine.name(),sample);
        assert(sample.merged && sample.repeated && sample.hidden && sample.scroll && sample.valid);
        assert(sample.duplicate && sample.readonly==='true' && sample.nodes<1200);
      }
    }finally{await browser.close();}
  }
}finally{server.kill();}
