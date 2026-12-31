import {test,expect} from '@playwright/test';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {author} from './purchasing-workspace.mjs';
import {workspace} from './studio-workspace.mjs';
import {binary,root} from '../compiler/src/native.mjs';

test.use({javaScriptEnabled:true});
test('visual purchasing workflow survives a restart, rejection and resubmission',async({page,browser})=>{
  test.setTimeout(90000);
  await workspace(async(studio,app,cwd)=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width:1480,height:990});
    await author(page,studio,cwd);
    execFileSync(binary,['--ui-root',root,'build','--base','/'],{cwd});
    const host=spawn('python3',['-B','-u','-c',`
from host import *
root = Path(sys.argv[1])
db = root / 'private.sqlite'
prepare(db)
password = secrets.token_urlsafe()
for name, role in (('Alice','clerk'), ('Bo','admin')):
    create_account(db, name, role, password)
print(password)
serve(db, root/'dist', 0, Purchasing)
`,cwd],{cwd:'examples/applications/purchasing',stdio:['ignore','pipe','inherit']});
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
      await reopen(page,'草稿');
      await page.locator('#submit').click();
      await expect(page.locator('#status')).toHaveText('待审批');
      await expect(page.locator('#edit')).toBeHidden();
      await reopen(reviewer,'待审批');
      await expect(reviewer.locator('#amount')).toHaveText('3.65');
      await expect(reviewer.locator('#items thead')).toHaveText(/商品.*数量.*单价.*金额/);
      await expect(reviewer.locator('#requests thead')).toContainText('申请编号');
      await reviewer.locator('#note').fill('请补一件');
      await reviewer.locator('#reject').click();
      await expect(reviewer.locator('#status')).toHaveText('已驳回');
      await reopen(page,'已驳回');
      await expect(page.locator('#feedback')).toHaveText('请补一件');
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
      await expect(page.locator('#amount')).toHaveText('3.75');
      await expect(page.locator('#sum')).toHaveText('3.75');
      await page.locator('#query').fill('已驳回');
      await expect(page.locator('#count')).toHaveText('0');
      expect(errors).toEqual([]);
    }finally{
      await reviewer.close();
      if(host.exitCode===null && !host.signalCode){host.kill();await once(host,'exit');}
    }
  },'minimal');
});
