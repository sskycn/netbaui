// Cold browser observations, separate from the manifest's potential transfer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { binary, root } from '../../compiler/src/native.mjs';
import { startSite } from '../../tests/serve-site.mjs';

const cwd = mkdtempSync(join(tmpdir(),'netbaui-transfer-'));
const median = samples => samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)];
let site, browser;
try {
  cpSync(join(root,'docs/workflow-example'),cwd,{recursive:true});
  const run = command => JSON.parse(execFileSync(binary,[command,'--ui-root',root,'--json'],
    {cwd,env:{...process.env,PATH:''},encoding:'utf8'}));
  const analysis=run('analyze');
  assert.deepEqual(run('build').manifest,analysis.manifest);
  site=await startSite(binary,cwd,{},[]);
  browser=await chromium.launch();
  console.log('Chromium',browser.version(),'· median of five fresh contexts');
  for (const name of ['index.html','counter.html']) {
    const expected=analysis.transfer.find(item=>item.html===name);
    const samples=[];
    for (let i=0;i<5;i++) {
      const page=await browser.newPage();
      try {
        await page.goto(site.url+name);
        const result=await page.evaluate(()=>{
          const [nav]=performance.getEntriesByType('navigation');
          const files=[nav,...performance.getEntriesByType('resource')];
          const scripts=files.filter(f=>f.initiatorType==='script');
          const metrics={
            files:files.length, body:files.reduce((n,f)=>n+f.encodedBodySize,0),
            script:scripts.reduce((n,f)=>n+f.encodedBodySize,0), load:nav.loadEventEnd
          };
          const button=document.querySelector('#counter button');
          if (button) {
            const start=performance.now();
            for (let i=0;i<1000;i++) button.click();
            metrics.clicks=performance.now()-start;
            if (document.querySelector('output').value!=='1000') throw new Error('Stale count');
          }
          return metrics;
        });
        assert.equal(result.files,expected.files);
        assert.equal(result.body,expected.brotli);
        assert.equal(result.script===0,name==='index.html');
        samples.push(result);
      } finally { await page.close(); }
    }
    console.log(name,Object.fromEntries(Object.keys(samples[0]).map(key=>[key,median(samples.map(s=>s[key]))])));
  }
} finally {
  await browser?.close();
  await site?.stop();
  rmSync(cwd,{recursive:true,force:true});
}
