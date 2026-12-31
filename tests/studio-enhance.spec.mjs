import {test,expect} from '@playwright/test';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {workspace,studioHeaders} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
const minimal=run=>workspace(run,'minimal');
const entry=cwd=>join(cwd,'src/pages/index.html');
const documentText=(body,head='')=>'<!doctype html><html><head><title>Test</title>'+head+'</head><body>'+body+'</body></html>';
const dialog=page=>page.locator('#actions .primary');

test('an aborted version write retains the last durable draft across tabs',async({page,context})=>minimal(async(studio,app,cwd)=>{
  const original=readFileSync(entry(cwd),'utf8');
  const expected=original.replace('Start','Durable');
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=code]').click();
  const code=page.locator('#code');
  await code.fill(expected);
  await page.locator('#versions').click();
  await expect(page.locator('#content')).toContainText('Durable');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='versions')throw new DOMException('full','QuotaExceededError');
      return put.apply(this,args);
    };
    // Reject writes in the page itself, including visibilitychange/pagehide
    // retries during teardown. Keep the read side available for recovery.
    const send=window.fetch;
    window.fetch=(url,options)=>{
      if(url==='/work/drafts' && JSON.parse(options.body).changes?.length){
        return Promise.reject(new TypeError('Project draft write unavailable'));
      }
      return send.call(window,url,options);
    };
  });
  await code.fill(original.replace('Start','Undurable'));
  await expect(page.locator('#log')).toContainText('项目草稿存储失败 · Project draft write unavailable');
  await expect(page.locator('#log')).toContainText('草稿存储失败，已保留最近成功版本');
  await expect(code).toHaveValue(/Undurable/);
  const reopened=await context.newPage();
  await page.close();
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  const read=async body=>(await fetch(studio+'work/drafts',{headers,method:'POST',body:JSON.stringify(body)})).json();
  const active=(await read({})).records.filter(v=>v.active);
  expect(active).toHaveLength(1);
  const [{key,version}]=active;
  expect((await read({key,version})).text).toBe(expected);
  await reopened.goto(studio+'workbench');
  await expect(reopened.locator('#code')).toHaveValue(expected);
  expect(readFileSync(entry(cwd),'utf8')).toBe(original);
  await reopened.close();
}));

test('structured copy updates ID references and ignores lookalikes in comments',async({page})=>minimal(async(studio,app,cwd)=>{
  const body=`<!-- id="form-2" --><section id='form'><label id="caption" for='name'>Name</label><input id=name aria-labelledby="caption other"><a href="#name">link</a></section><p id="other">Help</p>`;
  const raw=documentText(body);
  writeFileSync(entry(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('#tree').getByText('section#form',{exact:true}).click();
  const inspect=page.locator('#inspect');
  await inspect.getByText('复制',{exact:true}).click();
  await page.locator('#root').click();
  await page.keyboard.press('Control+v');
  const code=page.locator('#code');
  await expect(code).toHaveValue(/id='form-2'/);
  const source=await code.inputValue();
  for(const part of [body,`for='name-2'`,'aria-labelledby="caption-2 other"','href="#name-2"'])expect(source).toContain(part);
  await page.locator('#undo').click();
  await expect(code).toHaveValue(raw);
  await page.locator('#redo').click();
  await expect(code).toHaveValue(source);
}));

test('external CSS edits preserve trivia and undo together with the page',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=join(cwd,'src/card.css');
  const css='/* 注 */\r\n@media (max-width: 710px) {\r\n  .tile:hover {\r\n    color: /* keep */ red !important;\r\n  }\r\n}';
  writeFileSync(file,css);
  writeFileSync(entry(cwd),documentText('<p class="tile">A</p><p>B</p>','<link rel="stylesheet" href="../card.css">'));
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await frame.locator('.tile').click();
  const view=page.locator('#inspect');
  await view.getByLabel('生效范围').selectOption('710');
  await view.getByLabel('样式状态').selectOption(':hover');
  const color=view.getByLabel('文字颜色',{exact:true});
  await expect(color).toHaveValue('red');
  await color.fill('blue');
  await page.keyboard.press('Tab');
  await expect(color).toHaveValue('blue');
  await page.locator('#undo').click();
  await expect(color).toHaveValue('red');
  await page.locator('#redo').click();
  await expect(color).toHaveValue('blue');
  await page.locator('#save').click();
  await dialog(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(file,'utf8')).toBe(css.replace('red','blue'));
  await view.getByLabel('生效范围').selectOption('');
  await view.getByLabel('样式状态').selectOption('');
  await frame.locator('p').last().click({modifiers:['Shift']});
  await expect(view).toContainText('批量调整 2');
  const handle=page.locator('[data-handle=padding]');
  await handle.hover();
  const rect=await handle.boundingBox();
  await page.mouse.move(rect.x+4,rect.y+5);
  await page.mouse.down();
  await page.mouse.move(rect.x+30,rect.y+5,{steps:4});
  await page.mouse.up();
  await expect(frame.locator('.page-group-1')).toHaveCount(2);
  await expect(page.locator('#code')).toHaveValue(/padding: \d+px/);
}));

test('preview runs a generated controller from an unsaved page in a separate build',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=entry(cwd);
  const base=documentText('<h1>Alpha</h1>');
  writeFileSync(file,base);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await expect(frame.locator('h1')).toBeVisible();
  await page.locator('#items').getByRole('button',{name:'分页',exact:true}).click();
  await expect(frame.locator('nav')).toHaveCount(1);
  await expect(page.locator('#code')).toHaveValue(/control.destroy/);
  await page.locator('[data-mode=preview]').click();
  const runtime=page.frameLocator('#runtime iframe');
  await expect(runtime.locator('nav button').first()).toBeVisible();
  await runtime.locator('nav button').filter({hasText:/^2$/}).click();
  await expect(runtime.locator('nav [aria-current=page]')).toHaveText('2');
  await page.locator('#devices-preview').click();
  await expect(page.locator('#runtime iframe')).toHaveCount(3);
  expect(readFileSync(file,'utf8')).toBe(base);
  await page.locator('[data-mode=design]').click();
  await page.locator('#tree').getByText('nav#example-pagination',{exact:true}).click();
  await page.locator('#inspect').getByText('删除',{exact:true}).click();
  await expect(page.locator('#code')).not.toHaveValue(/createPagination|example-pagination/);
}));

test('large outline is windowed and text edits reuse unchanged design elements',async({page})=>minimal(async(studio,app,cwd)=>{
  const base=documentText(Array.from({length:1200},(_,i)=>'<p>Text '+i+'</p>').join(''));
  writeFileSync(entry(cwd),base);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await expect(frame.locator('p')).toHaveCount(1200);
  await page.locator('[data-pane=tree]').click();
  expect(await page.locator('#tree button').count()).toBeLessThan(100);
  await page.locator('#tree').evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(page.locator('#tree')).toContainText('Text 1199');
  await page.locator('[data-mode=split]').click();
  await expect(page.locator('#tree')).toContainText('Text 1199');
  await frame.locator('p').first().evaluate(el=>el.dataset.reused='yes');
  await page.locator('#code').fill(base.replace('Text 999','Updated'));
  await expect(frame.locator('p').nth(999)).toHaveText('Updated');
  await expect(frame.locator('p').first()).toHaveAttribute('data-reused','yes');
}));


test('an extracted component can be undone and previewed with an imported asset',async({page})=>minimal(async(studio,app,cwd)=>{
  const original=documentText('<article><h2>Waterfall</h2><p>North</p></article>');
  writeFileSync(entry(cwd),original);
  await page.goto(studio+'workbench');
  await page.locator('#tree').getByText('article',{exact:true}).click();
  await page.locator('#inspect').getByText('提取组件').click();
  await dialog(page).click();
  await expect(page.locator('#code')).toHaveValue(/nb-use src="..\/components\/article.html" label="Waterfall"/);
  await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
  await page.locator('#undo').click();
  await expect(page.locator('#code')).toHaveValue(original);
  await expect(page.locator('#dirty')).toHaveText('已保存');
  await page.locator('#redo').click();
  await page.locator('[data-pane=assets]').click();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="42"><rect width="100" height="42" fill="red"/></svg>';
  await page.locator('#items input[type=file]').setInputFiles({name:'view.svg',mimeType:'image/svg+xml',buffer:Buffer.from(svg)});
  await dialog(page).click();
  const image=page.locator('.asset img');
  await expect(image).toHaveCount(1);
  await page.locator('#root').click();
  await page.locator('.asset button').first().click();
  await expect(page.frameLocator('#canvas').locator('img')).toHaveAttribute('src',/^data:image\/svg/);
  await page.locator('[data-mode=preview]').click();
  const frame=page.frameLocator('#runtime iframe');
  await expect(frame.locator('article h2')).toHaveText('Waterfall');
  await expect(frame.locator('img')).toHaveJSProperty('naturalWidth',100);
  expect(readFileSync(entry(cwd),'utf8')).toBe(original);
  await page.locator('#save').click();
  await dialog(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(join(cwd,'src/components/article.html'),'utf8')).toContain('<h2>{{nb:label}}</h2>');
}));

test('source projections, joint search history and temporary TypeScript builds preserve disk files',async({page})=>minimal(async(studio,app,cwd)=>{
  const source=documentText('<h1>Original</h1>\n<script type="module" src="../start.ts"></script>');
  const js='const label: string = "Original";\ndocument.querySelector("h1")!.textContent=label+"!";';
  const file=join(cwd,'src/start.ts');
  writeFileSync(entry(cwd),source);
  writeFileSync(file,js);
  await page.goto(studio+'workbench');
  await expect(page.frameLocator('#canvas').locator('h1')).toBeVisible();
  await page.locator('[data-mode=code]').click();
  const code=page.locator('#code');
  await expect(page.locator('#numbers')).toContainText('2');
  await expect(page.locator('#highlight .tag').first()).toBeAttached();
  await code.selectText();
  await page.locator('#fold').click();
  await expect(page.locator('#fold')).toHaveText('展开');
  await page.locator('#fold').click();
  await expect(code).toHaveValue(source);
  await page.locator('#find').click();
  await page.getByLabel('查找文本').fill('Original');
  await page.getByLabel('替换为').fill('Changed');
  await dialog(page).click();
  await expect(page.locator('#content')).toContainText('start.ts');
  await dialog(page).click();
  await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
  await page.locator('#undo').click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  await page.locator('#redo').click();
  await page.locator('[data-mode=preview]').click();
  await expect(page.frameLocator('#runtime iframe').locator('h1')).toHaveText('Changed!');
  expect(readFileSync(file,'utf8')).toBe(js);
  expect(readFileSync(entry(cwd),'utf8')).toBe(source);
}));

test('controller examples initialize and release their listeners together without Studio',async({page})=>minimal(async(studio,app,cwd)=>{
  const {library,controller}=await import('../compiler/rust/src/dev/studio/library.js');
  const items=library.filter(d=>d.script);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const raw=documentText(items.map(d=>d.source+'\n'+controller(d,'example-'+d.key)).join('\n'));
  writeFileSync(entry(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('#build').click();
  await expect(page.locator('#log .build')).toHaveCount(1);
  await page.goto(app+'index.html');
  await expect(page.locator('#example-pagination button').first()).toBeVisible();
  expect((await page.locator('html').innerHTML())).not.toMatch(/workbench\.js|studio-token|data-node=/);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect(errors).toEqual([]);
}));

test('source shortcuts and version recovery never apply projected text',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=documentText('<div></div>');
  writeFileSync(entry(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=code]').click();
  const code=page.locator('#code');
  await expect(page.locator('#numbers')).toContainText('1');
  await code.focus();
  await code.evaluate(el=>{el.selectionStart=el.selectionEnd=el.value.indexOf('</div>');});
  await page.keyboard.type('<sec');
  await page.keyboard.press('Control+Space');
  await page.keyboard.type('>');
  await page.keyboard.press('Enter');
  await expect(code).toHaveValue(/<section>\n  \n<\/section>/);
  const previous=await code.inputValue();
  await page.locator('#versions').click();
  await expect(page.locator('#modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await code.fill(previous.replace('Test','Later'));
  await page.locator('#versions').click();
  await page.locator('#content select').selectOption('1');
  await dialog(page).click();
  await expect(code).toHaveValue(previous);
  expect(readFileSync(entry(cwd),'utf8')).toBe(raw);
}));

test('extracting an interactive selection preserves instance identifiers and label references',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=join(cwd,'src/pages/index.html');
  const before='<!doctype html><html><head><title>Item</title></head><body><article id="edit"><label for="qty">Qty</label><input id="qty"></article></body></html>';
  writeFileSync(file,before);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await frame.locator('#edit').click({position:{x:3,y:3}});
  await page.locator('#inspect').getByText('提取组件').click();
  await dialog(page).click();
  await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
  await page.locator('#save').click();
  await dialog(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
  await page.goto(app+'index.html');
  await expect(page.locator('article#edit #qty')).toHaveCount(1);
  await page.locator('label').click();
  await expect(page.locator('#qty')).toBeFocused();
}));

test('marquee selection and library favorites survive a panel change',async({page})=>minimal(async(studio,app,cwd)=>{
  writeFileSync(entry(cwd),documentText('<section style="padding:32px"><button>One</button> <button>Two</button></section>'));
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await expect(frame.locator('button')).toHaveCount(2);
  const first=await frame.locator('button').first().boundingBox();
  const last=await frame.locator('button').last().boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(first.x-10,first.y-10);
  await page.mouse.down();
  await page.mouse.move(last.x+last.width+10,last.y+last.height+10,{steps:5});
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(frame.locator('button[data-selected]')).toHaveCount(2);
  const star=page.getByRole('button',{name:'收藏 明细表',exact:true});
  await star.click();
  await page.locator('[data-pane=files]').click();
  await page.locator('[data-pane=library]').click();
  await expect(star).toHaveAttribute('aria-pressed','true');
  await star.click();
}));
