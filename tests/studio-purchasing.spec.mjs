import {test,expect} from '@playwright/test';
import {spawn,execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {author} from './purchasing-workspace.mjs';
import {workspace} from './studio-workspace.mjs';
import {binary,root} from '../compiler/src/native.mjs';

test.use({javaScriptEnabled:true});
function server(cwd){
  return spawn('python3',['-B','-u','-c',`
from host import *
root = Path(sys.argv[1])
db = root / 'private.sqlite'
prepare(db)
password = secrets.token_urlsafe()
for name, role in (('Alice','clerk'), ('Bo','admin'), ('Chen','admin')):
    create_account(db, name, role, password)
print(password)
serve(db, root/'dist', 0, Purchasing)
`,cwd],{cwd:'examples/applications/purchasing',stdio:['ignore','pipe','inherit']});
}

test('visual purchasing workflow survives a restart, rejection and resubmission',async({page,browser})=>{
  test.setTimeout(90000);
  await workspace(async(studio,app,cwd)=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width:1480,height:990});
    await author(page,studio,cwd);
    execFileSync(binary,['--ui-root',root,'build','--base','/'],{cwd});
    const host=server(cwd);
    const reviewer=await browser.newPage();
    reviewer.on('pageerror',e=>errors.push(e.message));
    try{
      const lines=createInterface({input:host.stdout})[Symbol.asyncIterator]();
      const password=(await lines.next()).value;
      const url=(await lines.next()).value;
      async function login(tab,name){
        await tab.goto(url+'login.html');
        await tab.locator('[name=username]').fill(name);
        await tab.locator('[name=password]').fill(password);
        await tab.locator('button').click();
        await expect(tab.locator('#owner')).toHaveText(name);
      }
      const headers={Origin:new URL(url).origin};
      await login(reviewer,'Bo');
      for(const [path,data] of [['categories',{name:'Tea'}],['products',{name:'Green',price:'0.10',category:'Tea'}],['products',{name:'Black',price:'1.15',category:'Tea'}]]){
        expect((await reviewer.request.post(url+'api/'+path,{data,headers})).status()).toBe(201);
      }
      await login(page,'Alice');
      await page.locator('#person').selectOption('Bo');
      for(const [index,qty] of [[0,'2'],[1,'3']]){
        await page.locator('#lines tfoot button').click();
        const row=page.locator('#lines tbody tr').nth(index);
        await row.locator('select').selectOption(String(index+1));
        await row.locator('input').fill(qty);
      }
      await expect(page.locator('#lines tfoot')).toContainText('3.65');
      await page.locator('#draft').click();
      await expect(page.locator('#status')).toHaveText('草稿');
      async function reopen(tab,status){
        await tab.reload();
        await expect(tab.locator('#requests tbody')).toContainText(status);
        await tab.locator('#requests tbody input').first().check();
        await tab.locator('#open').click();
        await expect(tab.locator('#status')).toHaveText(status);
      }
      const price=async value=>expect((await reviewer.request.patch(url+'api/products/1',{headers,data:{price:value}})).status()).toBe(204);
      await price('0.20');
      await reopen(page,'草稿');
      await expect(page.locator('#lines tfoot')).toContainText('3.65');
      await expect(page.locator('#lines tbody')).toContainText('确认改为 0.20');
      const product=page.locator('#lines tbody select').first();
      await product.selectOption('2');
      await product.selectOption('1');
      await expect(page.locator('#lines tfoot')).toContainText('3.65');
      await expect(page.locator('#lines tbody')).toContainText('确认改为 0.20');
      await page.locator('#submit').click();
      await expect(page.locator('#update-error')).toBeVisible();
      await expect(page.locator('#status')).toHaveText('草稿');
      await page.locator('#lines tbody button[data-nb-action=accept]').click();
      await expect(page.locator('#lines tfoot')).toContainText('3.85');
      await page.locator('#submit').click();
      await expect(page.locator('#status')).toHaveText('待审批');
      await expect(page.locator('#edit')).toBeHidden();
      await price('0.30');
      await reopen(reviewer,'待审批');
      await expect(reviewer.locator('#amount')).toHaveText('3.85');
      await expect(reviewer.locator('#items thead')).toHaveText(/商品.*数量.*单价.*金额/);
      await expect(reviewer.locator('#requests thead')).toContainText('申请编号');
      await reviewer.locator('#note').fill('请补一件');
      await reviewer.locator('#reject').click();
      await expect(reviewer.locator('#status')).toHaveText('已驳回');
      await reopen(page,'已驳回');
      await expect(page.locator('#feedback')).toHaveText('请补一件');
      await expect(page.locator('#lines tfoot')).toContainText('3.85');
      await page.locator('#lines tbody button[data-nb-action=accept]').click();
      await page.locator('#lines tbody input').first().fill('3');
      await page.locator('#submit').click();
      await expect(page.locator('#status')).toHaveText('待审批');
      await reopen(reviewer,'待审批');
      const id=(await (await reviewer.request.get(url+'api/applications')).json()).items[0].id;
      const body={id,version:4,mode:'approve',note:''};
      const send=(tab,data)=>tab.request.post(url+'api/applications',{headers,data});
      expect((await send(page,body)).status()).toBe(403);
      await reviewer.locator('#approve').click();
      await expect(reviewer.locator('#status')).toHaveText('已通过');
      expect((await send(reviewer,body)).status()).toBe(200);
      expect((await send(reviewer,{...body,mode:'reject',note:'late'})).status()).toBe(409);
      await reopen(page,'已通过');
      await expect(page.locator('#amount')).toHaveText('4.35');
      await expect(page.locator('#sum')).toHaveText('4.35');
      await expect(page.locator('#history tbody tr')).toHaveCount(5);
      const offsets=[];
      page.on('request',req=>{
        const url=new URL(req.url());
        if(url.pathname==='/api/applications')offsets.push(url.searchParams.get('offset'));
      });
      await page.locator('#offset').fill('50');
      await expect(page.locator('#offset')).toHaveValue('0');
      await page.locator('#limit').selectOption('10');
      await expect.poll(()=>offsets).toEqual(['50','0']);
      await page.locator('#query').fill('已驳回');
      await expect(page.locator('#count')).toHaveText('0');
      expect(offsets).toEqual(['50','0','0']);
      expect(errors).toEqual([]);
    }finally{
      await reviewer.close();
      if(host.exitCode===null && !host.signalCode){host.kill();await once(host,'exit');}
    }
  },'minimal');
});

test('imported purchasing controls bind independently to a real account and catalog',async({page})=>{
  test.setTimeout(60000);
  await workspace(async(studio,app,cwd)=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width:1480,height:990});
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    const open=async()=>{
      await page.goto(studio+'workbench');
      await expect(page.locator('#data-center')).toBeEnabled();
    };
    const apply=async()=>{
      await page.locator('#actions .primary').click();
      await expect(page.locator('#modal')).not.toBeVisible();
    };
    writeFileSync(join(cwd,'src/pages/index.html'),
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>申请管理</title></head><body><main id="place">申请管理</main></body></html>');
    const components=['person-picker','product-picker','order-lines','request-table'];
    for(const name of components){
      await open();
      await page.locator('#application').click();
      await click('组件版本');
      await page.getByLabel('导入版本').setInputFiles('examples/applications/purchasing/controls/'+name+'.html.json');
      await click('检查兼容性并审阅');
      await click('确认写入并构建');
      await expect(page.locator('#log')).toContainText('构建完成');
    }
    await open();
    const frame=page.frameLocator('#canvas');
    for(const name of [...components,'person-picker']){
      await frame.locator('#place').click({position:{x:3,y:3}});
      if(!await page.locator('#items .palette-entry').first().isVisible())await page.locator('[data-pane=library]').click();
      await page.locator('#items').getByText(name+'.html',{exact:true}).first().click();
      await page.locator('#actions .primary').click();
      await expect(page.locator('#content')).toContainText('个绑定');
      await apply();
      await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
    }
    await page.locator('#save').click();
    await apply();
    await expect(page.locator('#dirty')).toHaveText('已保存');
    execFileSync(binary,['--ui-root',root,'build','--base','/'],{cwd});
    const host=server(cwd);
    try{
      const lines=createInterface({input:host.stdout})[Symbol.asyncIterator]();
      const password=(await lines.next()).value;
      const url=(await lines.next()).value;
      const headers={Origin:new URL(url).origin};
      const login=async username=>{
        const res=await page.request.post(url+'api/login',{form:{username,password},headers,maxRedirects:0});
        expect(res.status()).toBe(303);
      };
      await login('Bo');
      for(const [path,data] of [['categories',{name:'Tea'}],['products',{name:'Green',price:'0.19',category:'Tea'}]]){
        expect((await page.request.post(url+'api/'+path,{data,headers})).status()).toBe(201);
      }
      await login('Alice');
      const {id}=await (await page.request.get(url+'api/start')).json();
      const data={id,version:0,approver:'Bo',mode:'submit',lines:[{product:'1',qty:3,price:'0.19'}]};
      expect((await page.request.post(url+'api/applications',{data,headers})).status()).toBe(200);
      await page.goto(url);
      await page.locator('#person').selectOption('Bo');
      await page.locator('#person-2').selectOption('Chen');
      await expect(page.locator('#person-result')).toHaveText('Bo');
      await expect(page.locator('#person-result-2')).toHaveText('Chen');
      await page.locator('#sku').selectOption('1');
      await expect(page.locator('#sku-result')).toHaveText('1');
      await page.locator('#lines tfoot button').click();
      await page.locator('#lines tbody select').selectOption('1');
      await page.locator('#lines tbody input').fill('3');
      await expect(page.locator('#lines tfoot')).toContainText('0.57');
      await expect(page.locator('#requests')).toContainText('0.57');
      await page.locator('#state').selectOption('已驳回');
      await expect(page.locator('#count')).toHaveText('0');
      await page.locator('#state').selectOption('待审批');
      await expect(page.locator('#count')).toHaveText('1');
      await expect(page.locator('#sum')).toHaveText('0.57');
      expect(errors).toEqual([]);
    }finally{
      if(host.exitCode===null && !host.signalCode){host.kill();await once(host,'exit');}
    }
  },'minimal');
});
