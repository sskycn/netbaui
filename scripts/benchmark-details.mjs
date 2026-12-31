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
          const update=detailRows(table,{columns},()=>{},controller.signal);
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
          edit(table.querySelector('[aria-label="id · 2"]'),'1.00');
          const duplicate=!form.checkValidity();
          update([{...rows[0],limit:0,qty:0}]);
          const readonly=table.querySelector('td:nth-child(2)').getAttribute('aria-invalid');
          controller.abort();
          return {n,init,nodes,p95:times.sort((a,b)=>a-b)[56],duplicate,readonly};
        },n);
        console.log(engine.name(),sample);
        assert(sample.duplicate && sample.readonly==='true' && sample.nodes<1200);
      }
    }finally{await browser.close();}
  }
}finally{server.kill();}
