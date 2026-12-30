// Measure the packaged native editor. No private workbench APIs are required.
import {chromium,expect} from '@playwright/test';
import {workspace} from '../tests/studio-workspace.mjs';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';

const browser=await chromium.launch();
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
    async function retained(){
      await cdp.send('HeapProfiler.collectGarbage');
      const {usedSize}=await cdp.send('Runtime.getHeapUsage');
      const {nodes,jsEventListeners}=await cdp.send('Memory.getDOMCounters');
      return {heapBytes:usedSize,nodes,jsEventListeners};
    }
    const before=await retained();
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
    const after=await retained();
    console.log(JSON.stringify({before,after}));
    if(process.argv.includes('--check') && (after.heapBytes-before.heapBytes>8*1024*1024 || after.nodes-before.nodes>paragraphs)){
      throw new Error('Studio retained too much editor state after repeated changes');
    }
    await page.close();
  },'minimal');
}finally{await browser.close();}
