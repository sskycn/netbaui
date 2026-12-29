// Compare native kits in isolated Fleetdesk checkouts, with no Node on the CLI PATH.
// Usage: node scripts/review/reload.mjs /path/to/before/netbaui-rs /path/to/after/netbaui-rs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { binary, root } from '../../compiler/src/native.mjs';
import { development } from '../../tests/studio-workspace.mjs';

const median = values => values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
const read = path => readFileSync(path,'utf8');

async function measure(browser,kit) {
  const cwd = mkdtempSync(join(tmpdir(),'fleetdesk-live-'));
  const env = {...process.env,PATH:''};
  const page = await browser.newPage();
  try {
    cpSync(join(root,'examples/applications/fleetdesk'),cwd,{recursive:true});
    execFileSync(kit || binary,[...(kit ? [] : ['--ui-root',root]),'openapi','--write'],{cwd,env});
    await development(cwd,async (_,base)=>{
      const source = join(cwd,'src/assets/shell.css');
      const original = read(source);
      const built = join(cwd,'dist/assets/shell.css');
      let revisions=0, downloads=0, loads=0;
      page.on('request',request=>{
        if (request.url()===base+'_netbaui/revision') revisions++;
        if (request.url().includes('__nb_css')) downloads++;
      });
      await page.goto(base+'devices/');
      const field = page.getByLabel('关键词');
      await field.fill('draft');
      page.on('load',()=>loads++);
      const initial = revisions;
      await sleep(2300);
      const idle = revisions-initial;
      const publish=[], applied=[];
      // Vary the edit phase. Never synchronize edits to revision responses.
      for (const pause of [70,380,135,620,220,500,60,300,440]) {
        await sleep(pause);
        const value = (applied.length+11)+'px';
        const start = performance.now();
        writeFileSync(source,original+'\nbody.shell { outline-offset: '+value+' }\n');
        while (!read(built).includes('outline-offset: '+value)) {
          if (performance.now()-start>5000) throw Error('Publication timed out');
          await sleep(2);
        }
        publish.push(performance.now()-start);
        await page.waitForFunction(px=>getComputedStyle(document.body).outlineOffset===px,value,{timeout:5000});
        applied.push(performance.now()-start);
      }
      const swaps = downloads;
      const other = join(cwd,'src/pages/index.html');
      writeFileSync(other,read(other).replace('分区运行率','分区运行情况'));
      await sleep(1700);
      assert.match(read(join(cwd,'dist/index.html')),/分区运行情况/);
      assert.equal(await field.inputValue(),'draft');
      assert.equal(loads,0);
      assert.equal(downloads,swaps);
      console.log(JSON.stringify({kit:kit || binary,browser:browser.version(),idle,swaps,loads,
        publishMs:median(publish),appliedMs:median(applied),publish,applied}));
    },{kit,env,flags:['--reload'],base:'/ops/'});
  } finally {
    await page.close();
    rmSync(cwd,{recursive:true,force:true});
  }
}

const browser = await chromium.launch();
try {
  const kits = process.argv.slice(2).map(file=>resolve(file));
  for (const kit of kits.length ? kits : [undefined]) await measure(browser,kit);
} finally {
  await browser.close();
}
