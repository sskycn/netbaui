import {test,expect} from '@playwright/test';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {workspace} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
const field=(page,label)=>page.getByLabel(label,{exact:true});
const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();

async function open(page,studio){
  await page.goto(studio+'workbench');
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await click(page,'业务模块');
  await expect(field(page,'模块标识')).toBeVisible();
}
async function commit(page){
  await expect(page.locator('#actions .primary')).toHaveText('确认写入并构建');
  await page.locator('#actions .primary').click();
  await expect(page.locator('#log')).toContainText('构建完成');
}

test('module template, copy, dependency review and cross-project import stay source based',async({page})=>{
  test.setTimeout(60000);
  let content;
  await workspace(async(studio,app,cwd)=>{
    await open(page,studio);
    await field(page,'模块标识').fill('vendors');
    await field(page,'模块名称').fill('供应商');
    await field(page,'列表接口').fill('/api/suppliers');
    await field(page,'数组路径').fill('data.items');
    await click(page,'生成模块并审阅');
    await commit(page);
    const read=file=>readFileSync(join(cwd,'src',file),'utf8');
    const list=()=>JSON.parse(read('modules.json')).modules;
    expect(list().length).toBe(1);
    expect(read(list()[0].entry+'.data.js')).toContain('/api/suppliers');
    await open(page,studio);
    await field(page,'业务模块').selectOption('vendors');
    const download=page.waitForEvent('download');
    await click(page,'导出模块模板');
    content=readFileSync(await (await download).path());
    expect(JSON.parse(content).files.length).toBe(2);
    await field(page,'另存为模块').fill('regional');
    await click(page,'复制并审阅');
    await commit(page);
    expect(list().map(m=>m.id)).toEqual(['regional','vendors']);
    expect(read('pages/regional/index.html.data.js')).toBe(read('pages/vendors/index.html.data.js'));
    await open(page,studio);
    await field(page,'业务模块').selectOption('vendors');
    await field(page,'前置模块').fill('vendors');
    await click(page,'审阅模块配置');
    await expect(page.locator('#content [role=alert]')).toContainText('循环依赖');
    expect(list()[1].depends).toEqual([]);
  },'minimal');
  await workspace(async(studio,app,cwd)=>{
    await open(page,studio);
    await page.getByText('导入或升级',{exact:true}).click();
    await field(page,'模块文件包').setInputFiles({name:'vendors.module.json',mimeType:'application/json',buffer:content});
    await click(page,'检查模块包');
    await commit(page);
    expect(existsSync(join(cwd,'src/pages/vendors/index.html'))).toBe(true);
    expect(existsSync(join(cwd,'dist/modules.json'))).toBe(false);
  },'minimal');
});
