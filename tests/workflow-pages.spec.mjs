import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { startSite } from './serve-site.mjs';

test.use({ javaScriptEnabled:true });
test('built schedule has no JavaScript and links to an independent client entry', async ({page})=>{
  const cwd=mkdtempSync(join(tmpdir(),'netbaui-workshop-'));
  let site;
  try {
    cpSync(join(root,'docs/workflow-example'),cwd,{recursive:true});
    execFileSync(binary,['build','--ui-root',root],{cwd,env:{...process.env,PATH:''}});
    site=await startSite(binary,cwd,{},[]);
    const scripts=[];
    page.on('request',req=>{ if(req.resourceType()==='script') scripts.push(req.url()); });
    await page.goto(site.url);
    await expect(page.getByRole('listitem')).toHaveText(['HTML & CSS','Native modules']);
    expect(scripts).toEqual([]);
    await page.getByRole('link',{name:'Count visitors'}).click();
    const add=page.getByRole('button',{name:'Add visitor'});
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('1');
    expect(scripts).toEqual([site.url+'scripts/counter.js']);
    const missing=await page.goto(site.url+'unknown/nested');
    expect(missing.status()).toBe(404);
    await page.getByRole('link',{name:'Schedule'}).click();
    await expect(page).toHaveTitle('Workshop');
  } finally {
    await site?.stop();
    rmSync(cwd,{recursive:true,force:true});
  }
});

test('published resource module shares reads and tears down subscribers in the browser',async ({page})=>{
  await page.goto('/examples/minimal/');
  const result=await page.evaluate(async ()=>{
    const {createResource}=await import('/dist/resource.js');
    const owner=new AbortController();
    const seen=[];
    let calls=0;
    const data=createResource(async (id,{signal})=>{
      calls++;
      signal.throwIfAborted();
      return 'record '+id;
    },{maxAge:10000});
    data.subscribe(s=>seen.push(s.status),{signal:owner.signal});
    const first=data.read(7);
    const shared=data.read(7)===first;
    await first;
    owner.abort();
    const cached=await data.read(7);
    data.clear();
    const cancelled=data.read(8);
    data.destroy();
    return {seen,shared,cached,calls,reason:await cancelled.catch(error=>error.name)};
  });
  expect(result).toEqual({seen:['loading','ready'],shared:true,cached:'record 7',calls:1,reason:'AbortError'});
});
