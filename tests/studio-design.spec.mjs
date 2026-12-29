import { test,expect } from '@playwright/test';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { workspace } from './studio-workspace.mjs';

test.use({ javaScriptEnabled:true });
const read=file=>readFileSync(file,'utf8');
const state=cwd=>JSON.parse(read(join(cwd,'.netbaui/studio.json'))).pages;
const openapi=(cwd,mode)=>JSON.parse(execFileSync(binary,['--ui-root',root,'openapi',mode,'--json'],{cwd,encoding:'utf8'}));
const tab=(panel,name)=>panel.getByRole('button',{name,exact:true}).click();
const field=(root,name)=>root.getByLabel(name,{exact:true});
async function apply(page) {
  await page.locator('#review').click();
  await expect(page.locator('#apply')).toBeEnabled();
  await page.locator('#apply').click();
  await expect(page.locator('#diff')).not.toBeVisible();
}

test('Column, query, form and button settings drive the preview, stored page and real requests',async ({page},info)=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await workspace(async (studio,app,cwd)=>{
    await page.goto(studio);
    const panel=page.locator('#designer');
    const columns=panel.locator('#columns');
    const preview=page.locator('#preview');
    await expect(preview).toContainText('林沐');
    await field(columns,'显示 email').uncheck();
    await field(columns,'name 显示名称').fill('成员姓名');
    await field(columns,'上移 name').press('Enter');
    await expect(field(columns,'name 显示名称')).toBeFocused();
    await field(columns,'name 设置').click();
    await field(columns,'name 列宽').fill('176');
    await field(columns,'name 对齐方式').selectOption('center');
    await field(columns,'name 显示格式').selectOption('badge');
    await expect(preview.locator('thead th').first()).toHaveText('成员姓名');
    await expect(preview.locator('thead th').first()).toHaveCSS('min-width','176px');
    await expect(preview.locator('tbody td').first()).toHaveCSS('text-align','center');
    await expect(preview.locator('.nb-badge').first()).toHaveText('林沐');
    await expect(preview.locator('thead')).not.toContainText('邮箱');
    await page.screenshot({path:info.outputPath('columns.png')});
    await tab(panel,'查询条件');
    const queries=panel.locator('#queries');
    await expect(queries.getByRole('checkbox')).toHaveCount(1);
    await field(queries,'q 显示名称').fill('成员筛选');
    await field(queries,'q 设置').click();
    await field(queries,'q 占位提示').fill('输入姓名');
    await field(queries,'q 帮助文字').fill('模糊查询');
    await expect(preview.getByPlaceholder('输入姓名')).toHaveAccessibleDescription('模糊查询');
    await tab(panel,'表单字段');
    const forms=panel.locator('#forms');
    await field(forms,'配置表单').selectOption('addMember');
    await expect(field(forms,'显示 name')).toBeDisabled();
    await field(forms,'name 设置').click();
    await field(forms,'name 控件').selectOption('textarea');
    await field(forms,'name 占位提示').fill('录入新成员');
    await field(forms,'name 帮助文字').fill('组织内显示的名称');
    await field(forms,'上移 role').click();
    await field(forms,'配置表单').selectOption('editMember');
    await field(forms,'显示 email').uncheck();
    await tab(panel,'操作按钮');
    const ops=panel.locator('#operations');
    await field(ops,'addMember 按钮文字').fill('邀请成员');
    await field(ops,'addMember 设置').click();
    await field(ops,'addMember 按钮样式').selectOption('outline');
    await field(ops,'addMember 确认提示').fill('核对成员信息');
    await field(ops,'addMember 提交按钮文字').fill('发送邀请');
    await field(ops,'addMember 成功后').selectOption('none');
    await field(ops,'addMember 成功事件').fill('click');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('成功事件');
    await expect(page.locator('#apply')).toBeDisabled();
    await page.keyboard.press('Escape');
    await field(ops,'addMember 成功事件').fill('members:created');
    await field(ops,'上移 editMember').click();
    await field(ops,'disableMember 设置').click();
    await field(ops,'disableMember 显示按钮').uncheck();
    await preview.getByRole('button',{name:'邀请成员'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByPlaceholder('录入新成员')).toHaveAccessibleDescription('组织内显示的名称');
    await expect(dialog.locator('textarea')).toHaveCount(1);
    await expect(dialog).toContainText('核对成员信息');
    await page.keyboard.press('Escape');
    await apply(page);
    const saved=state(cwd).members;
    expect(saved.columns[0]).toMatchObject({name:'name',width:176,format:'badge',align:'center'});
    expect(saved.operations.find(o=>o.id==='addMember').successEvent).toBe('members:created');
    await expect(page.locator('#api-undo')).toBeDisabled();
    expect(saved.operations.find(o=>o.id==='disableMember')).toMatchObject({hidden:true});
    await page.reload();
    await expect(field(columns,'name 显示名称')).toHaveValue('成员姓名');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('没有文件变更');
    await page.keyboard.press('Escape');
    const calls=[];
    await page.route('**/members?**',async route=>{
      calls.push(route.request().url());
      await route.fulfill({json:{data:{items:[{name:'Anna',id:1,email:'x@example.test',role:'成员',status:'启用'}],total:1}}});
    });
    await page.route('**/members',async route=>{
      calls.push(route.request().postDataJSON());
      await route.fulfill(calls.length===3?{status:422,json:{message:'Try again'}}:{status:204});
    });
    await page.goto(app+'members/index.html');
    await page.evaluate(()=>{
      window.saved=[];
      document.addEventListener('members:created',event=>{
        window.saved.push([event.target.id,event.detail]);
      });
    });
    await expect(page.locator('.nb-badge').filter({hasText:'Anna'})).toHaveCount(1);
    await expect(page.locator('thead th').first()).toHaveCSS('text-align','center');
    await page.getByPlaceholder('输入姓名').fill('Anna');
    await page.getByRole('button',{name:'查询'}).click();
    await expect.poll(()=>calls[1]).toContain('q=Anna');
    await expect(page.getByRole('button',{name:'邀请成员'})).toHaveClass(/nb-button-outline/);
    await page.getByRole('button',{name:'邀请成员'}).click();
    await dialog.locator('textarea').fill('Anna');
    await dialog.getByLabel('邮箱').fill('anna@example.test');
    await dialog.getByLabel('角色').selectOption({label:'成员'});
    await dialog.getByRole('button',{name:'发送邀请'}).click();
    await expect(dialog.getByRole('alert')).not.toBeEmpty();
    expect(await page.evaluate(()=>window.saved)).toEqual([]);
    await dialog.getByRole('button',{name:'发送邀请'}).click();
    await expect.poll(()=>page.evaluate(()=>window.saved)).toEqual([['nb-members-resource',{operationId:'addMember'}]]);
    await expect(dialog).not.toBeVisible();
    expect(calls[2]).toEqual({name:'Anna',email:'anna@example.test',role:'成员'});
    await page.locator('tbody button').first().click();
    await expect(page.locator('tbody .nb-dropdown button')).toHaveText(['编辑','详情']);
    await page.getByText('编辑',{exact:true}).click();
    await expect(dialog.getByLabel('邮箱')).toHaveCount(0);
    expect(calls).toHaveLength(4);
    expect(errors).toEqual([]);
  });
});

test('Batch design is isolated until review and survives CLI and Studio schema updates',async ({page},info)=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await workspace(async (studio,app,cwd)=>{
    cpSync(join(root,'docs/openapi-example'),cwd,{recursive:true});
    const manifest=join(cwd,'netbaui.openapi.json');
    const original=read(manifest);
    const spec=join(cwd,'projects.yaml');
    const source=read(spec);
    const panel=page.locator('#batch-designer');
    const preview=page.locator('#design-preview');
    await page.goto(studio+'#batch');
    await page.locator('#batch-design').click();
    await expect(preview.locator('table')).toContainText('Name');
    await field(panel.locator('#design-columns'),'name 显示名称').fill('取消的标题');
    await page.keyboard.press('Escape');
    await expect(page.locator('#batch-design')).toBeFocused();
    await page.locator('#batch-design').click();
    const cols=panel.locator('#design-columns');
    await expect(field(cols,'name 显示名称')).toHaveValue('Name');
    await expect(page.locator('#design-undo')).toBeDisabled();
    await field(cols,'name 显示名称').fill('项目名称');
    await page.locator('#design-undo').click();
    await expect(field(cols,'name 显示名称')).toHaveValue('Name');
    await expect(preview.locator('table')).not.toContainText('项目名称');
    await page.locator('#design-redo').click();
    await expect(preview.locator('table')).toContainText('项目名称');
    await field(cols,'name 设置').click();
    await field(cols,'name 列宽').fill('24');
    await page.locator('#design-done').click();
    await expect(field(cols,'name 列宽')).toBeFocused();
    await field(cols,'name 列宽').fill('168');
    await field(cols,'name 对齐方式').selectOption('end');
    await field(cols,'name 显示格式').selectOption('badge');
    await page.screenshot({path:info.outputPath('design.png')});
    await tab(panel,'查询条件');
    const queries=panel.locator('#design-queries');
    await field(queries,'q 设置').click();
    await field(queries,'q 占位提示').fill('按项目名称搜索');
    await field(queries,'q 显示名称').fill('项目');
    await tab(panel,'表单字段');
    const forms=panel.locator('#design-forms');
    await field(forms,'配置表单').selectOption('createProject');
    await field(forms,'显示 ownerEmail').uncheck();
    await field(forms,'name 设置').click();
    await field(forms,'name 控件').selectOption('textarea');
    await field(forms,'name 帮助文字').fill('跨团队可见');
    await tab(panel,'操作按钮');
    const ops=panel.locator('#design-operations');
    await field(ops,'createProject 按钮文字').fill('新建项目');
    await field(ops,'createProject 设置').click();
    await field(ops,'createProject 按钮样式').selectOption('secondary');
    await field(ops,'createProject 成功事件').fill('projects:created');
    await field(ops,'显示按钮 archiveProject').uncheck();
    await field(ops,'上移 updateProject').click();
    await page.locator('#design-undo').click();
    await expect(field(ops,'显示按钮 archiveProject')).not.toBeChecked();
    await page.locator('#design-redo').click();
    await expect(field(ops,'createProject 按钮样式')).toHaveValue('secondary');
    await preview.getByRole('button',{name:'新建项目'}).click();
    await expect(preview.locator('dialog textarea')).toHaveAccessibleDescription('跨团队可见');
    await expect(preview.locator('dialog')).not.toContainText('Owner email');
    await page.keyboard.press('Escape');
    await expect(page.locator('#design-dialog')).toBeVisible();
    await page.setViewportSize({width:375,height:812});
    await page.screenshot({path:info.outputPath('design-mobile.png')});
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.locator('#design-done').click();
    await expect(page.locator('#batch-count')).toContainText('1 份设计草稿');
    await page.setViewportSize({width:1280,height:900});
    await expect(page.locator('#batch-save')).toBeDisabled();
    await page.locator('#review').click();
    await expect(page.locator('#changes')).toContainText('projects.js');
    await expect(page.locator('#changes')).toContainText('页面设计 · 3 个显示列');
    await page.keyboard.press('Escape');
    expect(existsSync(join(cwd,'.netbaui/studio.json'))).toBe(false);
    await apply(page);
    expect(read(manifest)).toBe(original);
    expect(openapi(cwd,'--check').status).toBe('clean');
    const changed=source.replaceAll('/projects','/v2/projects').replace('title: Name','title: New title')
      .replace('title: Owner email','title: Updated email').replace('required: [name]','required: [name, ownerEmail]');
    writeFileSync(spec,changed);
    openapi(cwd,'--write');
    const saved=state(cwd).projects;
    const op=id=>saved.operations.find(o=>o.id===id);
    expect(saved.columns[1]).toMatchObject({label:'项目名称',align:'end',format:'badge',width:168});
    expect(saved.columns[2].label).toBe('Updated email');
    expect(op('createProject')).toMatchObject({path:'/v2/projects',label:'新建项目',variant:'secondary',successEvent:'projects:created'});
    expect(op('createProject').fields[0]).toMatchObject({kind:'textarea',help:'跨团队可见'});
    expect(op('createProject').fields[1]).toMatchObject({visible:true,required:true});
    expect(op('listProjects').fields[0]).toMatchObject({placeholder:'按项目名称搜索',label:'项目'});
    expect(op('archiveProject').hidden).toBe(true);
    expect(saved.operations.indexOf(op('updateProject'))).toBeLessThan(saved.operations.indexOf(op('getProject')));
    expect(openapi(cwd,'--check').status).toBe('clean');
    await page.reload();
    writeFileSync(spec,changed.replace('title: New title','title: Latest').replace('type: string, title: Latest','type: string, title: Latest, maxLength: 30'));
    await apply(page);
    expect(state(cwd).projects.columns[1]).toMatchObject({label:'项目名称',align:'end',width:168,maxLength:30});
    expect(openapi(cwd,'--check').status).toBe('clean');
    await page.locator('#batch-design').click();
    await field(cols,'name 设置').click();
    await tab(cols,'恢复字段默认值');
    await expect(field(cols,'name 显示名称')).toHaveValue('Latest');
    await page.locator('#design-done').click();
    await apply(page);
    expect(state(cwd).projects.columns[1].label).toBe('Latest');
    expect(state(cwd).projects.columns[1].width).toBeUndefined();
    expect(openapi(cwd,'--check').status).toBe('clean');
    expect(errors).toEqual([]);
  });
});

test('Manifest-only saves keep the design draft separate and a newer single-page save prevents an overwrite',async ({page})=>{
  await workspace(async (studio,app,cwd)=>{
    cpSync(join(root,'docs/openapi-example'),cwd,{recursive:true});
    openapi(cwd,'--write');
    await page.goto(studio+'#batch');
    await page.locator('#batch-page').getByLabel('菜单名称').fill('项目入口');
    await page.locator('#batch-design').click();
    await field(page.locator('#design-columns'),'name 显示名称').fill('批次里的名称');
    await page.locator('#design-done').click();
    await page.locator('#batch-save').click();
    await expect(page.locator('#changes')).not.toContainText('projects.js');
    await page.locator('#apply').click();
    await expect(page.locator('#diff')).not.toBeVisible();
    await expect(page.locator('#batch-state')).toHaveText('未保存');
    expect(state(cwd).projects.columns[1].label).toBe('Name');
    await page.locator('#batch-design').click();
    await expect(field(page.locator('#design-columns'),'name 显示名称')).toHaveValue('批次里的名称');
    await page.keyboard.press('Escape');
    await page.locator('#api-tab').click();
    await field(page.locator('#columns'),'name 显示名称').fill('单页里的名称');
    await apply(page);
    await page.locator('#batch-tab').click();
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('项目页面已改变');
    await expect(page.locator('#apply')).toBeDisabled();
    await page.keyboard.press('Escape');
    await tab(page.locator('#batch-page'),'放弃此页设计草稿');
    await page.locator('#review').click();
    await expect(page.locator('#summary')).toContainText('没有文件变更');
    expect(state(cwd).projects.columns[1].label).toBe('单页里的名称');
    expect(openapi(cwd,'--check').status).toBe('clean');
  });
});

test('clearing a required query cancels the old table and waits for valid filters',async ({page})=>{
  await workspace(async studio=>{
    await page.goto(studio);
    await page.evaluate(async ()=>{
      const {createTable}=await import('./netbaui-data.min.js');
      const {mountResource}=await import('./resource.js');
      const root=document.createElement('section');
      root.id='required-query';
      document.body.prepend(root);
      window.queries=[];
      mountResource(root,createTable,{columns:[{name:'q',label:'设备'}]},[{
        id:'list',kind:'list',label:'查询',fields:[{name:'q',label:'编号',kind:'string',place:'query',required:true,options:[]}],
        run:async ({query,signal})=>{
          window.queries.push({query,signal});
          return [query];
        }
      }],()=>true);
    });
    const root=page.locator('#required-query');
    const input=root.getByLabel('编号');
    for (const value of ['first','second']) {
      await expect(root).toContainText('请填写查询条件');
      await expect(root.locator('table')).toHaveCount(0);
      await input.fill(value);
      await input.press('Enter');
      await expect(root.locator('tbody')).toContainText(value);
      await expect(root.getByText('请填写查询条件')).not.toBeVisible();
      await root.getByRole('button',{name:'清空筛选'}).press('Enter');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('');
      await expect(root.locator('.nb-datatable, table')).toHaveCount(0);
    }
    expect(await page.evaluate(()=>window.queries.map(item=>item.query.q))).toEqual(['first','second']);
  });
});

test('API history groups typing, moves columns, restores operation selection and never writes a draft',async ({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await page.goto(studio);
    const panel=page.locator('#designer');
    const undo=page.locator('#api-undo'), redo=page.locator('#api-redo');
    const cols=panel.locator('#columns');
    await expect(page.locator('#preview')).toContainText('林沐');
    await expect(undo).toBeDisabled();
    const title=field(cols,'name 显示名称');
    const original=await title.inputValue();
    await title.pressSequentially('abc');
    const edited=await title.inputValue();
    expect(edited).toContain('abc');
    await undo.press('Enter');
    await expect(title).toHaveValue(original);
    await expect(redo).toBeFocused();
    await redo.press('Enter');
    await expect(title).toHaveValue(edited);
    const captions=cols.locator('.design-caption');
    const before=await captions.allTextContents();
    await captions.nth(2).dragTo(captions.first());
    await expect(captions).toHaveText([before[2],before[0],before[1],...before.slice(3)]);
    await undo.click();
    await expect(captions).toHaveText(before);
    await tab(panel,'操作按钮');
    const ops=panel.locator('#operations');
    const enabled=field(ops,'启用 addMember');
    await enabled.uncheck();
    await expect(redo).toBeDisabled();
    await undo.click();
    await expect(enabled).toBeChecked();
    await expect(page.locator('#preview').getByRole('button',{name:'新增',exact:false})).toBeVisible();
    await redo.click();
    await expect(enabled).not.toBeChecked();
    await page.locator('#mapping summary').click();
    const name=field(page.locator('#mapping'),'页面标题');
    const first=await name.inputValue();
    await name.fill('草稿');
    await undo.click();
    await expect(name).toBeVisible();
    await expect(name).toHaveValue(first);
    await expect(enabled).not.toBeChecked();
    expect(existsSync(join(cwd,'.netbaui/studio.json'))).toBe(false);
  });
});

test('Cancelled and destroyed forms ignore late results and deliver no completion callback',async ({page})=>{
  await workspace(async studio=>{
    await page.goto(studio);
    const count=await page.evaluate(async()=>{
      const {mountResource}=await import('./resource.js');
      const root=document.createElement('section');
      document.body.append(root);
      let count=0, finish;
      const view=mountResource(root,null,{},[{
        id:'create',kind:'create',label:'Add',fields:[],
        run:()=>new Promise(resolve=>{finish=resolve;}),
        onSuccess:()=>{count++;},
      }],()=>true);
      for (const stop of [()=>root.querySelector('dialog').close(),()=>view.destroy()]) {
        root.querySelector('button').click();
        root.querySelector('button[type=submit]').click();
        stop();
        finish({});
        await Promise.resolve();
      }
      return count;
    });
    expect(count).toBe(0);
  });
});
