import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { createSample } from '../examples/applications/fleetdesk/src/scripts/sample.js';
import { development } from './studio-workspace.mjs';
import { listen, startSite } from './serve-site.mjs';

test.use({ javaScriptEnabled:true });
const kit = process.env.FLEETDESK_KIT;
const ui = kit ? [] : ['--ui-root',root];
const source = join(root,'examples/applications/fleetdesk');
const adapter = 'src/scripts/api.js';
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const row = (page,text) => page.locator('tbody tr').filter({hasText:text});

async function action(row,name) {
  await row.getByRole('button',{name:/^操作 /}).click();
  await row.getByRole('menuitem',{name,exact:true}).click();
}

async function application(page,http,run) {
  const cwd = mkdtempSync(join(tmpdir(),'fleetdesk-'));
  const env = {...process.env,PATH:''};
  const cli = (...args)=>execFileSync(kit || binary,[...ui,...args],{cwd,env,encoding:'utf8'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  const dispatch = createSample();
  const requests = [];
  let fail = http;
  const backend = createServer(async (req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','content-type');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,DELETE');
    if (req.method==='OPTIONS') return res.writeHead(204).end();
    const url = new URL(req.url,'http://localhost');
    requests.push(req.method+' '+req.url);
    res.setHeader('content-type','application/json');
    if (url.pathname==='/api/shifts/current') {
      return res.end(JSON.stringify({title:'当前班次',note:'交接中',items:[]}));
    }
    if (url.pathname==='/api/shifts/8') {
      return res.end(JSON.stringify({ title:'晚班交接',note:'巡检完成',items:[{text:'复核 <泵站>'}] }));
    }
    if (fail) {
      fail=false;
      return res.writeHead(503).end();
    }
    let body='';
    for await (const chunk of req) body+=chunk;
    try {
      const result=dispatch({method:req.method,path:url.pathname,
        query:Object.fromEntries(url.searchParams),body:body ? JSON.parse(body) : undefined});
      if (result==null) return res.writeHead(204).end();
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(422).end(JSON.stringify({errors:e.fields,message:e.message}));
    }
  });
  let site;
  try {
    const origin=await listen(backend);
    cpSync(source,cwd,{recursive:true});
    if (http) {
      writeFileSync(join(cwd,adapter),"export { request } from './http.js';\n");
      const path=join(cwd,'src/scripts/http.js');
      writeFileSync(path,readFileSync(path,'utf8').replace('location.origin',JSON.stringify(origin)));
    }
    const before=readFileSync(join(cwd,adapter),'utf8');
    cli('openapi','--write');
    cli('openapi','--check');
    expect(readFileSync(join(cwd,adapter),'utf8')).toBe(before);
    cli('test');
    const report=JSON.parse(cli('analyze','--json'));
    expect(report.transfer).toHaveLength(6);
    expect(report.manifest.pages.filter(p=>p.scriptFree).map(p=>p.html)).toEqual(['brief.html','errors/404.html','guide.html']);
    expect(report.manifest.files.some(file=>file.path.endsWith('.d.ts'))).toBe(false);
    expect(report.manifest.pages.some(p=>p.dependencies.includes('scripts/sample.js'))).toBe(!http);
    cli('release','site');
    cli('preview','--out-dir','site','--check');
    site=await startSite(kit || binary,cwd,{FLEETDESK_ORIGIN:origin},['--out-dir','site','--ssr','netbaui.ssr.json']);
    await page.goto(site.url);
    await run(site.url,requests);
    expect(errors).toEqual([]);
  } finally {
    await site?.stop();
    backend.closeAllConnections();
    backend.close();
    rmSync(cwd,{recursive:true,force:true});
  }
}

test('Fleetdesk runs the equipment and maintenance workflow in a native release',async ({page},info)=>{
  await application(page,false,async url=>{
    const dialog=page.getByRole('dialog');
    const confirm=()=>button(dialog,'确认').click();
    const menu=name=>page.locator('.nb-menu').getByRole('link',{name}).click();
    await expect(page.locator('#count')).toHaveText('18');
    await expect(page.locator('#pending')).toHaveText('4');
    await expect(page.getByRole('progressbar')).toHaveCount(3);
    await page.screenshot({path:info.outputPath('overview.png'),fullPage:true});
    await page.locator('#theme').selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-nb-theme','dark');
    await page.locator('#theme').selectOption('light');
    await menu('设备台账');
    await expect(row(page,'一号循环泵')).toBeVisible();
    const imports = await page.evaluate(()=>{
      const fetched=performance.getEntriesByType('resource');
      return Array.from(document.querySelectorAll('link[rel=modulepreload]'),link=>({
        path:new URL(link.href).pathname,
        requests:fetched.filter(entry=>entry.name===link.href).length
      }));
    });
    expect(imports.length).toBeGreaterThan(0);
    for (const chunk of imports) {
      expect(chunk.path).toMatch(/^\/ops\/_netba\/c\/[a-f0-9]+\.js$/);
      expect(chunk.requests).toBe(1);
    }
    await page.screenshot({path:info.outputPath('devices.png'),fullPage:true});
    await button(page,'下一页').click();
    await expect(row(page,'北线调压阀')).toBeVisible();
    await page.getByLabel('关键词').fill('循环');
    await button(page,'查询').click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await page.getByLabel('关键词').fill('');
    await button(page,'查询').click();
    await button(page,'新增设备').click();
    const name=dialog.getByLabel('设备名称');
    await name.fill('一号循环泵');
    await dialog.getByLabel('所在区域').selectOption({label:'动力站'});
    await dialog.getByLabel('设备状态').selectOption({label:'运行中'});
    await confirm();
    await expect(dialog.getByRole('alert')).toContainText('已存在');
    await name.fill('新备用泵');
    await confirm();
    const pump=row(page,'D-306');
    await expect(pump).toContainText('新备用泵');
    await action(pump,'编辑');
    await name.fill('三号备用泵');
    await confirm();
    await expect(pump).toContainText('三号备用泵');
    await action(pump,'详情');
    await expect(dialog.locator('dd')).toContainText(['三号备用泵']);
    await page.keyboard.press('Escape');
    await menu('维护工单');
    await button(page,'新建工单').click();
    await dialog.getByLabel('维护事项').fill('试机检查');
    await dialog.getByLabel('设备编号').fill('D-306');
    await dialog.getByLabel('负责人').fill('周行');
    await dialog.getByLabel('优先级').selectOption({label:'紧急'});
    await confirm();
    const order=row(page,'试机检查');
    await expect(order).toContainText('待处理');
    await page.reload();
    await page.screenshot({path:info.outputPath('orders.png'),fullPage:true});
    await action(order,'完工');
    await dialog.getByLabel('处理记录').fill('试机正常');
    await confirm();
    await expect(order).toContainText('已完成');
    await menu('运行总览');
    await expect(page.locator('#count')).toHaveText('19');
    await expect(page.locator('#pending')).toHaveText('4');
    await menu('设备台账');
    await action(pump,'删除');
    await button(dialog,'确认删除').click();
    await expect(dialog.getByRole('alert')).toContainText('关联工单');
    await page.keyboard.press('Escape');
    await menu('维护工单');
    await action(order,'删除');
    await button(dialog,'确认删除').click();
    await expect(order).toHaveCount(0);
    await menu('设备台账');
    await action(pump,'删除');
    await button(dialog,'确认删除').click();
    await expect(pump).toHaveCount(0);
    await menu('值班手册');
    await expect(page.locator('script')).toHaveCount(0);
    await page.getByRole('link',{name:'查看交班简报'}).click();
    await expect(page.getByText('当前班次')).toBeVisible();
    await page.goto(url+'shifts/8');
    await expect(page.getByText('复核 <泵站>')).toBeVisible();
    await expect(page.locator('script')).toHaveCount(0);
    expect((await page.goto(url+'missing/page')).status()).toBe(404);
    await page.getByRole('link',{name:'返回运行总览'}).click();
    await expect(page.locator('#count')).toHaveText('18');
    await page.setViewportSize({width:375,height:810});
    await page.screenshot({path:info.outputPath('mobile.png'),fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

test('Fleetdesk uses the HTTP adapter with retries, field errors and empty responses',async ({page})=>{
  await application(page,true,async (_,requests)=>{
    await expect(page.locator('#status')).toContainText('加载失败');
    await button(page,'刷新数据').click();
    await expect(page.locator('#count')).toHaveText('18');
    await page.locator('.nb-menu').getByRole('link',{name:'设备台账'}).click();
    const dialog=page.getByRole('dialog');
    await action(row(page,'一号循环泵'),'编辑');
    const field=dialog.getByLabel('设备名称');
    await field.fill('二号循环泵');
    await button(dialog,'确认').click();
    await expect.poll(()=>field.evaluate(input=>input.validationMessage)).toContain('已存在');
    await field.fill('备用水泵');
    await button(dialog,'确认').click();
    await expect(row(page,'备用水泵')).toBeVisible();
    await page.getByLabel('关键词').fill('备用水泵');
    await button(page,'查询').click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await action(row(page,'备用水泵'),'删除');
    await button(dialog,'确认删除').click();
    await expect(page.locator('td').getByText('暂无数据')).toBeVisible();
    await button(page,'新增设备').click();
    await field.fill('备用水泵');
    await dialog.getByLabel('所在区域').selectOption({label:'净化区'});
    await dialog.getByLabel('设备状态').selectOption({label:'待检修'});
    await button(dialog,'确认').click();
    await expect(row(page,'备用水泵')).toContainText('净化区');
    expect(requests).toContain('POST /api/devices');
    expect(requests).toContain('PATCH /api/devices/D-101');
    expect(requests).toContain('DELETE /api/devices/D-101');
  });
});

test('Fleetdesk development shares saved OpenAPI pages with Studio and reloads source edits',async ({page},info)=>{
  const cwd=mkdtempSync(join(tmpdir(),'fleetdesk-dev-'));
  const env={...process.env,PATH:''};
  try {
    cpSync(source,cwd,{recursive:true});
    const cli=(...argv)=>execFileSync(kit || binary,[...ui,...argv],{cwd,env,encoding:'utf8'});
    const plan=JSON.parse(cli('openapi','--json'));
    cli('openapi','--write','--expect',plan.planHash);
    const file=join(cwd,'src/pages/index.html');
    const html=readFileSync(file,'utf8');
    await development(cwd,async (studio,app)=>{
      await page.goto(studio);
      const saved=page.locator('#saved');
      await expect(saved.locator('option')).toHaveCount(3);
      await saved.selectOption('orders');
      await expect(page.locator('#preview')).toContainText('新建工单');
      await page.screenshot({path:info.outputPath('studio.png')});
      await page.locator('#review').click();
      await expect(page.locator('#summary')).toContainText('没有文件变更');
      await page.keyboard.press('Escape');
      // Change a component parameter and a heading through Studio. Compare
      // every other byte, including the layout, slots and application script.
      await page.locator('#browse-pages').click();
      await page.locator('#catalog-results li').filter({hasText:'src/pages/index.html'}).getByText('编辑源码').click();
      const items=page.locator('#source-blocks button');
      const editor=page.locator('#source-editor');
      await items.filter({hasText:'设备总数'}).click();
      await expect(editor.getByLabel('参数 unit')).toHaveValue('台');
      await expect(editor.getByLabel('参数 id')).toHaveCount(0);
      await expect(editor.getByLabel('参数 src')).toHaveCount(0);
      await editor.getByLabel('参数 label').fill('设备合计');
      await expect(items.filter({hasText:'设备合计'})).toHaveCount(1);
      await items.filter({hasText:'分区运行率'}).click();
      await page.locator('#source-editor').getByLabel('元素文本').fill('分区运行概览');
      await page.locator('#source-review').click();
      await page.locator('#apply').click();
      await expect(page.locator('#source-editor')).not.toBeVisible();
      const changed=html.replace('分区运行率','分区运行概览').replace('label="设备总数"','label="设备合计"');
      expect(readFileSync(file,'utf8')).toBe(changed);
      const subscribed=page.waitForRequest(app+'_netbaui/revision');
      await page.goto(app);
      await expect(page.locator('#count')).toHaveText('18');
      expect((await subscribed).headers()['x-netbaui-revision']).toBeTruthy();
      await expect(page.getByRole('heading',{name:'设备合计'})).toBeVisible();
      await expect(page.getByRole('heading',{name:'分区运行概览'})).toBeVisible();
      writeFileSync(file,changed.replace('分区运行概览','分区运行情况'));
      await expect(page.getByRole('heading',{name:'分区运行情况'})).toBeVisible();
    },{base:'/ops/',kit,env,flags:['--reload']});
    cli('openapi','--check');
    expect(readFileSync(file,'utf8')).toContain('分区运行情况');
  } finally {
    rmSync(cwd,{recursive:true,force:true});
  }
});
