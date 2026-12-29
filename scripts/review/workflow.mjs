// Cold browser observations, separate from the manifest's potential transfer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { binary, root } from '../../compiler/src/native.mjs';
import { startSite } from '../../tests/serve-site.mjs';

const median = samples => samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)];
async function measure(browser,source,kit) {
  const cwd = mkdtempSync(join(tmpdir(),'netbaui-transfer-'));
  const fleet = source.endsWith('fleetdesk');
  const run = (...args) => JSON.parse(execFileSync(kit || binary,[...(kit ? [] : ['--ui-root',root]),...args,'--json'],
    {cwd,env:{...process.env,PATH:''},encoding:'utf8'}));
  let site;
  try {
    cpSync(join(root,source),cwd,{recursive:true});
    if (fleet) run('openapi','--write');
    const analysis=run('analyze');
    assert.deepEqual(run('build').manifest,analysis.manifest);
    site=await startSite(kit || binary,cwd,{},[]);
    console.log(source,analysis.manifest.version);
    for (const {html:name,scriptFree} of analysis.manifest.pages) {
      const expected=analysis.transfer.find(item=>item.html===name);
      const samples=[];
      for (let i=0;i<5;i++) {
        const page=await browser.newPage();
        try {
          const cdp=await page.context().newCDPSession(page);
          await cdp.send('Performance.enable');
          await page.goto(site.url+name);
          if (fleet && name==='index.html') await page.locator('#overview').waitFor();
          if (fleet && name.endsWith('/index.html')) await page.locator('tbody tr').first().waitFor();
          const {metrics}=await cdp.send('Performance.getMetrics');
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
          result.scriptMs=Number((metrics.find(m=>m.name==='ScriptDuration').value*1000).toFixed(2));
          assert.equal(result.files,expected.files);
          assert.equal(result.body,expected.brotli);
          assert.equal(result.script===0,scriptFree);
          samples.push(result);
        } finally { await page.close(); }
      }
      console.log(name,Object.fromEntries(Object.keys(samples[0]).map(key=>[key,median(samples.map(s=>s[key]))])));
    }
  } finally {
    await site?.stop();
    rmSync(cwd,{recursive:true,force:true});
  }
}

const browser=await chromium.launch();
try {
  console.log('Chromium',browser.version(),'· median of five fresh contexts');
  await measure(browser,'docs/workflow-example');
  await measure(browser,'examples/applications/fleetdesk',process.env.FLEETDESK_KIT);
} finally {
  await browser.close();
}
