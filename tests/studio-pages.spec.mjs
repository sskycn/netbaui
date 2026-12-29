import { test, expect } from '@playwright/test';
import { studioHeaders, workspace } from './studio-workspace.mjs';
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

test('every palette block round-trips through source, Rust generation and reopening',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    await page.goto(studio);
    await page.locator('#edit-pages').click();
    await page.getByLabel('静态页标识').fill('palette');
    const buttons=page.locator('#page-palette button');
    await expect(buttons).toHaveCount(8);
    for(const button of await buttons.all()){
      await button.click();
      const text='海 🌿 & "A" <tag> ';
      await page.locator('#page-text').fill(text+((await button.textContent()).includes('代码')?'{{nb:value}}':'{value}'));
    }
    const source=page.locator('#page-code');
    const html=await source.inputValue();
    expect(html).toContain('<code>海 🌿 &amp; &quot;A&quot; &lt;tag&gt; &#123;&#123;nb:value&#125;&#125;</code>');
    const final=html+'\n<blockquote>'+'🌿'.repeat(500)+'</blockquote>';
    await source.fill('<p>&#123;&#123;nb:value&#125;&#125;</p>');
    await expect(page.locator('#code-error')).toContainText('代码');
    await source.fill(final);
    await expect(page.locator('#code-error')).toBeEmpty();
    await page.locator('#page-review').click();
    await page.locator('#apply').click();
    const file=join(cwd,'src/pages/palette.html');
    await expect.poll(()=>existsSync(file)).toBe(true);
    expect(readFileSync(file,'utf8')).toContain(final.split('\n').map(line=>'      '+line).join('\n'));
    await page.locator('#edit-pages').click();
    await page.locator('#page-choice').selectOption('palette');
    await expect(source).toHaveValue(final);
    expect(await (await page.request.get(app+'palette.html')).text()).not.toContain('<script');
  });
});

test('the native generator rejects unsupported blocks and occupied paths',async({request})=>{
  await workspace(async(studio,app,cwd)=>{
    const headers=await studioHeaders(studio);
    const post=(path,data)=>request.post(studio+path,{data,headers});
    const state=await post('state',{});
    expect(state.status()).toBe(200);
    const {revision}=await state.json();
    const plan=document=>post('plan',{revision,menu:false,attach:false,document});
    const source={slug:'welcome',title:'Welcome',grid:false,blocks:[{kind:'text',text:'Hello'}]};
    for (const invalid of [{slug:'../other'},{slug:'index'},{blocks:[{kind:'script',text:'Hello'}]},{blocks:[]}]) {
      const failed=await plan({...source,...invalid});
      expect(failed.status()).toBe(409);
      const {error,diagnostic}=await failed.json();
      expect(diagnostic).toMatchObject({severity:'error',message:error,code:expect.stringMatching(/^NB\d{4}$/)});
    }
    const path=join(cwd,'src/pages/welcome.html');
    writeFileSync(path,'<p>Handwritten</p>');
    expect((await plan(source)).status()).toBe(409);
    expect(readFileSync(path,'utf8')).toEqual('<p>Handwritten</p>');
    expect((await request.get(app+'pages.js')).status()).toBe(404);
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
    const state=await page.request.post(studio+'state',{headers:await studioHeaders(studio),data:{}});
    const {error,diagnostic}=await state.json();
    expect(diagnostic).toMatchObject({code:'NB6001',file:'pages/guide.nbhtml',severity:'error',message:error});
    expect(error).toContain([diagnostic.file,diagnostic.line,diagnostic.column].join(':'));
    await expect(field).toHaveValue('/draft');
  });
});

test('handwritten page patches preserve unknown bytes, reject stale reviews and avoid managed files',async({request})=>{
  await workspace(async(studio,app,cwd)=>{
    const headers=await studioHeaders(studio);
    const post=(path,data)=>request.post(studio+path,{headers,data});
    const entry='pages/custom.html';
    const file=join(cwd,'src',entry);
    const text='\ufeff<!doctype html>\r\n<html><head><title>笔记</title></head><body>\n<!-- 🧭 &amp; -->\r\n'+
      '<custom-panel data-x=\'a &amp; b\'><p>Keep &amp; edit</p></custom-panel>\r\n'+
      '<script>const tag="<p>opaque</p>"</script><style>p { color: red }</style></body></html>\r\n';
    writeFileSync(file,text);
    const open=async()=> (await post('source',{entry})).json();
    const {revision,digest,blocks,text:raw}=await open();
    expect(raw).toBe(text);
    expect(blocks.filter(b=>b.tag==='p').map(b=>b.text.value)).toEqual(['Keep & edit']);
    const review=text=>post('source/plan',{entry,revision,digest,text});
    expect((await (await review(text)).json()).changes).toEqual([]);
    expect((await review('  ')).status()).toBe(409);
    expect((await review('<nb-button variant="unknown">Oops</nb-button>')).status()).toBe(409);
    expect((await post('source',{entry:'pages/../pages/index.html'})).status()).toBe(409);
    expect((await post('source',{entry:'scripts/api.js'})).status()).toBe(409);
    const next=text.replace('Keep &amp; edit','更改');
    const plan=await (await review(next)).json();
    expect(plan.changes.map(c=>c.file)).toEqual(['src/'+entry]);
    appendFileSync(file,'<!--external-->');
    expect((await post('apply',{id:plan.id})).status()).toBe(409);
    expect((await review(next)).status()).toBe(409);
    expect(readFileSync(file,'utf8')).toBe(text+'<!--external-->');
    const state=await (await post('state',{})).json();
    const create=await (await post('plan',{revision:state.revision,menu:false,attach:false,
      document:{slug:'owned',title:'Title',grid:false,blocks:[{kind:'text',text:'Hello'}]}})).json();
    expect((await post('apply',{id:create.id})).ok()).toBe(true);
    expect((await post('source',{entry:'pages/owned.html'})).status()).toBe(409);
    expect((await request.get(app+'source.js')).status()).toBe(404);
  },'minimal');
});

test('source editing preserves custom bytes while adding a working click event and a component',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const entry=join(cwd,'src/pages/custom.html');
    const original='\ufeff<!doctype html>\r\n<html lang="zh"><head><title>测试</title></head><body>\n'+
      '<!-- 🧭 keep -->\r\n<unknown-box data-v=\'&amp;\'><p>Before</p></unknown-box><img alt="Map">\r\n'+
      '<nb-button data-test="abc" variant=\'ghost\'>Show &amp; edit</nb-button>\n'+
      '<nb-dialog id="info" title="详情"><nb-button close>Dismiss</nb-button></nb-dialog>\r\n'+
      '<script>window.wasExecuted = "<p>opaque</p>";</script>\r\n</body></html>\r\n';
    writeFileSync(entry,original);
    await expect.poll(()=>existsSync(join(cwd,'dist/custom.html'))).toBe(true);
    await page.goto(studio);
    await page.locator('#browse-pages').click();
    await page.locator('#catalog-results li').filter({hasText:'custom.html'}).getByText('编辑源码').click();
    const editor=page.locator('#source-editor');
    const code=editor.getByLabel('页面源码');
    const button=editor.locator('#source-blocks button').filter({hasText:'Show & edit'});
    await expect(editor).toBeVisible();
    await expect(editor.locator('#source-blocks')).not.toContainText('opaque');
    await code.fill((await code.inputValue()).replace('Before','After'));
    await editor.locator('#source-blocks button').filter({hasText:'img'}).click();
    await editor.getByLabel('图片替代文本').fill('');
    await button.click();
    await editor.getByLabel('元素文本').fill('打开 & 查看');
    await editor.getByLabel('样式变体').selectOption('primary');
    await editor.getByLabel('点击事件').selectOption('#info');
    await editor.getByText('撤销',{exact:true}).click();
    await expect(code).not.toHaveValue(/open="info"/);
    await editor.getByText('重做',{exact:true}).click();
    await expect(code).toHaveValue(/open="info"/);
    await editor.getByLabel('插入组件').selectOption('nb-badge');
    await editor.getByText('追加到正文').click();
    expect(await page.evaluate(()=>window.wasExecuted)).toBeUndefined();
    await editor.getByText('审阅源码').click();
    await expect(page.locator('#summary')).toContainText('仅修改当前页面');
    expect(readFileSync(entry,'utf8')).toBe(original);
    await page.locator('#apply').click();
    await expect(editor).not.toBeVisible();
    expect(readFileSync(entry,'utf8')).toBe(original.replace('Before','After').replace('alt="Map"','alt=""')
      .replace('<nb-button data','<nb-button open="info" data')
      .replace("variant='ghost'",'variant="primary"').replace('Show &amp; edit','打开 &amp; 查看')
      .replace('</body>','<nb-badge variant="info">徽标</nb-badge>\r\n</body>'));
    expect(readFileSync(join(cwd,'dist/custom.html'),'utf8').startsWith('\ufeff')).toBe(true);
    await page.goto(app+'custom.html');
    await page.getByRole('button',{name:'打开 & 查看'}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByText('Dismiss').click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  },'minimal');
});

test('nbhtml outlines leave front matter, conditional bodies and bindings opaque',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const path=join(cwd,'src/pages/guide.nbhtml');
    const source=['---','render: ssr','title: "View"','---','<!doctype html><html lang="en">',
      '<head><meta charset="utf-8"><title>Page</title></head>','<body>',
      '@if (Model.ready) {','<p title="@Model.tip">@Model.value</p>','}',
      '<p class=\'manual\'>Change me</p>','</body></html>',''].join('\r\n');
    writeFileSync(path,source);
    await expect.poll(()=>existsSync(join(cwd,'dist/guide.html'))).toBe(true);
    await page.goto(studio);
    await page.locator('#browse-pages').click();
    await page.locator('#catalog-results li').filter({hasText:'guide.nbhtml'}).getByText('编辑源码').click();
    await expect(page.locator('#source-code')).toHaveValue(source.replaceAll('\r\n','\n'));
    await expect(page.locator('#source-blocks')).not.toContainText('@Model');
    await page.locator('#source-blocks button').filter({hasText:'Change me'}).click();
    await page.locator('#source-editor').getByLabel('元素文本').fill('Hello');
    await page.locator('#source-review').click();
    await page.locator('#apply').click();
    await expect(page.locator('#source-editor')).not.toBeVisible();
    expect(readFileSync(path,'utf8')).toBe(source.replace('Change me','Hello'));
  },'minimal',{},['--manifest']);
});

test('source sorting respects literal siblings and a failed review selects the reported line',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const file=join(cwd,'src/pages/cards.html');
    const a="<p data-p='🐦'>First</p>", b='<nb-tag>Second</nb-tag>';
    const source='<!doctype html>\r\n<html><body>\r\n'+a+'\r\n  '+b+'\n<!-- keep -->\n<p>Last</p></body></html>';
    writeFileSync(file,source);
    await expect.poll(()=>existsSync(join(cwd,'dist/cards.html'))).toBe(true);
    await page.goto(studio);
    await page.locator('#browse-pages').click();
    await page.locator('#catalog-results li').filter({hasText:'cards.html'}).getByText('编辑源码').click();
    const code=page.locator('#source-code');
    const row=text=>page.locator('#source-blocks button').filter({hasText:text});
    await row('First').click();
    await expect(page.locator('#source-up')).toBeDisabled();
    await page.locator('#source-down').press('Enter');
    await expect(row('First')).toBeFocused();
    await expect(page.locator('#source-down')).toBeDisabled();
    const moved=source.replace(a+'\r\n  '+b,b+'\r\n  '+a);
    await expect(code).toHaveValue(moved.replaceAll('\r\n','\n'));
    // A single jump to the adjacent button can skip dragstart in Firefox.
    const from=await row('Second').boundingBox(), to=await row('First').boundingBox();
    await page.mouse.move(from.x+18,from.y+15);
    await page.mouse.down();
    await page.mouse.move(to.x+24,to.y+19,{steps:8});
    await page.mouse.up();
    await expect(code).toHaveValue(source.replaceAll('\r\n','\n'));
    await page.locator('#source-undo').click();
    await expect(code).toHaveValue(moved.replaceAll('\r\n','\n'));
    await code.fill((await code.inputValue()).replace('<nb-tag>','<nb-tag variant="bad">'));
    await page.locator('#source-review').click();
    await page.getByRole('button',{name:'定位到第 3 行'}).click();
    await expect(code).toBeFocused();
    expect(await code.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe('<nb-tag variant="bad">Second</nb-tag>');
    expect(readFileSync(file,'utf8')).toBe(source);
    await code.fill((await code.inputValue()).replace(' variant="bad"',''));
    await page.locator('#source-review').click();
    await page.locator('#apply').click();
    await expect(page.locator('#source-editor')).not.toBeVisible();
    expect(readFileSync(file,'utf8')).toBe(moved);
  },'minimal');
});

test('inserting a child component respects container boundaries and keeps custom children byte for byte',async({page})=>{
  await workspace(async(studio,app,cwd)=>{
    const file=join(cwd,'src/pages/nested.html');
    const before='\ufeff<!doctype html>\r\n<html lang="zh"><head><title>Nested</title></head><body>\n'+
      '<nb-card title=\'状态\' data-manual="custom"><!-- 🛠 -->\r\n<p>Existing &amp; unchanged</p>\n</nb-card>'+
      '<script>window.marker="</nb-card>"</script>\n</body></html>';
    writeFileSync(file,before);
    await expect.poll(()=>existsSync(join(cwd,'dist/nested.html'))).toBe(true);
    await page.goto(studio);
    await page.locator('#browse-pages').click();
    await page.locator('#catalog-results li').filter({hasText:'nested.html'}).getByText('编辑源码').click();
    const editor=page.locator('#source-editor');
    await editor.locator('#source-blocks button').filter({hasText:'Existing'}).click();
    await expect(editor.locator('#source-child')).toBeDisabled();
    await editor.locator('#source-blocks button').filter({hasText:'nb-card'}).click();
    await editor.getByLabel('组件标题').fill('用户偏好');
    await editor.getByLabel('插入组件').selectOption('nb-switch');
    await editor.locator('#source-child').press('Enter');
    await editor.getByLabel('字段标签').fill('接受通知');
    await editor.getByLabel('帮助文字').fill('更新 & 消息');
    await editor.getByLabel('默认选中').check();
    await editor.getByLabel('必填字段').check();
    await editor.locator('#source-undo').click();
    await expect(editor.getByLabel('必填字段')).not.toBeChecked();
    await editor.locator('#source-redo').click();
    await expect(editor.getByLabel('必填字段')).toBeChecked();
    await editor.locator('#source-review').click();
    await page.locator('#apply').click();
    await expect(editor).not.toBeVisible();
    expect(readFileSync(file,'utf8')).toBe(before.replace("title='状态'",'title="用户偏好"')
      .replace('</nb-card>','<nb-switch help="更新 &amp; 消息" checked required label="接受通知"></nb-switch>\r\n</nb-card>'));
    await page.goto(app+'nested.html');
    const toggle=page.locator('.nb-card').getByRole('switch',{name:'接受通知'});
    await expect(toggle).toBeChecked();
    await expect(toggle).toHaveAccessibleDescription('更新 & 消息');
    await toggle.press('Space');
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveJSProperty('required',true);
    expect(await page.evaluate(()=>window.marker)).toBe('</nb-card>');
  },'minimal');
});
