// Browser acceptance for an assembled deployment. No test API or seeded database.
import {chromium,webkit,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';

const cwd=resolve(process.argv[2]);
for(const browserType of [chromium,webkit]){
  const server=spawn('python3',['-B','-u','-c',`
from erp import *
from tempfile import TemporaryDirectory
import secrets
with TemporaryDirectory() as tmp:
    path=Path(tmp)/'private.sqlite'
    prepare(path)
    password=secrets.token_urlsafe()
    for name,role in (('root','admin'),('buyer','clerk'),('guest','viewer')):
        create_account(path,name,role,password)
    print(password)
    serve(path,Path(sys.argv[1]),0,ERP)
`,process.argv[3] || 'dist'],{cwd,stdio:['ignore','pipe','inherit']});
  const browser=await browserType.launch();
  try{
    const output=createInterface({input:server.stdout})[Symbol.asyncIterator]();
    const password=(await output.next()).value,url=(await output.next()).value;
    const headers={Origin:new URL(url).origin};
    const errors=[];
    const login=async name=>{
      const tab=await (await browser.newContext()).newPage();
      tab.setDefaultTimeout(6000);
      tab.on('pageerror',e=>errors.push(e.message));
      await tab.goto(url+'login.html');
      await tab.locator('[name=username]').fill(name);
      await tab.locator('[name=password]').fill(password);
      await tab.locator('button').click();
      await expect(tab.locator('[data-user]')).toHaveText(name);
      return tab;
    };
    const admin=await login('root'),owner=await login('buyer');
    const post=async(path,data,status=201)=>{
      expect((await admin.request.post(url+'api/'+path,{data,headers})).status()).toBe(status);
    };
    await expect(admin.locator('#stock-value')).toHaveText('0.00');
    await expect(owner.getByText('系统管理')).toBeHidden();
    expect((await owner.request.get(url+'api/members')).status()).toBe(403);
    await post('categories',{name:'茶'});
    await post('products',{name:'白茶',category:'茶',price:'0.19'});
    await post('suppliers',{name:'茶园'});
    await owner.getByText('申请审批').click();
    await owner.locator('#person').selectOption('root');
    await owner.getByText('新增行').click();
    await owner.locator('#lines tbody select').selectOption('1');
    await owner.locator('#lines tbody input').fill('3');
    await owner.locator('#submit').click();
    await expect(owner.locator('#status')).toHaveText('待审批');
    const desk=await admin.context().newPage();
    desk.setDefaultTimeout(6000);
    await desk.goto(url+'approval/');
    await desk.locator('#requests tbody input').first().check();
    await desk.locator('#open').click();
    await expect(desk.locator('#amount')).toHaveText('0.57');
    await desk.locator('#approve').click();
    await expect(desk.locator('#status')).toHaveText('已通过');
    const lines=[{id:1,qty:3,price:'0.19'}];
    await post('orders',{requestId:'entry',kind:'purchase',supplier:'1',lines});
    await post('orders',{requestId:'sale',kind:'sale',lines:[{...lines[0],qty:2}]});
    await desk.goto(url+'stock.html');
    await expect(desk.locator('main')).toContainText('白茶');
    await desk.getByText('统计报表',{exact:true}).first().click();
    await expect(desk.locator('#sales')).toHaveText('0.38');
    await admin.reload();
    await expect(admin.locator('#stock-value')).toHaveText('0.19');
    await admin.getByText('系统管理',{exact:true}).click();
    await admin.locator('#grid tbody tr').filter({hasText:'guest'}).locator('input').check();
    await admin.locator('#value').fill('clerk');
    await admin.locator('#assign').click();
    await expect(admin.locator('#grid tbody tr').filter({hasText:'guest'})).toContainText('clerk');
    expect((await admin.request.patch(url+'api/members/guest',{headers,data:{name:'guest',role:'admin',previous:'viewer'}})).status()).toBe(409);
    expect(errors).toEqual([]);
    console.log(browserType.name(),'approval 0.57, sales 0.38, stock 0.19, stale role refused');
  }finally{
    await browser.close();
    if(server.exitCode===null && !server.signalCode){server.kill();await once(server,'exit');}
  }
}
