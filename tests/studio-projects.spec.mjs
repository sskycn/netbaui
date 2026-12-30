import { test, expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { studioHeaders } from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
test('the local project manager isolates projects, live previews and unsaved drafts',async ({page,request,context})=>{
  const cwd=mkdtempSync(join(tmpdir(),'netbaui-projects-'));
  let child;
  try {
    execFileSync(binary,['--ui-root',root,'init','existing','--template','shell'],{cwd});
    const config=join(cwd,'existing/netbaui.config.json');
    const original=readFileSync(config,'utf8');
    mkdirSync(join(cwd,'occupied'));
    if (process.platform!=='win32') symlinkSync('existing',join(cwd,'link'));
    child=spawn(binary,['--ui-root',root,'studio','.'],{cwd});
    let log='';
    child.stdout.on('data',chunk=>{log+=chunk;});
    child.stderr.on('data',chunk=>{log+=chunk;});
    const address=()=>log.match(/NetbaUI Projects: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
    await expect.poll(()=>address() || log).toMatch(/^http:\/\//);
    const home=address();
    const headers=await studioHeaders(home);
    const post=data=>request.post(home+'projects',{headers,data});
    expect((await request.post(home+'projects',{data:{action:'list'}})).status()).toBe(403);
    for(const name of ['../existing','link','occupied','existing','a/b','.','bad\\name']){
      if(name==='link' && process.platform==='win32') continue;
      expect((await post({name,action:'create',template:'shell'})).status()).toBe(409);
    }
    expect((await post({name:'link',action:'open'})).status()).toBe(409);
    writeFileSync(config,JSON.stringify({outDir:'../occupied'}));
    expect((await post({name:'existing',action:'open'})).status()).toBe(409);
    writeFileSync(config,original);
    await page.goto(home);
    const row=name=>page.getByRole('listitem').filter({hasText:name});
    await expect(row('existing')).toHaveCount(1);
    await expect(row('occupied')).toHaveCount(0);
    await row('existing').getByRole('button',{name:'启动'}).click();
    const edit=async name=>{
      const link=row(name).getByRole('link',{name:'进入编辑器'});
      const tab=context.waitForEvent('page');
      await link.click();
      const editor=await tab;
      await expect(editor.locator('#preview')).toContainText('林沐');
      return editor;
    };
    const first=await edit('existing');
    const bench=row('existing').getByRole('link',{name:'可视化工作台'});
    await expect(bench).toHaveAttribute('href',first.url()+'workbench');
    const work=context.waitForEvent('page');
    await bench.click();
    const panel=await work;
    await expect(panel.locator('#tabs')).toContainText('index.html');
    await panel.locator('#project').click();
    await expect(panel.getByRole('link',{name:'新建、打开或停止项目 ↗'})).toHaveAttribute('href',home);
    await panel.close();
    const field=first.locator('#columns').getByLabel('name 显示名称');
    await field.fill('Pending draft');
    await page.getByLabel('项目名称').fill('second');
    await page.getByLabel('项目模板').selectOption('workshop');
    await page.getByRole('button',{name:'创建项目'}).click();
    await row('second').getByRole('button',{name:'启动'}).click();
    const second=await edit('second');
    expect(new URL(first.url()).origin).not.toBe(new URL(second.url()).origin);
    const preview=editor=>editor.locator('#app').getAttribute('href');
    const url=await preview(second);
    expect(new URL(url).origin).not.toBe(new URL(await preview(first)).origin);
    expect((await request.get(url)).ok()).toBe(true);
    expect(readFileSync(join(cwd,'second/src/pages/index.nbhtml'),'utf8')).toContain('render: ssg');
    expect((await request.post(second.url()+'state',{headers:await studioHeaders(first.url()),data:{}})).status()).toBe(403);
    await page.reload();
    await expect(row('existing').getByRole('link',{name:'进入编辑器'})).toHaveAttribute('href',first.url());
    await second.close();
    page.once('dialog',prompt=>prompt.accept());
    await row('second').getByRole('button',{name:'停止'}).click();
    await expect(row('second').getByRole('button',{name:'启动'})).toBeVisible();
    await expect(field).toHaveValue('Pending draft');
    expect(readFileSync(config,'utf8')).toBe(original);
    await first.close();
  } finally {
    if(child && child.exitCode===null && child.signalCode===null){
      child.kill('SIGTERM');
      await once(child,'exit');
    }
    rmSync(cwd,{recursive:true,force:true});
  }
});
