import { test, expect } from '@playwright/test';
import { createServer as http } from 'node:http';
import { once } from 'node:events';
import { readFileSync, existsSync, appendFileSync, writeFileSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { workspace } from './studio-workspace.mjs';
import { binary, root } from '../compiler/src/native.mjs';

test.use({ javaScriptEnabled:true });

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

test('theme history groups drags, invalidates redo and isolates page and project scope',async({page})=>{
  await workspace(async(studio,_,cwd)=>{
    await page.goto(studio);
    await page.locator('#theme-tab').click();
    const undo=page.getByRole('button',{name:'撤销主题修改'});
    const redo=page.getByRole('button',{name:'重做主题修改'});
    const mode=page.getByLabel('默认外观');
    await expect(undo).toBeDisabled();
    await mode.selectOption('dark');
    const range=page.locator('#metrics input[type=range]').first();
    const initial=await range.inputValue();
    await range.evaluate(input=>{
      for(const value of [input.min,input.max]){
        input.value=value;
        input.dispatchEvent(new Event('input'));
      }
      input.dispatchEvent(new Event('change'));
    });
    await undo.focus();
    await page.keyboard.press('Enter');
    await expect(range).toHaveValue(initial);
    await expect(mode).toHaveValue('dark');
    await undo.click();
    await expect(mode).toHaveValue('system');
    await redo.click();
    await expect(page.locator('#screen')).toHaveAttribute('data-nb-theme','dark');
    await page.getByLabel('紫色预设').click();
    await expect(redo).toBeDisabled();
    const primary=page.getByLabel('浅色主色',{exact:true});
    const color=await primary.inputValue();
    await page.locator('#reset').click();
    await expect(primary).not.toHaveValue(color);
    await undo.click();
    await expect(primary).toHaveValue(color);
    await page.locator('#scope').selectOption('page');
    await expect(undo).toBeDisabled();
    await mode.selectOption('light');
    await page.locator('#scope').selectOption('project');
    await expect(mode).toHaveValue('dark');
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    expect(existsSync(join(cwd,'.netbaui/studio.json'))).toBe(false);
  });
});

test('generated pages request nested rows, counts and details from the user API', async ({page})=>{
  await workspace(async (_,app,cwd)=>{
    const doc=JSON.parse(readFileSync(join(root,'compiler/rust/src/dev/studio/example.json'),'utf8'));
    const json=path=>doc.paths[path].get.responses[200].content['application/json'];
    const object=properties=>({type:'object',properties});
    const {items,total}=json('/members').schema.properties.data.properties;
    json('/members').schema=object({payload:object({page:object({records:items,meta:object({count:total})})})});
    const detail=json('/members/{id}');
    detail.schema=object({data:object({result:detail.schema})});
    writeFileSync(join(cwd,'members.json'),JSON.stringify(doc));
    execFileSync(binary,['--ui-root',root,'openapi','members.json','--write'],{cwd});
    const requests=[];
    await page.route(/\/members(?:[/?]|$)/,async route=>{
      const url=new URL(route.request().url());
      if(url.pathname==='/members'){
        requests.push(url.searchParams.get('page'));
        return route.fulfill({json:{payload:{page:{records:[{id:7,name:'Nested'}],meta:{count:1}}}}});
      }
      if(url.pathname==='/members/7') return route.fulfill({json:{data:{result:{id:7,name:'Details loaded'}}}});
      return route.continue();
    });
    await expect.poll(()=>existsSync(join(cwd,'dist/members/index.html'))).toBe(true);
    await page.goto(app+'members/');
    await expect.poll(()=>requests).toEqual(['1']);
    await expect(page.locator('table')).toContainText('Nested');
    await page.locator('tbody button').first().click();
    await page.getByText('详情',{exact:true}).click();
    await expect(page.getByRole('dialog')).toContainText('Details loaded');
  });
});

test('The CLI and Studio share field overrides, source identity, menu links and request logic', async ({page})=>{
  await workspace(async (studio,app,cwd)=>{
    const cli = (...args)=>JSON.parse(execFileSync(binary,[
      '--ui-root',root,'openapi','--json',...args
    ],{cwd,encoding:'utf8'}));
    cpSync(join(root,'docs/openapi-example'),cwd,{recursive:true});
    expect(cli('--write').files).toHaveLength(18);
    await page.goto(studio);
    await expect(page.locator('#source')).toHaveText('./projects.yaml');
    await page.locator('#columns').getByLabel('name 显示名称').fill('Project name');
    await applyDraft(page);
    expect(cli('--check').status).toBe('clean');
    const yaml = join(cwd,'projects.yaml');
    writeFileSync(yaml,readFileSync(yaml,'utf8').replaceAll('/projects','/v2/projects')
      .replace('required: [name]','required: [name, ownerEmail]'));
    const result = cli('--write');
    expect(result.files.map(f=>f.file)).toEqual(['.netbaui/studio.json','src/scripts/generated/projects.js','src/scripts/generated/projects.requests.js','src/scripts/generated/projects.types.d.ts']);
    await page.reload();
    await expect(page.locator('#preview')).toContainText('Project name');
    const choose=page.waitForEvent('filechooser');
    await page.locator('#sync').click();
    await (await choose).setFiles(yaml);
    await expect(page.locator('#import-status')).toContainText('文档未变化');
    await expect(page.locator('#source')).toHaveText('./projects.yaml');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('没有文件变更');
    await page.keyboard.press('Escape');
    const sent=[];
    await page.route('**/api/v2/projects**',async route=>{
      const request=route.request();
      sent.push([request.method(),request.url(),request.postDataJSON()]);
      if(request.method()==='GET') await route.fulfill({json:{total:1,items:[
        {id:'A/7',name:'Delta',ownerEmail:'team@example.test'}
      ]}});
      else await route.fulfill({status:204});
    });
    await page.goto(app+'projects/');
    await expect(page.locator('[data-nb-id="projects"]')).toHaveCount(1);
    await expect(page.locator('[data-nb-id="teams"]')).toHaveCount(1);
    await expect(page.locator('table')).toContainText('Project name');
    await expect(page.locator('table')).toContainText('Delta');
    await page.getByRole('button',{name:'新增',exact:true}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Owner email')).toHaveJSProperty('required',true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'新增',exact:true})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'新增',exact:true})).toBeFocused();
    await page.locator('tbody button').first().click();
    await page.getByText('Archive',{exact:true}).click();
    await dialog.getByLabel('reason').fill('Done');
    await dialog.getByRole('button',{name:'确认',exact:true}).click();
    await expect.poll(()=>sent.length).toBe(3);
    expect(sent[1]).toEqual(['POST',new URL('/api/v2/projects/A%2F7/archive',app).href,{reason:'Done'}]);
  });
});

const yaml = `openapi: 3.1.0
info: {title: Directory, version: '1'}
paths:
  /people:
    get:
      operationId: allPeople
      tags: [通讯录]
      responses:
        200:
          content:
            application/json:
              schema:
                type: array
                items: {$ref: '#/components/schemas/Person'}
    post:
      operationId: addPerson
      summary: 新增联系人
      requestBody:
        content:
          application/json:
            schema: {$ref: '#/components/schemas/Person'}
      responses:
        204: {description: Done}
  /notify:
    post:
      operationId: notify
      summary: 通知
      responses:
        204: {description: Done}
components:
  schemas:
    Person:
      type: object
      required: [name]
      properties:
        id: {type: integer, readOnly: true, title: 编号}
        name: {type: string, title: 姓名}
`;

function directoryV2() {
  const person = {type:'object',required:['name','email'],properties:{
    id:{type:'integer',readOnly:true,title:'编号'},
    name:{type:'string',title:'姓名'},
    email:{type:'string',format:'email',title:'邮箱'}
  }};
  const body = schema=>({content:{'application/json':{schema}}});
  return {openapi:'3.1.0',paths:{
    '/v2/notify':{post:{operationId:'notify',summary:'发送通知',responses:{204:{}}}},
    '/v2/people':{
      get:{operationId:'allPeople',responses:{200:body({type:'object',properties:{records:{type:'array',items:person}}})}},
      post:{operationId:'addPerson',summary:'添加联系人',requestBody:body(person),responses:{204:{}}},
      put:{operationId:'bulkEdit',summary:'批量操作',responses:{204:{}}}
    }
  }};
}

async function applyDraft(page) {
  await page.locator('#review').click();
  await expect(page.locator('#apply')).toBeEnabled();
  await page.locator('#apply').click();
  await expect(page.locator('#diff')).not.toBeVisible();
  await expect(page.locator('#status')).toContainText('构建成功');
}

test('Studio imports URL YAML, syncs two saved pages from JSON and runs the new requests', async ({page},info)=>{
  let content = yaml;
  const reads=[];
  const server = http((req,res)=>{
    reads.push(req.url);
    if (req.url === '/redirect') res.writeHead(302,{Location:'/spec'});
    else if (req.url !== '/spec') res.writeHead(404);
    res.end(content);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    await workspace(async (studio,app,cwd)=>{
      const meta = join(cwd,'.netbaui/studio.json');
      await page.goto(studio);
      await expect(page.locator('#source')).toHaveText('team.json');
      await page.getByRole('button',{name:'URL 导入'}).click();
      await page.getByLabel('文档 URL').fill(host+'/redirect');
      await page.getByRole('button',{name:'读取文档'}).click();
      await expect(page.locator('#warnings')).toContainText('跳转');
      expect(reads).toEqual(['/redirect']);
      await page.getByLabel('文档 URL').fill(host+'/spec');
      await page.getByLabel('文档 URL').press('Enter');
      await expect(page.locator('#import-status')).toContainText('YAML');
      await expect(page.locator('#preview')).toContainText('新增联系人');
      await page.locator('#mapping summary').click();
      await page.getByLabel('页面标识').fill('contacts');
      await page.getByLabel('API 基址').fill('/backend');
      await page.locator('#columns').getByLabel('name 显示名称').fill('联系人');
      await applyDraft(page);
      await page.locator('#group').selectOption('1');
      await applyDraft(page);
      const original = readFileSync(meta,'utf8');
      expect(JSON.parse(original).pages.contacts.sourceUrl).toBe(host+'/spec');
      const api = join(cwd,'src/scripts/api.js');
      appendFileSync(api,'\n// App-owned adapter\n');
      await page.reload();
      await expect(page.locator('#saved')).toHaveValue('contacts');
      expect(reads).toEqual(['/redirect','/spec']);
      await page.getByRole('button',{name:'同步更新'}).click();
      await expect(page.locator('#import-status')).toContainText('文档未变化');
      await page.locator('#review').click();
      await expect(page.locator('#summary')).toContainText('没有文件变更');
      await page.keyboard.press('Escape');
      content = '<html>Swagger UI</html>';
      await page.locator('#sync').click();
      await expect(page.locator('#warnings')).toContainText('同步失败');
      await expect(page.locator('#preview')).toContainText('新增联系人');
      content = JSON.stringify(directoryV2());
      await page.locator('#sync').click();
      await expect(page.locator('#updates')).toContainText('请求变化');
      await expect(page.locator('#updates')).toContainText('新增 email');
      await expect(page.locator('#preview')).toContainText('联系人');
      await expect(page.locator('#preview')).toContainText('邮箱');
      await expect(page.getByLabel('启用 bulkEdit')).not.toBeChecked();
      await page.locator('#linked input').check();
      await page.screenshot({path:info.outputPath('sync.png')});
      await page.locator('#review').click();
      await expect(page.locator('#changes')).toContainText('generated/contacts.js');
      await expect(page.locator('#changes')).toContainText('generated/notify.requests.js');
      await page.keyboard.press('Escape');
      expect(readFileSync(meta,'utf8')).toBe(original);
      await applyDraft(page);
      expect(readFileSync(api,'utf8')).toContain('App-owned adapter');
      expect(readFileSync(join(cwd,'src/scripts/generated/notify.requests.js'),'utf8')).toContain('/v2/notify');
      expect(readFileSync(join(cwd,'src/scripts/generated/contacts.js'),'utf8')).not.toContain(host);
      const saved=JSON.parse(readFileSync(meta,'utf8')).pages;
      expect(saved.contacts.digest).toBe(saved.notify.digest);
      expect(saved.contacts.rows).toBe('records');
      const sent=[];
      await page.route('**/backend/v2/people',async route=>{
        const req = route.request();
        if (req.method()==='GET') await route.fulfill({json:{records:[{id:1,name:'Terry',email:'t@example.test'}]}});
        else { sent.push(req.postDataJSON()); await route.fulfill({status:204}); }
      });
      await page.goto(app+'contacts/');
      await expect(page.locator('table')).toContainText('t@example.test');
      await page.getByRole('button',{name:'添加联系人'}).click();
      await expect(page.getByRole('dialog').getByLabel('邮箱')).toHaveJSProperty('required',true);
      await page.getByRole('dialog').getByLabel('姓名').fill('Sam');
      await page.getByRole('dialog').getByLabel('邮箱').fill('sam@example.test');
      await page.getByRole('dialog').getByRole('button',{name:'确认'}).click();
      await expect.poll(()=>sent).toEqual([{name:'Sam',email:'sam@example.test'}]);
      expect(errors).toEqual([]);
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('Studio honors the dev proxy for remote documents and keeps loopback addresses local',async ({page})=>{
  const requests = [];
  const proxy = http((req,res)=>{
    requests.push(req.url);
    res.end(yaml);
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  try {
    const remote = 'http://docs.example.test:8080/openapi.yaml';
    await workspace(async studio=>{
      await page.goto(studio);
      await expect(page.locator('#source')).toHaveText('team.json');
      for (const address of [remote,studio+'example.json']) {
        await page.locator('#from-url').click();
        await page.locator('#doc-url').fill(address);
        await page.locator('#read-url').click();
        await expect(page.locator('#source')).toHaveText(address.slice('http://'.length));
      }
      expect(requests).toEqual([remote]);
    },'shell',{ALL_PROXY:'http://127.0.0.1:'+proxy.address().port,NO_PROXY:'',no_proxy:''});
  } finally {
    proxy.closeAllConnections();
    await new Promise(resolve=>proxy.close(resolve));
  }
});

test('File YAML, invalid input and URL query handling leave credentials and contracts out of state',async ({page})=>{
  const server = http((req,res)=>res.end(JSON.stringify(directoryV2())));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    await workspace(async(studio,app,cwd)=>{
      await page.goto(studio);
      await expect(page.locator('#source')).toHaveText('team.json');
      const file = page.locator('#file');
      await file.setInputFiles({name:'team.yml',mimeType:'application/yaml',buffer:Buffer.from(yaml)});
      await expect(page.locator('#preview')).toContainText('新增联系人');
      await file.setInputFiles({name:'malformed.yaml',mimeType:'text/yaml',buffer:Buffer.from('paths: [')});
      await expect(page.locator('#warnings')).toContainText('导入失败');
      await expect(page.locator('#source')).toHaveText('team.yml');
      await page.locator('#mapping summary').click();
      await page.getByLabel('页面标识').fill('contacts');
      await applyDraft(page);
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button',{name:'重新选文件同步'}).click();
      await (await chooser).setFiles({name:'renamed.yml',mimeType:'text/yaml',buffer:Buffer.from(yaml.replace('新增联系人','添加成员'))});
      await expect(page.locator('#updates')).toContainText('添加成员');
      await expect(page.locator('#saved')).toHaveValue('contacts');
      await applyDraft(page);
      await page.locator('#from-url').click();
      await page.locator('#doc-url').fill('http://127.0.0.1:'+server.address().port+'/spec?signature=private');
      await page.getByLabel('用此地址同步当前项目页面').check();
      await page.locator('#read-url').click();
      await expect(page.locator('#warnings')).toContainText('查询参数');
      await applyDraft(page);
      const meta = join(cwd,'.netbaui/studio.json');
      const config = readFileSync(meta,'utf8');
      expect(Object.keys(JSON.parse(config).pages)).toEqual(['contacts']);
      expect(config).not.toMatch(/signature|private|sourceUrl|openapi|application\/json/);
      await page.locator('#sample').click();
      await expect(page.locator('#source')).toHaveText('team.json');
      await page.locator('#mapping summary').click();
      await page.getByLabel('页面标识').fill('contacts');
      await page.locator('#review').click();
      await expect(page.locator('#summary')).toContainText('标识已被占用');
      await expect(page.locator('#apply')).toBeDisabled();
      expect(readFileSync(meta,'utf8')).toBe(config);
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

for (const mode of ['cursor','offset','zero','hasMore','fixed']) test('generated '+mode+' pages navigate, retry and restart filtered results',async({page})=>{
  await workspace(async(_,app,cwd)=>{
    const doc=JSON.parse(readFileSync(join(root,'compiler/rust/src/dev/studio/example.json'),'utf8'));
    const get=doc.paths['/members'].get;
    const model=get.responses[200].content['application/json'].schema.properties.data.properties;
    const fixed=mode==='fixed', cursor=mode==='cursor' || fixed;
    const key=mode==='zero' || mode==='hasMore'?'page':fixed?'after':mode;
    const parameter=get.parameters.find(p=>p.name==='page');
    parameter.name=key;
    if (mode==='hasMore') {
      delete model.total;
      model.hasMore={type:'boolean'};
    }
    if (fixed) get.parameters=get.parameters.filter(p=>p.name!=='limit');
    if (cursor) {
      parameter.schema={type:'string'};
      delete model.total;
      model.meta={type:'object',properties:{[fixed?'token':'nextCursor']:{type:'string'}}};
    }
    writeFileSync(join(cwd,'members.json'),JSON.stringify(doc));
    const cli=(...args)=>execFileSync(binary,['--ui-root',root,'openapi',...args],{cwd,encoding:'utf8'});
    if (mode==='zero' || fixed) {
      const paging=fixed ? {paging:'cursor',pageKey:'after',nextCursor:'data.meta.token'} : {paging:'zero'};
      writeFileSync(join(cwd,'netbaui.openapi.json'),JSON.stringify({version:1,sources:[
        {input:'members.json',pages:[{slug:'members',operations:[get.operationId],...paging}]}
      ]}));
      cli('--write');
      cli('--check');
    } else {
      cli('members.json','--write');
      cli('members.json','--check');
    }
    const calls=[];
    let fail=true;
    const token='a+b/元=';
    const first=cursor?null:mode==='hasMore'?'1':'0';
    const second=cursor?token:mode==='offset'?'10':mode==='hasMore'?'2':'1';
    const size=fixed?null:'10';
    expect(readFileSync(join(cwd,'src/scripts/generated/members.types.d.ts'),'utf8')).toContain('export type ListResponse');
    await page.route(/\/members(?:[/?]|$)/,async route=>{
      const url=new URL(route.request().url());
      if (url.pathname!=='/members') return route.continue();
      const q=url.searchParams;
      const position=q.get(key);
      calls.push([position,q.get('limit'),q.get('q')]);
      const more=position===second;
      if (fail && more) {fail=false;return route.fulfill({status:500,json:{}});}
      const items=Array.from({length:more?1:10},(_,i)=>({id:i+1,name:(more?'More':'First')+i}));
      return route.fulfill({json:{data:{items,total:11,hasMore:!more,meta:more?{}:{[fixed?'token':'nextCursor']:token}}}});
    });
    await expect.poll(()=>existsSync(join(cwd,'dist/members/index.html'))).toBe(true);
    await page.goto(app+'members/');
    const table=page.locator('table');
    const next=page.getByRole('button',{name:'下一页',exact:true});
    await expect(table).toContainText('First0');
    await next.click();
    await page.getByRole('button',{name:'重试'}).click();
    await expect(table).toContainText('More0');
    await expect(next).toBeDisabled();
    await page.getByRole('button',{name:'上一页',exact:true}).click();
    await expect(table).toContainText('First0');
    expect(calls.slice(0,4)).toEqual([first,second,second,first].map(v=>[v,size,null]));
    await next.click();
    await expect(table).toContainText('More0');
    const search=page.getByLabel('搜索成员');
    await search.fill('中文');
    await search.press('Enter');
    await expect(table).toContainText('First0');
    expect(calls.at(-1)).toEqual([first,size,'中文']);
    await page.getByText('清空筛选',{exact:true}).click();
    await expect.poll(()=>calls.at(-1)).toEqual([first,size,null]);
    if (fixed) {
      await expect(page.getByLabel('每页条数')).toHaveCount(0);
      return;
    }
    await page.getByLabel('每页条数').selectOption('20');
    await expect.poll(()=>calls.at(-1)).toEqual([first,'20',null]);
  });
});

for (const [name,schema,sizes] of [
  ['bounded offset',{minimum:2,maximum:5},[5]],
  ['cursor enum',{enum:[3,7,12],default:7},[7,3,12]],
  ['page range',{minimum:15,maximum:40,default:25},[25,20]]
]) test('generated page respects '+name+' size limits',async({page})=>{
  await workspace(async(_,app,cwd)=>{
    const doc=JSON.parse(readFileSync(join(root,'compiler/rust/src/dev/studio/example.json'),'utf8'));
    const get=doc.paths['/members'].get;
    const model=get.responses[200].content['application/json'].schema.properties.data.properties;
    const position=get.parameters.find(p=>p.name==='page');
    const cursor=name.startsWith('cursor'),offset=name.endsWith('offset');
    if (cursor) {
      position.name='cursor';
      position.schema={type:'string'};
      delete model.total;
      model.nextCursor={type:'string'};
    } else if (offset) position.name='offset';
    Object.assign(get.parameters.find(p=>p.name==='limit').schema,schema);
    writeFileSync(join(cwd,'members.json'),JSON.stringify(doc));
    execFileSync(binary,['--ui-root',root,'openapi','members.json','--write'],{cwd});
    const calls=[];
    await page.route('**/members?**',async route=>{
      const params=new URL(route.request().url()).searchParams;
      const size=Number(params.get('limit'));
      const current=params.get(position.name);
      calls.push([current,size]);
      if (!sizes.includes(size)) return route.fulfill({status:422});
      const start=Number(current || 0)-(offset || cursor?0:1)*size;
      const items=Array.from({length:Math.min(size,75-start)},(_,i)=>({id:i+start+1,name:'User '+(i+start+1)}));
      return route.fulfill({json:{data:{items,total:75,nextCursor:String(start+size)}}});
    });
    await expect.poll(()=>existsSync(join(cwd,'dist/members/index.html'))).toBe(true);
    await page.goto(app+'members/');
    const first=cursor?null:offset?'0':'1';
    await expect.poll(()=>calls[0]).toEqual([first,sizes[0]]);
    await page.getByRole('button',{name:'下一页',exact:true}).click();
    await expect.poll(()=>calls[1]).toEqual([cursor || offset?String(sizes[0]):'2',sizes[0]]);
    const input=page.getByLabel('每页条数');
    if (sizes.length===1) await expect(input).toHaveCount(0);
    else {
      expect(await input.locator('option').allTextContents()).toEqual(sizes.slice().sort((a,b)=>a-b).map(String));
      await input.selectOption(String(sizes[1]));
      await expect.poll(()=>calls.at(-1)).toEqual([first,sizes[1]]);
    }
  });
});

test('slow project loading keeps Studio controls inert until the initial draft can receive edits',async({page})=>{
  await workspace(async studio=>{
    let ready;
    const pending=new Promise(resolve=>{ready=resolve;});
    await page.route(studio+'state',async route=>{
      await pending;
      await route.continue();
    },{times:1});
    try {
      const state=page.waitForRequest(studio+'state');
      await page.goto(studio,{waitUntil:'domcontentloaded'});
      await state;
      const main=page.locator('main');
      await expect(main).toHaveJSProperty('inert',true,{timeout:1500});
      await expect(main).toHaveAttribute('aria-busy','true');
      expect(await page.locator('#theme-tab').evaluate(button=>{
        button.focus();
        return document.activeElement===button;
      })).toBe(false);
    } finally {
      ready();
    }
    await page.locator('#theme-tab').click();
    await expect(page.locator('#theme-tab')).toHaveAttribute('aria-pressed','true');
    await expect(page.getByRole('button',{name:'撤销主题修改'})).toBeDisabled();
    await page.getByLabel('默认外观').selectOption('dark');
    await expect(page.getByRole('button',{name:'撤销主题修改'})).toBeEnabled();
  });
});
