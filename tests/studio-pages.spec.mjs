import { test, expect } from '@playwright/test';
import { workspace } from './studio-workspace.mjs';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test.use({ javaScriptEnabled:true });
test('compose, edit source and review a responsive static page without replacing local edits',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const file=join(cwd,'src/pages/about.html');
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(studio);
    const editor=page.locator('#pages-editor');
    const preview=page.locator('#page-preview');
    const button=name=>editor.getByRole('button',{name,exact:true});
    await page.locator('#edit-pages').click();
    await page.getByLabel('静态页标识').fill('about');
    await page.locator('#page-title').fill('About this site');
    await page.locator('#page-text').fill('First & second');
    await button('+ 卡片').dragTo(preview.locator('p'));
    await expect(preview.locator('article')).toHaveCount(1);
    await page.locator('#page-text').fill('Local preview');
    await button('下移').focus();
    await page.keyboard.press('Enter');
    await expect(preview.locator('article')).toBeFocused();
    await expect(preview.locator('p:first-child')).toHaveText('First & second');
    await button('撤销').click();
    await expect(preview.locator('article:first-child')).toHaveText('Local preview');
    await button('重做').click();
    await page.locator('#page-layout').selectOption('grid');
    await expect(preview).toHaveClass(/nb-grid-auto/);
    await button('手机宽度').click();
    expect(await page.locator('#page-paper').evaluate(el=>el.clientWidth)).toBeLessThan(400);
    const source=page.locator('#page-code');
    const html=await source.inputValue();
    expect(html).toContain('<p>First &amp; second</p>');
    await source.fill('<script>alert(1)</script>');
    await expect(button('审阅页面')).toBeDisabled();
    await expect(page.locator('#code-error')).toContainText('第 1 行');
    await expect(preview.locator('script')).toHaveCount(0);
    await source.fill(html+'\n<p>&lt;strong&gt;</p>');
    await expect(preview.locator('p').last()).toHaveText('<strong>');
    await page.setViewportSize({width:375,height:812});
    expect(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.setViewportSize({width:1280,height:900});
    await button('审阅页面').click();
    await expect(page.locator('#changes')).toContainText('about.html');
    expect(existsSync(file)).toBe(false);
    await page.locator('#apply').click();
    await expect(editor).not.toBeVisible();
    const generated=readFileSync(file,'utf8');
    expect(generated).toContain('nb-grid nb-grid-auto');
    expect(generated).toContain('First &amp; second');
    const result=await page.request.get(app+'about.html');
    expect(result.status()).toBe(200);
    expect(await result.text()).not.toContain('<script');
    await page.locator('#edit-pages').click();
    await page.locator('#page-choice').selectOption('about');
    await expect(source).toHaveValue(html+'\n<p>&lt;strong&gt;</p>');
    await page.locator('#page-text').fill('Changed');
    await button('审阅页面').click();
    await expect(page.locator('#apply')).toBeEnabled();
    appendFileSync(file,'<!-- handwritten -->');
    await page.locator('#apply').click();
    await expect(page.locator('#summary')).toContainText('变化');
    await page.locator('#diff .close').first().click();
    await button('审阅页面').click();
    await expect(page.locator('#summary')).toContainText('手工修改');
    await expect(page.locator('#apply')).toBeDisabled();
    expect(readFileSync(file,'utf8')).toEqual(generated+'<!-- handwritten -->');
    expect(errors).toEqual([]);
  });
});

test('the native generator rejects unsupported blocks and occupied paths',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await page.goto(studio);
    const token=await page.locator('[name=studio-token]').getAttribute('content');
    const post=(path,data)=>page.request.post(studio+path,{data,headers:{Origin:new URL(studio).origin,'X-Netba-Studio':token}});
    const {revision}=await (await post('state',{})).json();
    const plan=document=>post('plan',{revision,menu:false,attach:false,document});
    const source={slug:'welcome',title:'Welcome',grid:false,blocks:[{kind:'text',text:'Hello'}]};
    for (const invalid of [{slug:'../other'},{slug:'index'},{blocks:[{kind:'script',text:'Hello'}]},{blocks:[]}]) {
      expect((await plan({...source,...invalid})).status()).toBe(409);
    }
    const path=join(cwd,'src/pages/welcome.html');
    writeFileSync(path,'<p>Handwritten</p>');
    expect((await plan(source)).status()).toBe(409);
    expect(readFileSync(path,'utf8')).toEqual('<p>Handwritten</p>');
    expect((await page.request.get(app+'pages.js')).status()).toBe(404);
  });
});

test('project pages list live outputs under the configured base without replacing the current draft',async({page})=>{
  await workspace(async (studio,app,cwd)=>{
    const entry=join(cwd,'src/pages/guide.nbhtml');
    writeFileSync(entry,'---\nrender: ssg\n---\n<!doctype html><html lang="en"><head><title>Guide</title></head><body>Help</body></html>');
    await expect.poll(()=>existsSync(join(cwd,'dist/guide.html'))).toBe(true);
    await page.goto(studio);
    const field=page.locator('#columns').getByLabel('name 显示名称');
    await expect(page.locator('#preview')).toContainText('林沐');
    await field.fill('/draft');
    const browse=page.locator('#browse-pages');
    await browse.click();
    const catalog=page.getByRole('dialog',{name:'项目页面'});
    const filter=catalog.getByLabel('查找页面');
    await expect(filter).toBeFocused();
    await expect(catalog.getByRole('link')).toHaveCount(2);
    await expect(catalog).toContainText('src/pages/index.html');
    await filter.fill('ssg');
    await expect(catalog.locator('li')).toHaveCount(1);
    await expect(catalog).toContainText('SSG · 零 JS');
    await expect(catalog.getByRole('link')).toHaveAttribute('href',app+'guide.html');
    await page.keyboard.press('Escape');
    await expect(browse).toBeFocused();
    await expect(field).toHaveValue('/draft');
    writeFileSync(entry,'---\nrender: broken\n---\n');
    await expect(async()=>{
      await browse.click();
      await expect(page.locator('#catalog-total')).toContainText('2 / 2');
      const error=await page.locator('#catalog-error').textContent();
      await page.keyboard.press('Escape');
      expect(error).toContain('NB6001');
    }).toPass({timeout:5000});
    await expect(field).toHaveValue('/draft');
  });
});
