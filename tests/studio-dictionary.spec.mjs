import { test,expect } from '@playwright/test';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync,spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { workspace } from './studio-workspace.mjs';

test.use({ javaScriptEnabled:true });
const field=(root,name)=>root.getByLabel(name,{exact:true});
const select=(root,name)=>root.getByRole('combobox',{name,exact:true});
const button=(root,name)=>root.getByRole('button',{name,exact:true}).click();
const read=path=>readFileSync(path,'utf8');
const state=cwd=>JSON.parse(read(join(cwd,'.netbaui/studio.json'))).pages;
const cli=(cwd,mode)=>JSON.parse(execFileSync(binary,['--ui-root',root,'openapi',mode,'--json'],{cwd,encoding:'utf8'}));
async function apply(page) {
  await page.locator('#review').click();
  await expect(page.locator('#apply')).toBeEnabled();
  await page.locator('#apply').click();
  await expect(page.locator('#diff')).not.toBeVisible();
}

async function configure(page) {
  const panel=page.locator('#batch-designer');
  const editor=panel.locator('#design-dictionaries');
  const columns=panel.locator('#design-columns');
  const preview=page.locator('#design-preview');
  const edit=label=>field(editor,label);
  await page.locator('#batch-design').click();
  await field(columns,'status 设置').press('Enter');
  await field(columns,'status 从枚举创建').click();
  await edit('选项 1 显示名称').fill('已启用');
  await edit('选项 2 显示名称').fill('已停用');
  await edit('选项 2 接口值').fill('enabled');
  await page.locator('#design-done').click();
  await expect(panel.getByRole('alert')).toContainText('请检查字典');
  await edit('选项 2 接口值').fill('disabled');
  const forms=['新增 · createContact','编辑 · updateContact','详情 · getContact'];
  for (const group of ['查询条件',...forms]) await edit('绑定 '+group+' · status').check();
  await expect(preview.locator('tbody')).toContainText('已启用');
  for (const [name,key,operation] of [['地区','regionId','listRegions'],['城市','cityId','listCities']]) {
    await button(editor,'＋ 新建字典');
    await edit('字典名称').fill(name);
    await edit('选项来源').selectOption('remote');
    await edit('关联 GET 接口').selectOption(operation);
    await expect(edit('值类型')).toHaveValue('integer');
    await expect(edit('值字段')).toHaveValue('id');
    for (const group of ['表格列','查询条件',...forms]) {
      const caption=group+' · '+key;
      await edit('绑定 '+caption).check();
      if (key==='cityId') await edit(caption+' 上级字段').selectOption('regionId');
    }
  }
  await expect(edit('上级参数')).toHaveValue('regionId');
  await expect(edit('选项列表路径')).toHaveValue('items');
  await expect(preview.locator('tbody')).toContainText('城市 1');
  const filters=preview.locator('form.nb-toolbar');
  await expect(select(filters,'城市')).toBeDisabled();
  await select(filters,'地区').selectOption({label:'地区 1'});
  await select(filters,'城市').selectOption({label:'1 · 城市 1'});
  await select(filters,'地区').selectOption({label:'地区 2'});
  await expect(select(filters,'城市')).toHaveValue('');
  await expect(select(filters,'城市')).toContainText('2 · 城市 1');
}

test('Dictionary bindings share a GET across table, filters, details and forms, and follow OpenAPI changes',async ({page},info)=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await workspace(async (studio,app,cwd)=>{
    cpSync(join(root,'docs/dictionary-example'),cwd,{recursive:true});
    const calls=[];
    const contact={id:5,name:'林沐',status:'enabled',regionId:0,cityId:12,verified:false};
    await page.route('**/api/**',async route=>{
      const url=new URL(route.request().url());
      calls.push(url.pathname+url.search);
      if (url.pathname==='/api/regions') return route.fulfill({json:[{id:0,name:'华东'},{id:5,name:'华南'}]});
      if (url.pathname==='/api/cities') return route.fulfill({json:{items:[url.searchParams.get('regionId')==='0' ?
        {id:12,name:'苏州'} : {id:14,name:'广州'}]}});
      if (route.request().method()!=='GET') return route.fulfill({status:204});
      return route.fulfill({json:url.pathname.endsWith('/5') ? contact : [contact,{...contact,id:6,status:'missing'}]});
    });
    await page.goto(studio+'#batch');
    await configure(page);
    await page.locator('#batch-designer').evaluate(el=>{el.scrollTop=0;});
    await page.screenshot({path:info.outputPath('dictionary.png')});
    await page.setViewportSize({width:375,height:812});
    expect(await page.locator('#batch-designer').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.locator('#design-done').click();
    await expect(page.locator('#batch-count')).toContainText('1 份设计草稿');
    await page.setViewportSize({width:1280,height:900});
    await apply(page);
    expect(calls).toEqual([]);
    expect(state(cwd).contacts.dictionaries).toHaveLength(3);
    expect(existsSync(join(cwd,'src/scripts/generated/_lookups.js'))).toBe(true);
    expect(cli(cwd,'--check').status).toBe('clean');
    await page.goto(app+'contacts/index.html');
    const table=page.locator('tbody');
    await expect(table).toContainText('苏州');
    await expect(table).toContainText('已启用');
    await expect(table).toContainText('missing');
    await expect(page.getByRole('button',{name:/^重试/})).toHaveCount(0);
    expect(calls.filter(c=>c==='/api/regions')).toHaveLength(1);
    expect(calls.filter(c=>c==='/api/cities?regionId=0')).toHaveLength(1);
    const filters=page.locator('form.nb-toolbar');
    await select(filters,'状态').selectOption({label:'已启用'});
    await select(filters,'地区').selectOption({label:'华东'});
    await select(filters,'城市').selectOption({label:'苏州'});
    await button(filters,'查询');
    await expect.poll(()=>calls).toContain('/api/contacts?status=enabled&regionId=0&cityId=12');
    await expect(page.locator('table')).not.toHaveAttribute('aria-busy','true');
    const unfiltered=page.waitForRequest(r=>r.url().endsWith('/api/contacts'));
    await button(filters,'清空筛选');
    await unfiltered;
    await expect(select(filters,'地区')).toHaveValue('');
    await expect(select(filters,'城市')).toBeDisabled();
    await expect(select(filters,'城市').locator('option')).toHaveCount(1);
    await expect(page.locator('table')).not.toHaveAttribute('aria-busy','true');
    const dialog=page.locator('dialog[open]');
    await table.locator('button').first().click();
    await table.getByRole('menuitem',{name:'详情'}).first().click();
    await expect(dialog).toContainText('苏州');
    await button(dialog,'关闭');
    await table.locator('button').first().click();
    await table.getByRole('menuitem',{name:'编辑'}).first().click();
    await expect(dialog.locator('option:checked')).toHaveText(['已启用','华东','苏州','否']);
    await select(dialog,'状态').selectOption({label:'已停用'});
    const patch=page.waitForRequest(r=>r.method()==='PATCH');
    await button(dialog,'确认');
    expect((await patch).postDataJSON()).toEqual({name:'林沐',status:'disabled',regionId:0,cityId:12});
    await button(page,'新增');
    await dialog.getByLabel('姓名').fill('新用户');
    await select(dialog,'状态').selectOption({label:'已启用'});
    await select(dialog,'地区 *').selectOption({label:'华南'});
    await select(dialog,'城市 *').selectOption({label:'广州'});
    const post=page.waitForRequest(r=>r.method()==='POST');
    await button(dialog,'确认');
    expect((await post).postDataJSON()).toEqual({name:'新用户',status:'enabled',regionId:5,cityId:14});
    expect(calls.filter(c=>c==='/api/regions')).toHaveLength(1);
    const spec=join(cwd,'contacts.yaml');
    const moved=read(spec).replace('/cities:', '/v2/cities:').replace('items: {type: array','records: {type: array');
    writeFileSync(spec,moved);
    cli(cwd,'--write');
    const saved=state(cwd).contacts;
    expect(saved.dictionaries[2].remote).toMatchObject({operation:'listCities',path:'/v2/cities',rows:'records',parameter:'regionId'});
    expect(saved.columns.find(c=>c.name==='cityId')).toMatchObject({dictionary:'dict3',dependsOn:'regionId'});
    expect(cli(cwd,'--check').status).toBe('clean');
    writeFileSync(spec,moved.replace('name: {type: string}', 'label: {type: string}'));
    const rejected=spawnSync(binary,['--ui-root',root,'openapi','--write'],{cwd,encoding:'utf8'});
    expect(rejected.status).not.toBe(0);
    expect(rejected.stdout+rejected.stderr).toContain('关联 GET');
    expect(state(cwd).contacts).toEqual(saved);
    expect(errors).toEqual([]);
  });
});

test('Single-page enums are reusable, survive saving and can be detached without deleting the dictionary',async ({page})=>{
  await workspace(async (studio,app,cwd)=>{
    await page.goto(studio);
    const columns=page.locator('#columns');
    const preview=page.locator('#preview');
    const editor=page.locator('#dictionaries');
    await field(columns,'role 设置').click();
    await field(columns,'role 从枚举创建').press('Enter');
    await field(editor,'选项 1 显示名称').fill('管理人员');
    await field(editor,'绑定 新增成员 · addMember · role').check();
    await expect(preview.locator('tbody')).toContainText('管理人员');
    await button(preview,'新增成员');
    await expect(select(preview.locator('dialog'),'角色 *')).toContainText('管理人员');
    await page.keyboard.press('Escape');
    await apply(page);
    expect(state(cwd).members.dictionaries[0].items[0]).toEqual({value:'管理员',label:'管理人员'});
    await page.reload();
    await field(columns,'role 设置').click();
    await expect(field(columns,'role 数据字典')).toHaveValue('dict1');
    await field(columns,'role 数据字典').selectOption('');
    await expect(preview.locator('tbody')).toContainText('管理员');
    await button(page.locator('#designer'),'数据字典 · 1');
    await expect(field(editor,'绑定 新增成员 · addMember · role')).toBeChecked();
    page.once('dialog',d=>d.accept());
    await button(editor,'删除字典');
    await apply(page);
    expect(state(cwd).members.dictionaries).toBeUndefined();
    expect(read(join(cwd,'src/scripts/generated/members.js'))).not.toContain('lookups.js');
  });
});

test('Native selectors cascade typed values, retry, ignore late responses and abort on teardown',async ({page})=>{
  await workspace(async studio=>{
    await page.goto(studio);
    await expect(page.locator('#preview tbody')).toContainText('林沐');
    await page.evaluate(async ()=>{
      const {createLookups}=await import('./lookups.js');
      const {mountResource}=await import('./resource.js');
      const root=document.createElement('section');
      document.body.prepend(root);
      root.id='fixture';
      const dictionaries=[
        {id:'flag',kind:'boolean',items:[{value:false,label:'否'},{value:true,label:'是'}]},
        {id:'region',kind:'string',items:[{parent:'false',value:'a/b',label:'甲'},{parent:'true',value:'b',label:'乙'}]},
        {id:'city',kind:'integer',remote:{path:'/regions/{id}/cities',rows:'data.rows',valueKey:'id',labelKey:'text.name'}}
      ];
      const log=window.fixture={reads:[],writes:[]};
      const request=({operation,method,path,signal})=>new Promise((resolve,reject)=>{
        log.reads.push({operation,method,path,signal,resolve,reject});
      });
      const fields=dictionaries.map(({id,kind},i)=>({name:id,label:id,place:'body',kind,dictionary:id,options:[],
        required:true,dependsOn:dictionaries[i-1]?.id}));
      const create={kind:'create',id:'create',method:'POST',fields,label:'打开表单',run:({body})=>log.writes.push(body)};
      const mount=allowed=>mountResource(root,null,{columns:[]},[create],()=>true,
        createLookups(dictionaries,'/api',request,()=>allowed));
      log.view=mount(true);
      log.deny=()=>{log.view=mount(false);};
    });
    const root=page.locator('#fixture');
    const form=root.locator('dialog');
    const flag=select(form,'flag *'), region=select(form,'region *'), city=select(form,'city *');
    await button(root,'打开表单');
    await expect(region).toBeDisabled();
    await flag.selectOption({label:'否'});
    await region.selectOption({label:'甲'});
    await expect(city).toHaveAttribute('aria-busy','true');
    await flag.selectOption({label:'是'});
    await expect(city).toBeDisabled();
    await expect(region).toHaveValue('');
    await region.selectOption({label:'乙'});
    expect(await page.evaluate(()=>window.fixture.reads.map(r=>[r.method,r.path,r.signal.aborted]))).toEqual([
      ['GET','/api/regions/a%2Fb/cities',true],['GET','/api/regions/b/cities',false]]);
    await page.evaluate(()=>window.fixture.reads[1].resolve({data:{rows:[{id:'wrong-type',text:{name:'无效'}}]}}));
    await expect(form).toContainText('选项加载失败');
    await button(form,'确认');
    expect(await page.evaluate(()=>window.fixture.writes)).toEqual([]);
    await button(form,'重试 city');
    await expect(form.getByRole('button',{name:/^重试/})).toHaveCount(0);
    await page.evaluate(()=>{
      const {reads}=window.fixture;
      reads[2].resolve({data:{rows:[{id:0,text:{name:'<b>当前</b>'}}]}});
      reads[0].resolve({data:{rows:[{id:1,text:{name:'过期'}}]}});
    });
    await expect(city).not.toContainText('过期');
    await city.selectOption({label:'<b>当前</b>'});
    await button(form,'确认');
    expect(await page.evaluate(()=>window.fixture.writes)).toEqual([{flag:true,region:'b',city:0}]);
    await button(root,'打开表单');
    await flag.selectOption({label:'否'});
    await region.selectOption({label:'甲'});
    await page.evaluate(()=>window.fixture.deny());
    expect(await page.evaluate(()=>window.fixture.reads[3].signal.aborted)).toBe(true);
    await button(root,'打开表单');
    await flag.selectOption({label:'否'});
    await region.selectOption({label:'甲'});
    await expect(form).toContainText('选项加载失败');
    expect(await page.evaluate(()=>window.fixture.reads.length)).toBe(4);
    await page.evaluate(()=>window.fixture.view.destroy());
    await expect(root).toBeEmpty();
  });
});
