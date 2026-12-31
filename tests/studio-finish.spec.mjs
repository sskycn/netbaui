import {test,expect} from '@playwright/test';
import {join} from 'node:path';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {workspace,development} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
const minimal=run=>workspace(run,'minimal');
const path=cwd=>join(cwd,'src/pages/index.html');
const html=(body,css='')=>'<!doctype html><html lang="en"><head><title>Workbench</title><style>'+css+'</style></head><body>'+body+'</body></html>';
const submit=page=>page.locator('#actions .primary');
const property=async(page,name,value)=>{
  await page.locator('#inspect').getByLabel(name,{exact:true}).fill(value);
  await page.keyboard.press('Tab');
};

test('drafts survive another port and process with no browser storage',async({page,browser})=>minimal(async(studio,app,cwd)=>{
  const raw=readFileSync(path(cwd),'utf8');
  const draft=raw.replace('Start','Off origin');
  await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:null}));
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=split]').click();
  const saved=page.waitForResponse(r=>r.url().endsWith('/work/drafts') && r.request().postDataJSON().changes?.length);
  await page.locator('#code').fill(draft);
  expect((await saved).ok()).toBe(true);
  await page.close();
  await development(cwd,async other=>{
    expect(other).not.toBe(studio);
    const fresh=await browser.newPage();
    await fresh.goto(other+'workbench');
    await expect(fresh.locator('#code')).toHaveValue(draft);
    await fresh.close();
  });
  expect(readFileSync(path(cwd),'utf8')).toBe(raw);
  expect(readdirSync(join(cwd,'src'))).not.toContain('.netbaui');
  expect((await (await fetch(app+'index.html')).text())).not.toContain('Off origin');
}));

test('divergent windows retain versions and reconcile only overlapping draft regions',async({page,context})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<div>\r\n  First\r\n  Second\r\n  Third\r\n</div>');
  writeFileSync(path(cwd),raw);
  const other=await context.newPage();
  for(const p of [page,other]){
    await p.goto(studio+'workbench');
    await p.locator('[data-mode=code]').click();
    await expect(p.locator('#code')).toHaveValue(/First/);
  }
  await page.locator('#code').fill(raw.replaceAll('\r\n','\n').replace('First','My').replace('Third','My third'));
  await expect(other.locator('#conflict')).toContainText('另一个窗口');
  await other.locator('#code').fill(raw.replaceAll('\r\n','\n').replace('First','Your').replace('Second','Your second'));
  await expect(page.locator('#conflict')).toContainText('另一个窗口');
  await page.locator('#versions').click();
  await expect(page.locator('#content option').nth(1)).toBeAttached();
  await page.keyboard.press('Escape');
  await page.locator('#conflict button').click();
  await expect(page.locator('#content textarea')).toHaveCount(1);
  await page.getByText('使用对方',{exact:true}).click();
  const merged=page.waitForRequest(r=>r.url().endsWith('/work/drafts') && r.postDataJSON().changes?.some(x=>x.text?.includes('Your second')));
  await submit(page).click();
  expect((await merged).postDataJSON().changes[0].text).toBe(raw.replace('First','Your').replace('Second','Your second').replace('Third','My third'));
  await expect(page.locator('#code')).toHaveValue(/Your second/);
  expect(await page.locator('#code').inputValue()).toBe(raw.replace('First','Your').replace('Second','Your second').replace('Third','My third').replaceAll('\r\n','\n'));
  expect(readFileSync(path(cwd),'utf8')).toBe(raw);
  await other.close();
}));

test('track edits, four-sided spacing, themes, grouping and atomic undo preserve source',async({page})=>minimal(async(studio,app,cwd)=>{
  const source=html('<section class="grid"><p>A</p>\n  <p>B</p></section>',':root { --nb-radius-md: 1rem; }\n.grid { display:grid; grid-template-columns: 2fr   minmax(0, 1fr); padding: 1rem 5%; /* stay */ }');
  writeFileSync(path(cwd),source);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas'),code=page.locator('#code');
  await page.locator('#tree').getByText('section',{exact:true}).click();
  await page.getByText('精细布局',{exact:true}).click();
  await property(page,'第 1 列','3fr');
  await expect(code).toHaveValue(/3fr   minmax\(0, 1fr\)/);
  await property(page,'内边距上','2rem');
  await expect(code).toHaveValue(/padding: 1rem 5%; \/\* stay \*\/.*padding-top: 2rem/);
  await page.locator('#inspect').getByText('设计系统',{exact:true}).click();
  await property(page,'变量 圆角','1.5rem');
  await expect(code).toHaveValue(/--nb-radius-md: 1.5rem;/);
  await expect(page.locator('#inspect')).not.toHaveAttribute('inert','');
  await frame.locator('p').first().click();
  await frame.locator('p').last().click({modifiers:['Shift']});
  await page.locator('#inspect').getByText('组合',{exact:true}).click();
  await expect(frame.locator('section > div p')).toHaveCount(2);
  await page.locator('#inspect').getByText('解除组合',{exact:true}).click();
  await expect(code).toHaveValue(/<section class="grid"><p>A<\/p>\n  <p>B<\/p><\/section>/);
  await page.locator('#undo').click();
  await expect(frame.locator('section > div p')).toHaveCount(2);
}));


test('nested and disjoint folds survive reopening and map projected columns',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('\n<main>\n  <article>\n    nested\n  </article>\n</main>\n<footer>\n  end\n</footer>\n<aside>after</aside>');
  writeFileSync(path(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=code]').click();
  const gutter=page.locator('#numbers'),projection=page.locator('.projection');
  for(const line of [3,2,7])await gutter.getByLabel('折叠第 '+line+' 行').click();
  await expect(projection).not.toHaveValue(/nested|end/);
  await page.reload();
  await gutter.getByLabel('展开第 2 行').click();
  await expect(gutter.getByLabel('展开第 3 行')).toBeVisible();
  await projection.evaluate(el=>{el.focus();const i=el.value.indexOf('after');el.setSelectionRange(i,i+5);});
  await page.keyboard.press('Enter');
  await expect(page.locator('#cursor')).toContainText('行 10');
  const code=page.locator('#code');
  expect(await code.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd))).toBe('after');
  await expect(code).toHaveValue(raw);
}));

test('typed parameters and named slot overrides round trip through preview and detach',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<article><h2>Home</h2><b>12</b><p>Info</p></article>');
  writeFileSync(path(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('#tree').getByText('article',{exact:true}).click();
  await page.locator('#inspect').getByText('提取组件').click();
  await page.getByLabel('文本参数 2').fill('price');
  await page.getByLabel('参数类型 2').selectOption('number');
  await page.getByLabel('文本参数 3').fill('foot');
  await page.getByLabel('参数类型 3').selectOption('slot');
  await submit(page).click();
  await page.locator('#inspect').getByText('编辑实例').click();
  await page.locator('#content').getByLabel('label',{exact:true}).fill('Fresh & bright');
  await page.getByLabel('price').fill('45');
  await page.getByLabel('插槽 foot').fill('More');
  await submit(page).click();
  await expect(page.locator('#code')).toHaveValue(/price="45"><nb-slot name="foot">More/);
  await page.locator('[data-mode=preview]').click();
  const frame=page.frameLocator('#runtime iframe');
  await expect(frame.locator('article h2')).toHaveText('Fresh & bright');
  await expect(frame.locator('article b')).toHaveText('45');
  await expect(frame.locator('article p')).toHaveText('More');
  await page.locator('[data-mode=design]').click();
  await page.locator('#tree').getByRole('button',{name:/nb-use/}).click();
  await page.locator('#inspect').getByText('解除关联').click();
  await submit(page).click();
  await expect(page.locator('#code')).toHaveValue(html('<article><h2>Fresh &amp; bright</h2><b>45</b><p>More</p></article>'));
  await page.locator('#undo').click();
  await expect(page.locator('#code')).toHaveValue(/<nb-use/);
  expect(readFileSync(path(cwd),'utf8')).toBe(raw);
}));

test('project diagnostics locate unsaved elements and measure staged output',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<main><h1>Home</h1></main>');
  writeFileSync(path(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=split]').click();
  const code=page.locator('#code');
  await code.fill(html('<main>\n<p id="same">First</p>\n<p id="same">Second</p><label for="gone">X</label></main>'));
  await page.locator('#diagnose').click();
  const log=page.locator('#log');
  await expect(log).toContainText('未找到引用');
  await log.locator('div').filter({hasText:'重复 ID'}).getByRole('button').first().click();
  await expect(page.frameLocator('#canvas').locator('[data-selected]')).toHaveText('Second');
  await expect(page.locator('#cursor')).toContainText('行 3');
  await code.fill(raw.replace('Home','New home'));
  await page.locator('#diagnose').click();
  await expect(log).toContainText('诊断完成');
  await expect(log).toContainText('JS 0 B');
  expect(readFileSync(path(cwd),'utf8')).toBe(raw);
}));

test('batch imports, duplicates, cropped responsive images and AVIF preserve originals',async({page,browserName})=>minimal(async(studio,app,cwd)=>{
  await page.goto(studio+'workbench');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="128" height="64"><rect width="128" height="64" fill="red"/></svg>';
  await page.locator('[data-pane=assets]').click();
  await page.locator('#items input[type=file]').setInputFiles(['rose','red'].map(s=>({name:s+'.svg',mimeType:'image/svg+xml',buffer:Buffer.from(svg)})));
  await submit(page).click();
  const card=page.locator('.asset[data-entry$="/red.svg"]');
  await expect(card).toContainText('重复 1');
  const entry=await card.getAttribute('data-entry');
  const source=join(cwd,'src',entry);
  for(const format of ['webp','avif']){
    const supported=await page.evaluate(format=>document.createElement('canvas').toDataURL('image/'+format).startsWith('data:image/'+format),format);
    if(!supported && !(format==='avif' && browserName==='chromium'))continue;
    await card.getByText('裁剪压缩').click();
    await page.getByLabel('格式',{exact:true}).selectOption(format);
    await page.getByLabel('输出宽度').fill('32,64');
    await page.getByLabel('裁剪宽度').fill('96');
    await submit(page).click();
    await expect(page.locator('#modal h2')).toHaveText('审阅变更');
    await expect(page.locator('#content')).toContainText('red-64w.'+format);
    await submit(page).click();
    await expect(card.getByText('响应式 '+format)).toBeVisible();
    const bytes=readFileSync(source.replace('.svg','-32w.'+format));
    expect(bytes.subarray(0,12).toString('ascii')).toContain(format==='avif'?'ftypavif':'WEBP');
    await page.locator('#root').click();
    await card.getByText('响应式 '+format).click();
    await expect(page.locator('#code')).toHaveValue(new RegExp('srcset="[^"]+32w.'+format+' 32w, [^"]+64w.'+format+' 64w"'));
  }
  expect(readFileSync(source,'utf8')).toBe(svg);
}));

test('dragging a single side and editing a repeated track keep unrelated units and declarations',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<section class="grid"><p>Item</p></section>', '.grid { display: grid; grid-template-columns: repeat(3, 1fr); padding: 1rem 5%; gap: 4px 1em; }');
  writeFileSync(path(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('#tree').getByText('section',{exact:true}).click();
  await page.getByText('精细布局',{exact:true}).click();
  await property(page,'第 2 列','2fr');
  const code=page.locator('#code');
  await expect(code).toHaveValue(/grid-template-columns: 1fr 2fr 1fr;/);
  await page.getByLabel('拖动内边距',{exact:true}).selectOption('padding-left');
  const handle=page.locator('[data-handle=padding]');
  await handle.scrollIntoViewIfNeeded();
  const rect=await handle.boundingBox();
  await page.mouse.move(rect.x+4,rect.y+5);
  await page.mouse.down();
  await page.mouse.move(rect.x+24,rect.y+5,{steps:5});
  await expect(page.locator('.measure')).toContainText('padding-left');
  await page.mouse.up();
  await expect(code).toHaveValue(/padding: 1rem 5%; gap: 4px 1em;[^}]*padding-left: [\d.]+%/);
  await property(page,'列间距','2em');
  await expect(code).toHaveValue(/column-gap: 2em/);
  await page.getByLabel('居中对齐',{exact:true}).click();
  await expect(code).toHaveValue(/justify-content: center; align-items: center/);
}));

test('incremental title, style and text edits rebase UTF-8 ranges and fall back on markup',async({page})=>minimal(async(studio,app,cwd)=>{
  const body='<section><p class="note" title = \'旧\'>Alpha</p><p title="Next">Beta</p></section>';
  const raw='\uFEFF'+html(body,'.note { /* 保留 */ margin: 1rem; }').replace('<body>','<body>\r\n<!-- keep -->\r\n');
  writeFileSync(path(cwd),raw);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas'),first=frame.locator('p').first(),last=frame.locator('p').last();
  await first.click();
  let scans=0,styles=0;
  page.on('request',r=>{
    if(r.url().endsWith('/work/scan'))scans++;
    if(r.url().endsWith('/work/css'))styles++;
  });
  await property(page,'标题','山间 🚃');
  await expect(first).toHaveAttribute('title','山间 🚃');
  await property(page,'外边距','2.75rem');
  await expect(first).toHaveCSS('margin-left','44px');
  expect(styles).toBe(1);
  const grip=await page.locator('[data-handle=width]').elementHandle();
  const row=await page.locator('#tree button.active').elementHandle();
  const sheet=await frame.locator('head style').first().elementHandle();
  await property(page,'外边距','2.25rem');
  await expect(first).toHaveCSS('margin-left','36px');
  await expect(page.locator('#inspect').getByLabel('外边距',{exact:true})).toHaveValue('2.25rem');
  expect(styles).toBe(1);
  expect(await grip.evaluate(el=>el.isConnected)).toBe(true);
  expect(await row.evaluate(el=>el.isConnected)).toBe(true);
  expect(await sheet.evaluate(el=>el.isConnected && el.textContent.includes('2.25rem'))).toBe(true);
  await property(page,'无障碍名称','一');
  await expect(first).toHaveAttribute('aria-label','一');
  await property(page,'文本','春季');
  await expect(first).toHaveText('春季');
  await last.click();
  await property(page,'标题','After');
  await expect(last).toHaveAttribute('title','After');
  expect(scans).toBe(0);
  await property(page,'文本','B & C');
  await expect(last).toHaveText('B & C');
  expect(scans).toBeGreaterThan(0);
  await page.locator('#save').click();
  await submit(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(path(cwd),'utf8')).toBe(raw.replace('<p class','<p aria-label="一" class')
    .replace("'旧'","'山间 🚃'").replace('1rem','2.25rem').replace('Alpha','春季').replace('Next','After').replace('Beta','B &amp; C'));
}));
