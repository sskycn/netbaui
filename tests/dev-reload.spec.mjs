import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { studioHeaders, workspace } from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});

test('dev --reload keeps inputs across CSS edits and reloads changed markup',async ({page})=>{
  await workspace(async (studio,preview,cwd)=>{
    const css=join(cwd,'src/assets/live.css');
    const html=join(cwd,'src/pages/refresh.html');
    const built=join(cwd,'dist/refresh.html');
    const source='<!doctype html><html lang="en"><head><title>Live</title>'+
      '<link rel="stylesheet" href="../assets/live.css"></head><body><h1>Before</h1>'+
      '<label>Name <input></label></body></html>';
    writeFileSync(css,'h1 { color: red }');
    writeFileSync(html,source);
    await expect.poll(()=>existsSync(built)).toBe(true);
    await page.goto(preview+'refresh.html');
    const heading=page.getByRole('heading');
    await expect(heading).toHaveCSS('color','rgb(255, 0, 0)');
    await page.getByLabel('Name').fill('keep');
    const url=preview+'_netbaui/revision';
    const initial=await (await page.request.get(url)).text();
    let downloads=0;
    page.on('request',r=>{
      if (r.url().includes('live.css?__nb_css')) downloads++;
    });
    writeFileSync(css,'h1 { color: blue }');
    await expect.poll(async()=> (await page.request.get(url)).text()).not.toBe(initial);
    await expect(heading).toHaveCSS('color','rgb(0, 0, 255)');
    await expect(page.getByLabel('Name')).toHaveValue('keep');
    const revision=await (await page.request.get(url)).text();
    expect(revision).not.toBe(initial);
    expect(downloads).toBe(1);
    writeFileSync(html,'<nb-include src="../missing.html"></nb-include>');
    // Wait for the rejection itself, independent of watcher timing.
    const headers=await studioHeaders(studio);
    await expect.poll(async()=>{
      const state=await page.request.post(studio+'state',{headers,data:{}});
      return (await state.json()).error;
    }).toContain('missing.html');
    expect(await (await page.request.get(url)).text()).toBe(revision);
    await expect(heading).toHaveText('Before');
    writeFileSync(html,source.replace('Before','After'));
    await expect(heading).toHaveText('After');
    expect(readFileSync(built,'utf8')).not.toContain('_netbaui/reload');
    expect(existsSync(join(cwd,'dist/_netbaui'))).toBe(false);
  },'shell',{},['--reload','--precompress']);
});

test('plain dev responses do not include the reload client',async ({request})=>{
  await workspace(async (_,preview,cwd)=>{
    await expect.poll(()=>existsSync(join(cwd,'dist/index.html'))).toBe(true);
    expect((await request.get(preview+'_netbaui/revision')).status()).toBe(404);
    expect(await (await request.get(preview)).text()).toBe(readFileSync(join(cwd,'dist/index.html'),'utf8'));
  });
});

test('failed CSS swaps keep the previous sheet until a successful retry',async({page})=>{
  await workspace(async(_,base,cwd)=>{
    const css=join(cwd,'src/live.css');
    const other=join(cwd,'src/panel.css');
    writeFileSync(css,'h1{color:red}');
    writeFileSync(other,'h1{padding:1px}');
    writeFileSync(join(cwd,'src/pages/retry.html'),'<link id="panel" rel="stylesheet" href="../panel.css"><link rel="stylesheet" media="screen" href="../live.css?v=1"><h1>Retry</h1>');
    await expect.poll(()=>existsSync(join(cwd,'dist/retry.html'))).toBe(true);
    await page.goto(base+'retry.html');
    const heading=page.locator('h1');
    await expect(heading).toHaveCSS('color','rgb(255, 0, 0)');
    let failing=true, attempts=0;
    await page.route(/live\.css.*__nb_css/,async route=>{
      attempts++;
      if (failing) await route.abort();
      else await route.continue();
    });
    writeFileSync(css,'h1{color:blue}');
    writeFileSync(other,'h1{padding:3px}');
    await expect.poll(()=>attempts).toBeGreaterThanOrEqual(2);
    await expect(heading).toHaveCSS('color','rgb(255, 0, 0)');
    await expect(heading).toHaveCSS('padding-top','1px');
    failing=false;
    await expect(heading).toHaveCSS('color','rgb(0, 0, 255)');
    await expect(heading).toHaveCSS('padding-top','3px');
    await expect(page.locator('link#panel')).toHaveCount(1);
    await expect(page.locator('link[href*="live.css"]')).toHaveCount(1);
    await expect(page.locator('link[href*="live.css"]')).toHaveAttribute('media','screen');
    expect(new URL(await page.locator('link[href*="live.css"]').evaluate(el=>el.href)).searchParams.get('v')).toBe('1');
  },'shell',{},['--reload']);
});

test('page revisions follow transitive assets, skip unrelated edits and handle directory URLs',async({page})=>{
  await workspace(async(_,base,cwd)=>{
    const src=join(cwd,'src');
    writeFileSync(join(src,'part.js'),'export const project="initial";');
    writeFileSync(join(src,'main.js'),'import {project} from "./part.js"; document.querySelector("h1").textContent=project;');
    writeFileSync(join(src,'own.css'),'input{color:red}');
    writeFileSync(join(src,'pages/index.html'),'<link rel="stylesheet" href="../own.css"><h1></h1><input><script type="module" src="../main.js"></script>');
    writeFileSync(join(src,'other.css'),'p{color:red}');
    const other=join(src,'pages/other.html');
    writeFileSync(other,'<link rel="stylesheet" href="../other.css"><p>Other</p>');
    await expect.poll(()=>existsSync(join(cwd,'dist/other.html'))).toBe(true);
    let subscriptions=0, replies=0;
    const endpoint=base+'_netbaui/revision';
    page.on('request',r=>{if(r.url()===endpoint) subscriptions++;});
    page.on('response',r=>{if(r.url()===endpoint) replies++;});
    await page.goto(base);
    await expect(page.locator('h1')).toHaveText('initial');
    await page.locator('input').fill('draft');
    let loads=0, sheets=0;
    page.on('load',()=>loads++);
    page.on('request',r=>{if(r.url().includes('__nb_css')) sheets++;});
    await expect.poll(()=>subscriptions).toBe(1);
    // Older clients and stale subscriptions still get an immediate response.
    const headers={'X-NetbaUI-Page':new URL(base).pathname};
    const revision=await (await page.request.get(endpoint,{headers})).text();
    const stale=await page.request.get(endpoint,{headers:{...headers,'X-NetbaUI-Revision':'stale'},timeout:3000});
    expect(await stale.text()).toBe(revision);
    writeFileSync(join(src,'other.css'),'p{color:blue}');
    await expect.poll(()=>readFileSync(join(cwd,'dist/other.css'),'utf8')).toContain('blue');
    expect(replies).toBe(0);
    expect(sheets).toBe(0);
    writeFileSync(other,'<p>Other updated</p>');
    await expect.poll(()=>readFileSync(join(cwd,'dist/other.html'),'utf8')).toContain('Other updated');
    await page.waitForTimeout(1600);
    expect(subscriptions).toBe(1);
    expect(replies).toBe(0);
    expect(loads).toBe(0);
    await expect(page.locator('input')).toHaveValue('draft');
    // The module updates the heading before the document finishes loading.
    // Listen before the edit so a fast reload cannot be missed either.
    const reloaded=page.waitForEvent('load');
    writeFileSync(join(src,'part.js'),'export const project="updated";');
    await reloaded;
    await expect(page.locator('h1')).toHaveText('updated');
    expect(loads).toBe(1);
    expect(replies).toBe(1);
  },'shell',{},['--reload']);
});

test('a resumed page catches up after a missed publication and a disconnected request',async({page})=>{
  await workspace(async(_,base,cwd)=>{
    const source=join(cwd,'src/pages/resume.html');
    const target=join(cwd,'dist/resume.html');
    const endpoint=base+'_netbaui/revision';
    writeFileSync(source,'<h1>Initial</h1>');
    await expect.poll(()=>existsSync(target)).toBe(true);
    const subscribed=page.waitForRequest(endpoint);
    await page.goto(base+'resume.html');
    const headers=(await subscribed).headers();
    const version=headers['x-netbaui-revision'];
    expect(version).toMatch(/^[a-f0-9]{16}\.[a-f0-9]{16}$/);
    const head=await page.request.head(endpoint,{timeout:3000,headers:{
      'X-NetbaUI-Revision':version,'X-NetbaUI-Page':headers['x-netbaui-page']
    }});
    expect(head.status()).toBe(200);
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    writeFileSync(source,'<h1>Resumed</h1>');
    await expect.poll(()=>readFileSync(target,'utf8')).toContain('Resumed');
    await expect(page.locator('h1')).toHaveText('Initial');
    let disconnected=false;
    await page.route(endpoint,route=>{
      disconnected=true;
      return route.abort();
    },{times:1});
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    await expect(page.locator('h1')).toHaveText('Resumed');
    expect(disconnected).toBe(true);
  },'shell',{},['--reload']);
});
