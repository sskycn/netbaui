import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace } from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});

test('dev --reload keeps inputs across CSS edits and reloads changed markup',async ({page})=>{
  await workspace(async (_,preview,cwd)=>{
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
    writeFileSync(css,'h1 { color: blue }');
    await expect.poll(async()=> (await page.request.get(url)).text()).not.toBe(initial);
    await expect(heading).toHaveCSS('color','rgb(0, 0, 255)');
    await expect(page.getByLabel('Name')).toHaveValue('keep');
    const revision=await (await page.request.get(url)).text();
    expect(revision).not.toBe(initial);
    writeFileSync(html,'<nb-include src="../missing.html"></nb-include>');
    await page.waitForResponse(url);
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
