// Measure the packaged native editor. No private workbench APIs are required.
import {chromium,expect} from '@playwright/test';
import {workspace} from '../tests/studio-workspace.mjs';
import {join} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';

const edits=Number(process.env.STUDIO_BENCH_EDITS ?? 300);
if(!Number.isSafeInteger(edits) || edits<1)throw new Error('Expected a positive STUDIO_BENCH_EDITS');
const browser=await chromium.launch();
async function retained(cdp){
  await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize}=await cdp.send('Runtime.getHeapUsage');
  const {nodes,jsEventListeners}=await cdp.send('Memory.getDOMCounters');
  return {heapBytes:usedSize,nodes,jsEventListeners};
}
function budget(before,after){
  if(process.argv.includes('--check') && (after.heapBytes-before.heapBytes>8*1024*1024 || after.nodes-before.nodes>1200 ||
    after.jsEventListeners-before.jsEventListeners>120)){
    throw new Error('Studio retained too much editor state after repeated changes');
  }
}
try{
  await workspace(async(studio,app,cwd)=>{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    const cdp=await page.context().newCDPSession(page);
    const paragraphs=1200;
    const raw=Array.from({length:paragraphs},(_,i)=>'<p>Paragraph '+i+'</p>').join('');
    writeFileSync(join(cwd,'src/pages/index.html'),'<!doctype html><html lang="en"><head><title>Bench</title></head><body>'+raw+'</body></html>');
    await page.goto(studio+'workbench');
    const frame=page.frameLocator('#canvas');
    await expect(frame.locator('p')).toHaveCount(paragraphs);
    await frame.locator('p').first().click();
    const before=await retained(cdp);
    for(const cpu of [1,3]){
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
      const samples=await page.evaluate(async cpu=>{
        const results={};
        const doc=document.getElementById('canvas').contentDocument;
        for(const [label,prop] of [['文本','textContent'],['标题','title'],['外边距','marginTop']]){
          const times=[];
          for(let i=0;i<16;i++){
            const field=document.querySelector('#inspect input[aria-label="'+label+'"]');
            const value=prop==='marginTop'?(i+1)+'px':'Iteration '+cpu+'-'+i;
            const start=performance.now();
            field.value=value;
            field.dispatchEvent(new Event('change'));
            await new Promise((resolve,reject)=>{
              const timer=setTimeout(()=>reject(new Error('Editor update timeout')),5000);
              const check=()=>{
                const element=doc.querySelector('p');
                const actual=prop==='marginTop'?doc.defaultView.getComputedStyle(element)[prop]:element[prop];
                if(actual!==value || document.getElementById('inspect').inert)return requestAnimationFrame(check);
                clearTimeout(timer);
                doc.body.getBoundingClientRect();
                resolve();
              };
              requestAnimationFrame(check);
            });
            if(i)times.push(performance.now()-start);
          }
          times.sort((a,b)=>a-b);
          results[prop]={p50:times[7],p95:times[14]};
        }
        return {properties:results,rows:document.querySelectorAll('#tree button').length};
      },cpu);
      const rect=await page.locator('[data-handle=width]').boundingBox();
      await page.mouse.move(rect.x+3,rect.y+3);
      await page.mouse.down();
      const fps=await page.evaluate(async()=>{
        const el=document.querySelector('[data-handle=width]');
        const x=el.getBoundingClientRect().x;
        const start=performance.now();
        let frames=0;
        while(performance.now()-start<1500){
          const now=await new Promise(requestAnimationFrame);
          el.dispatchEvent(new PointerEvent('pointermove',{clientX:x-80+60*Math.sin(now/160)}));
          frames++;
        }
        if(!document.querySelector('.measure'))throw new Error('No active drag');
        return frames*1000/(performance.now()-start);
      });
      await page.mouse.up();
      await expect(page.locator('#inspect')).not.toHaveAttribute('inert','');
      console.log(JSON.stringify({cpu,paragraphs,...samples,fps}));
      if(process.argv.includes('--check') && (fps<30 || Object.values(samples.properties).some(p=>p.p50>100)))throw new Error('Studio interaction exceeded budget');
    }
    // Opening history flushes queued draft writes before the second sample.
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    await page.locator('#versions').click();
    await expect(page.locator('#content select')).toBeVisible();
    await page.keyboard.press('Escape');
    const after=await retained(cdp);
    console.log(JSON.stringify({before,after}));
    budget(before,after);
    await page.close();
  },'minimal');

  // Combine a near-limit document with an external stylesheet, independent
  // page entries and a deep series of changes beyond the undo history cap.
  await workspace(async(studio,app,cwd)=>{
    const dir=join(cwd,'src/pages');
    mkdirSync(join(dir,'catalog'),{recursive:true});
    const skeleton='<html lang="en"><head><title>Catalog</title></head><body>';
    for(let i=0;i<32;i++)writeFileSync(join(dir,'catalog',i+'.html'),skeleton+'Product '+i+'</body></html>');
    writeFileSync(join(dir,'list.css'),'.catalog { margin: 1rem; }');
    const cards='<article class="nb-card"><h2>Product</h2><form><label>Name<input name="name"></label><select><option>One</option></select><button>Save</button></form></article>'.repeat(410);
    writeFileSync(join(dir,'index.html'),skeleton.replace('</head>','<link href="./list.css" rel="stylesheet"></head>')+'<p class="catalog">编辑</p>'+cards+'</body></html>');
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    const cdp=await page.context().newCDPSession(page);
    let scans=0,writes=0;
    page.on('request',r=>{
      if(r.url().endsWith('/work/scan'))scans++;
      if(r.url().endsWith('/work/drafts') && r.postDataJSON().changes?.length)writes++;
    });
    await page.goto(studio+'workbench');
    const frame=page.frameLocator('#canvas');
    await expect(frame.locator('article')).toHaveCount(410,{timeout:15000});
    await frame.locator('p').click();
    const margin=page.locator('#inspect input[aria-label="外边距"]');
    await margin.fill('2rem');
    await margin.press('Tab');
    await expect(page.locator('#tabs')).toContainText('list.css');
    await expect(page.locator('#inspect')).not.toHaveAttribute('inert','');
    const before=await retained(cdp);
    const start=scans,initialWrites=writes;
    const times=await page.evaluate(async edits=>{
      const samples=[];
      const doc=document.querySelector('#canvas').contentDocument;
      for(let i=0;i<edits;i++){
        const field=document.querySelector('#inspect input[aria-label="标题"]');
        const value='Title 中文 '+i;
        const start=performance.now();
        field.value=value;
        field.dispatchEvent(new Event('change'));
        do {
          await new Promise(requestAnimationFrame);
          if(performance.now()-start>5000)throw new Error('Sustained edit timeout');
        } while(doc.querySelector('p').title!==value || document.getElementById('inspect').inert);
        if(!document.querySelector('#code').value.includes(value))throw new Error('Source diverged');
        samples.push(performance.now()-start);
      }
      samples.sort((a,b)=>a-b);
      const quantile=p=>samples[Math.ceil(edits*p)-1];
      return {p50:quantile(.5),p95:quantile(.95),max:samples.at(-1)};
    },edits);
    const flush=performance.now();
    await page.locator('#versions').click();
    await expect(page.locator('#content select')).toBeVisible({timeout:15000});
    const flushMs=performance.now()-flush;
    await page.keyboard.press('Escape');
    const after=await retained(cdp);
    console.log(JSON.stringify({pages:33,forms:410,edits,writes:writes-initialWrites,flushMs,scans:scans-start,...times,before,after}));
    budget(before,after);
    if(process.argv.includes('--check') && (times.p95>100 || scans!==start))throw new Error('Sustained editing exceeded budget');
    await page.close();
  },'minimal');

  // Measure view updates in a real generated page, independently of the
  // editor. Search and sorting are local and must never refetch the ledger.
  await workspace(async(studio,app,cwd)=>{
    const {inventory}=await import('../tests/fixtures/inventory.mjs');
    inventory(cwd);
    const page=await browser.newPage();
    const cdp=await page.context().newCDPSession(page);
    const rows=Array.from({length:12000},(_,i)=>({id:i+1,name:'Batch '+i,qty:12000-i,price:'0.10',value:'0.20'}));
    const data=JSON.stringify({items:rows});
    let reads=0;
    await page.route('**/api/stock',r=>{reads++;return r.fulfill({contentType:'application/json',body:data});});
    await page.goto(studio+'workbench');
    await expect(page.locator('#data-center')).toBeEnabled();
    await page.locator('#build').click();
    await expect(page.locator('#log')).toContainText('构建完成',{timeout:15000});
    await page.goto(app+'stock.html');
    await expect(page.locator('#stock tbody')).toContainText('Batch 11999');
    const before=await retained(cdp);
    const stats=await page.evaluate(async()=>{
      const field=document.getElementById('search');
      const samples=[];
      for(let i=0;i<42;i++){
        const start=performance.now();
        field.value=i%2?'':'Batch 42';
        field.dispatchEvent(new Event('input',{bubbles:true}));
        const expected=i%2?'Batch 11999':'Batch 4299';
        do{
          await new Promise(requestAnimationFrame);
          if(performance.now()-start>5000)throw new Error('Ledger render timeout');
        }while(!document.querySelector('#stock tbody').textContent.includes(expected));
        if(i>=2)samples.push(performance.now()-start);
      }
      samples.sort((a,b)=>a-b);
      return {p50:samples[19],p95:samples[37],max:samples.at(-1)};
    });
    const after=await retained(cdp);
    console.log(JSON.stringify({rows:rows.length,reads,...stats,before,after}));
    budget(before,after);
    if(reads!==1)throw new Error('Filtering repeated the ledger request');
    await page.close();
  },'minimal');
}finally{await browser.close();}
