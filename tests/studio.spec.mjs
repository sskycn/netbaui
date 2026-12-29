import { test, expect } from '@playwright/test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';

test.use({ javaScriptEnabled:true });

async function workspace(run,template = 'shell') {
  const dir = mkdtempSync(join(tmpdir(),'netbaui-studio-'));
  const cwd = join(dir,'workspace');
  const available = createServer();
  available.listen(0,'127.0.0.1');
  await once(available,'listening');
  const port = available.address().port;
  await new Promise(resolve => available.close(resolve));
  const args = ['--ui-root',root];
  let dev;
  try {
    execFileSync(binary,[...args,'init','workspace','--template',template],{ cwd:dir });
    dev = spawn(binary,[...args,'dev','--port',String(port),'--base','/console/'],{ cwd });
    let log = '';
    dev.stdout.on('data',chunk => { log += chunk; });
    dev.stderr.on('data',chunk => { log += chunk; });
    const address = () => log.match(/NetbaUI Studio: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
    await expect.poll(() => address() || log).toMatch(/^http:\/\//);
    await run(address(),'http://127.0.0.1:' + port + '/console/',cwd);
  } finally {
    if (dev && dev.exitCode == null && dev.signalCode == null) {
      dev.kill('SIGTERM');
      await once(dev,'exit');
    }
    rmSync(dir,{recursive:true,force:true});
  }
}

test('Studio previews locally, reviews changes and publishes an independent shell page', async ({ page }, info) => {
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  await workspace(async (studio,app,cwd) => {
    const settings = join(cwd,'.netbaui/studio.json');
    await page.goto(studio);
    const preview = page.locator('#preview');
    await expect(preview).toContainText('林沐');
    await page.screenshot({path:info.outputPath('desktop.png')});
    await expect(page.locator('#app')).toHaveAttribute('href',app);
    expect(existsSync(settings)).toBe(false);
    await page.locator('#fail').check();
    await preview.getByRole('button',{name:'新增成员'}).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('姓名').fill('示例');
    await modal.getByLabel('邮箱').fill('test@example.test');
    await modal.getByLabel('角色').selectOption({label:'成员'});
    await modal.getByRole('button',{name:'确认'}).click();
    await expect(modal).toContainText('模拟请求失败');
    await expect(modal.getByLabel('姓名')).toHaveValue('示例');
    await page.keyboard.press('Escape');
    await page.locator('#fail').uncheck();
    await page.locator('#empty').check();
    await expect(preview).toContainText('暂无数据');
    await page.locator('#restart').click();
    await page.locator('#theme-tab').click();
    await page.getByLabel('紫色预设').click();
    await page.getByLabel('默认外观').selectOption('dark');
    await page.getByLabel('界面密度').selectOption('compact');
    await expect(page.locator('#screen .nb-pagination')).not.toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(page.locator('#screen')).toHaveAttribute('data-nb-theme','dark');
    await page.screenshot({path:info.outputPath('theme.png')});
    await page.locator('#review').click();
    await expect(page.locator('#summary')).not.toContainText('正在检查');
    await expect(page.locator('#changes')).toContainText('theme.css');
    await expect(page.locator('#changes')).not.toContainText('members');
    await page.keyboard.press('Escape');
    expect(existsSync(settings)).toBe(false);
    await page.locator('#api-tab').click();
    const doc = JSON.parse(readFileSync(join(root,'compiler/rust/src/dev/studio/example.json'),'utf8'));
    doc.paths['/members/{id}'].patch.requestBody.content['application/json'].schema.required = ['email'];
    await page.locator('#file').setInputFiles({name:'example.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
    await expect(page.locator('#source')).toHaveText('example.json');
    await expect(page.getByLabel('启用 deleteMember')).not.toBeChecked();
    await page.locator('#mapping summary').click();
    await page.getByLabel('API 基址').fill('/api');
    await page.getByLabel('页面标题').fill('成员管理');
    await page.setViewportSize({width:375,height:800});
    await page.screenshot({path:info.outputPath('mobile.png'),fullPage:true});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.setViewportSize({width:1280,height:900});
    await page.locator('#review').click();
    await expect(page.locator('#summary')).not.toContainText('正在检查');
    await expect(page.locator('#changes')).toContainText('members/index.html');
    expect(existsSync(settings)).toBe(false);
    await page.locator('#apply').click();
    await expect(page.locator('#status')).toContainText('构建成功');
    expect(requests.every(url => url.startsWith(studio))).toBe(true);
    const config = readFileSync(settings,'utf8');
    expect(config).not.toContain('deleteMember');
    expect(config).not.toContain('example.test');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('没有文件变更');
    await page.keyboard.press('Escape');
    const output = join(cwd,'src/scripts/generated/members.js');
    appendFileSync(output,'\n// Custom\n');
    await page.getByLabel('API 基址').fill('/backend');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('手工修改');
    await expect(page.locator('#apply')).toBeDisabled();
    await page.keyboard.press('Escape');
    const calls = [];
    await page.route('**/api/members**', async route => {
      const req = route.request();
      calls.push([req.method(),req.url(),req.postDataJSON()]);
      if (req.method() === 'GET') await route.fulfill({json:{data:{total:1,items:[
        {id:'a/b',name:'林沐',email:'test@example.test',role:'成员',status:'启用'}
      ]}}});
      else await route.fulfill({status:204});
    });
    await page.goto(app + 'members/index.html');
    await expect(page.locator('html')).toHaveAttribute('data-nb-theme','dark');
    await expect(page.locator('h1')).toHaveText('成员管理');
    await expect(page.locator('table')).toContainText('林沐');
    await page.screenshot({path:info.outputPath('output.png')});
    await page.locator('tbody button').first().click();
    await page.getByText('停用',{exact:true}).click();
    await modal.getByLabel('停用原因').fill('测试');
    await modal.getByRole('button',{name:'确认'}).click();
    await expect.poll(() => calls.length).toBe(3);
    expect(calls[1]).toEqual(['POST',new URL('/api/members/a%2Fb/disable',app).href,{reason:'测试'}]);
    await page.locator('tbody button').first().click();
    await page.getByText('编辑',{exact:true}).click();
    await modal.getByLabel('姓名').fill('新名字');
    await modal.getByRole('button',{name:'确认'}).click();
    await expect.poll(() => calls.length).toBe(5);
    expect(calls[3][2]).toEqual({name:'新名字',email:'test@example.test'});
    expect(errors).toEqual([]);
  });
});

test('A Swagger operation can use a local theme without changing the admin template',async ({page})=>{
  await workspace(async (studio,app,cwd)=>{
    const doc = {swagger:'2.0',paths:{'/invite':{ post:{
      summary:'邀请',parameters:[{in:'body',name:'request',schema:{type:'object',required:['email'],
        properties:{email:{type:'string',format:'email'},details:{type:'string','x-nullable':true}}}}],
      responses:{204:{description:'Done'}}
    }}}};
    await page.goto(studio);
    await expect(page.locator('#source')).toHaveText('team.json');
    await page.locator('#file').setInputFiles({name:'swagger.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
    await expect(page.locator('#preview')).toContainText('邀请');
    await page.locator('#theme-tab').click();
    await page.getByLabel('作用范围').selectOption('page');
    await page.getByLabel('青色预设').click();
    await page.getByLabel('默认外观').selectOption('dark');
    await page.locator('#review').click();
    await expect(page.locator('#changes')).toContainText('invite.theme.css');
    await expect(page.locator('#changes')).not.toContainText('layouts/admin.html');
    await page.locator('#apply').click();
    await expect(page.locator('#status')).toContainText('构建成功');
    expect(existsSync(join(cwd,'src/assets/generated/theme.css'))).toBe(false);
    await page.reload();
    await expect(page.locator('#scope')).toHaveValue('page');
    await page.goto(app+'invite/');
    const section = page.locator('#nb-invite-resource');
    await expect(section).toHaveAttribute('data-nb-theme','dark');
    await expect(section.getByRole('button',{name:'邀请'})).toHaveCSS('background-color','rgb(100, 224, 216)');
    const jobs=[];
    await page.route('**/invite',async route=>{
      jobs.push(route.request().postDataJSON());
      await route.fulfill({status:204});
    });
    await section.getByRole('button',{name:'邀请'}).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('email').fill('admin@example.test');
    await modal.getByLabel('设为空值').check();
    await modal.getByRole('button',{name:'确认',exact:true}).click();
    await expect(section).toContainText('邀请成功');
    expect(jobs).toEqual([{email:'admin@example.test',details:null}]);
  },'admin');
});
