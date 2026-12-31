import {test,expect} from '@playwright/test';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {workspace} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
const minimal=run=>workspace(run,'minimal');
const entry=cwd=>join(cwd,'src/pages/index.html');
const html=body=>'<!doctype html><html lang="en"><head><title>Products</title></head><body>'+body+'</body></html>';
const submit=page=>page.locator('#actions .primary');
const field=(page,name)=>page.getByLabel(name,{exact:true});

test('failed synchronization blocks publication, backup and restoration keep the dirty file',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=readFileSync(entry(cwd),'utf8');
  await page.goto(studio+'workbench');
  await page.locator('[data-mode=code]').click();
  const expected=raw.replace('Start','Recovered');
  await page.locator('#code').fill(expected);
  await page.locator('#save').click();
  await expect(submit(page)).toBeVisible();
  await page.route('**/work/drafts',r=>r.abort());
  await submit(page).click();
  await expect(page.locator('#log')).toContainText('未能确认相同草稿版本');
  expect(readFileSync(entry(cwd),'utf8')).toBe(raw);
  await page.locator('#save').click();
  await expect(page.locator('#log')).toContainText('已阻止写入');
  await page.locator('#versions').click();
  await expect(page.locator('#content')).toContainText('项目同步失败');
  const download=page.waitForEvent('download');
  await page.getByText('导出当前内容',{exact:true}).click();
  const backup=await (await download).path();
  expect(JSON.parse(readFileSync(backup,'utf8')).text).toBe(expected);
  await page.keyboard.press('Escape');
  await page.unroute('**/work/drafts');
  await page.locator('#code').fill(raw.replace('Start','Later'));
  await page.locator('#versions').click();
  await expect(page.locator('#content')).toContainText('MiB');
  await field(page,'导入备份').setInputFiles(backup);
  await expect(page.locator('#content pre').last()).toContainText('Recovered');
  await submit(page).click();
  await expect(page.locator('#code')).toHaveValue(expected);
}));

test('flex tracks use actual free space and respect a sibling minimum and the gap',async({page})=>minimal(async(studio,app,cwd)=>{
  const source=html('<section class="tracks"><div>A</div><div>B</div><div>C</div></section>').replace('</head>','<style>.tracks{display:grid;width:640px;gap:20px;grid-template-columns:1fr minmax(200px, 1fr) 100px;}</style></head>');
  writeFileSync(entry(cwd),source);
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await frame.locator('section').click({position:{x:260,y:5}});
  await page.locator('#tree').getByText('section',{exact:true}).click();
  const grip=page.locator('[data-handle="grid-template-columns"]');
  const box=await grip.boundingBox();
  const scale=await page.locator('#canvas').evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth);
  await page.keyboard.down('Alt');
  await page.mouse.move(box.x+3,box.y+3);
  await page.mouse.down();
  await page.mouse.move(box.x+3+40*scale,box.y+3);
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(()=>frame.locator('section').evaluate(el=>Math.round(parseFloat(getComputedStyle(el).gridTemplateColumns)))).toBeCloseTo(290,-1);
  await expect(page.locator('#code')).toHaveValue(/1\.3\d+fr minmax\(200px, 1fr\) 100px/);
}));

test('visual bindings survive linked undo, real builds and isolated debugging without shipping debug code',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<!-- keep --><input id="edit" aria-label="Name"><p>Pick</p><button id="change">Set</button>');
  writeFileSync(entry(cwd),raw);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/work/read',r=>gate.then(()=>r.continue()),{times:1});
  const loading=page.waitForRequest('**/work/read');
  try{
    await page.goto(studio+'workbench');
    await loading;
    await expect(page.locator('#data-center')).toBeDisabled();
    await expect(page.locator('#data-debug')).toBeDisabled();
  }finally{release();}
  await expect(page.locator('#data-debug')).toBeEnabled();
  const frame=page.frameLocator('#canvas');
  const apply=async()=>{
    await submit(page).click();
    await expect(page.locator('#modal')).not.toBeVisible();
  };
  const inspect=async(selector,action='数据绑定')=>{
    await frame.locator(selector).click();
    await page.locator('#inspect').getByText(action,{exact:true}).click();
  };
  await page.locator('#data-center').click();
  await field(page,'数据源名称').fill('name');
  await field(page,'默认值').fill('"First"');
  await apply();
  await expect(page.locator('#code')).toHaveValue(raw);
  await expect(page.locator('#tabs')).toContainText('index.html.data.js');
  await page.locator('#undo').click();
  await expect(page.locator('#tabs')).not.toContainText('index.html.data.js');
  await expect(page.locator('#code')).toHaveValue(raw);
  await page.locator('#redo').click();
  await inspect('p');
  await apply();
  await expect(page.locator('#code')).toHaveValue(/index\.html\.data\.js/);
  await expect(page.locator('#code')).toHaveValue(/<!-- keep -->.*<p id="view-1">Pick/);
  await inspect('#edit');
  await field(page,'绑定方式').selectOption('value');
  await apply();
  await inspect('#change','事件动作');
  await field(page,'动作值').fill('Changed');
  await apply();
  await page.locator('#data-debug').click();
  const preview=page.frameLocator('#runtime iframe');
  await expect(preview.locator('p')).toHaveText('First');
  await preview.locator('input').fill('Bound');
  await expect(preview.locator('p')).toHaveText('Bound');
  await page.locator('#pause-flow').click();
  await preview.locator('#change').click();
  await expect(page.locator('#log')).toContainText('暂停 · pageData.events');
  await expect(preview.locator('p')).toHaveText('Bound');
  await page.locator('#next-step').click();
  await expect(preview.locator('p')).toHaveText('Changed');
  await expect(page.locator('#log')).toContainText('步骤结果');
  await page.locator('#resume-flow').click();
  await expect(page.locator('#log')).toContainText('绑定 · view-1');
  await page.locator('#log > div').filter({hasText:'绑定 · view-1'}).first().getByText('定位').click();
  await expect(page.locator('[data-mode=split]')).toHaveClass(/active/);
  await expect(page.locator('#inspect')).toContainText('数据绑定');
  expect(readFileSync(entry(cwd),'utf8')).toBe(raw);
  await page.locator('[data-mode=design]').click();
  await page.locator('#save').click();
  await apply();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  const controller=entry(cwd)+'.data.js';
  expect(readFileSync(controller,'utf8')).not.toContain('postMessage');
  await page.goto(app+'index.html');
  await expect(page.locator('p')).toHaveText('First');
  await page.locator('input').fill('Published');
  await expect(page.locator('p')).toHaveText('Published');
  for(const script of await page.locator('script[src]').evaluateAll(nodes=>nodes.map(n=>n.src))){
    expect(await (await fetch(script)).text()).not.toMatch(/page-data|studio-token|data-center/);
  }
}));

test('a product contract generates live sortable CRUD, uploads, validation, links and batch deletion',async({page},info)=>minimal(async(studio,app,cwd)=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const doc=readFileSync(new URL('./fixtures/products.json',import.meta.url));
  await page.goto(studio);
  await expect(page.locator('main')).not.toHaveAttribute('aria-busy','true');
  await page.locator('#file').setInputFiles({name:'products.json',mimeType:'application/json',buffer:doc});
  await expect(page.locator('#source')).toHaveText('products.json');
  await page.locator('#designer').getByText('操作按钮',{exact:true}).click();
  await field(page,'启用 deleteProduct').check();
  await page.locator('#designer').getByText('表格列',{exact:true}).click();
  await page.locator('.grid-tools summary').click();
  const tools=page.locator('.grid-tools');
  for(const [k,v] of [['排序参数','sort'],['方向参数','direction'],['详情链接参数','id'],['上传接口','/uploads'],['文件参数','file'],['上传响应路径','url']])await field(tools,k).fill(v);
  await field(tools,'图片地址字段').selectOption('image');
  await field(tools,'批量删除接口').selectOption('deleteProduct');
  await page.locator('#review').click();
  await expect(page.locator('#apply')).toBeEnabled();
  await page.locator('#apply').click();
  await expect(page.locator('#status')).toContainText('构建成功');
  expect(existsSync(join(cwd,'src/scripts/generated/_business.js'))).toBe(true);
  if(info.project.name==='chromium'){
    for(const file of ['src','netbaui.config.json'])cpSync(join(cwd,file),info.outputPath('standalone',file),{recursive:true});
    writeFileSync(info.outputPath('standalone','products.json'),doc);
  }
  const requests=[];
  let records=Array.from({length:12},(_,i)=>({id:i+1,name:'Product '+(i+1),category:'食品',price:i+1,image:''}));
  let rejected=true;
  await page.route(/\/(products(?:\/\d+)?|uploads)(\?.*)?$/,async route=>{
    const req=route.request();
    const {pathname,searchParams:q}=new URL(req.url());
    const id=Number(pathname.split('/').at(-1));
    const item=records.find(r=>r.id===id);
    requests.push([req.method(),pathname,Object.fromEntries(q)]);
    if(pathname==='/uploads'){
      expect(req.headers()['content-type']).toContain('multipart/form-data');
      expect(req.postDataBuffer().toString()).toContain('name="file"');
      return route.fulfill({json:{url:'/images/product.png'}});
    }
    if(req.method()==='GET'){
      if(id)return route.fulfill({json:item});
      const start=(+q.get('page')-1)*+q.get('limit');
      const rows=records.filter(r=>r.name.includes(q.get('q') || ''));
      if(q.has('sort'))rows.sort((a,b)=>(a.price-b.price)*(q.get('direction')==='asc'?1:-1));
      return route.fulfill({json:{data:{items:rows.slice(start,start+ +q.get('limit')),total:rows.length}}});
    }
    if(req.method()==='POST'){
      if(rejected){rejected=false;return route.fulfill({status:422,json:{errors:{name:'名称重复'}}});}
      records.unshift({id:30,...req.postDataJSON()});
    }
    if(req.method()==='PATCH')Object.assign(item,req.postDataJSON());
    if(req.method()==='DELETE')records=records.filter(r=>r!==item);
    return route.fulfill({status:204});
  });
  await page.goto(app+'products/');
  const table=page.locator('table'),dialog=page.getByRole('dialog');
  const click=(root,label)=>root.getByRole('button',{name:label,exact:true}).click();
  await expect(table).toContainText('Product 1');
  await page.screenshot({path:info.outputPath('products.png')});
  await click(page,'下一页');
  await expect(table).toContainText('Product 12');
  await click(page,'上一页');
  await page.locator('th').filter({hasText:'价格'}).getByRole('button').first().click();
  await expect.poll(()=>requests.at(-1)[2].sort).toBe('price');
  await page.locator('th').filter({hasText:'价格'}).getByRole('button').first().click();
  await expect(page.locator('tbody tr').first()).toContainText('Product 12');
  await page.getByLabel('搜索商品').fill('Product 7');
  await click(page,'查询');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  const row=async label=>{
    await page.locator('tbody tr').first().locator('button').first().click();
    await page.getByRole('menuitem',{name:label,exact:true}).click();
  };
  await row('详情');
  await expect(dialog).toContainText('Product 7');
  await expect(page).toHaveURL(/\?id=7/);
  await page.reload();
  await expect(dialog).toContainText('Product 7');
  await click(dialog,'关闭');
  await expect(page).not.toHaveURL(/\?id=7/);
  await click(page,'新增商品');
  await click(dialog,'确认');
  expect(requests.filter(r=>r[0]==='POST')).toHaveLength(0);
  await dialog.getByLabel('商品名称').fill('Tea');
  await dialog.getByLabel('价格').fill('18');
  await dialog.getByLabel('分类').selectOption({label:'食品'});
  await dialog.locator('[type=file]').setInputFiles({name:'tea.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await expect(dialog.locator('input[type=text]').last()).toHaveValue('/images/product.png');
  await click(dialog,'确认');
  await expect(dialog.getByRole('alert')).toContainText('名称重复');
  await dialog.getByLabel('商品名称').fill('Tea 2');
  await click(dialog,'确认');
  await expect(table).toContainText('Tea 2');
  expect(records[0].image).toBe('/images/product.png');
  await row('编辑');
  await expect(dialog.getByLabel('商品名称')).toHaveValue('Tea 2');
  await dialog.getByLabel('商品名称').fill('Green Tea');
  await click(dialog,'确认');
  await expect(table).toContainText('Green Tea');
  await row('删除');
  await click(dialog,'确认删除');
  await expect(table).not.toContainText('Green Tea');
  const checks=page.locator('tbody input[type=checkbox]');
  await checks.nth(0).check();
  await checks.nth(1).check();
  page.once('dialog',d=>d.accept());
  await click(page,'批量删除');
  await expect.poll(()=>records.length).toBe(10);
  await expect(page.getByRole('status').filter({hasText:'已删除 2 条'})).toBeVisible();
  expect(errors).toEqual([]);
  const script=join(cwd,'src/scripts/products.js');
  const original=readFileSync(script,'utf8');
  await page.goto(studio+'workbench');
  await page.locator('[data-pane=pages]').click();
  await page.locator('#items [title="pages/products/index.html"]').click();
  await expect(page.locator('#tabs .current')).toContainText('index.html');
  await page.locator('#data-debug').click();
  await expect(page.locator('#log')).toContainText('接口响应 · listProducts');
  await page.locator('#log').getByText('定位',{exact:true}).first().click();
  await expect(page.locator('#tabs .current')).toContainText('api.js');
  expect(readFileSync(script,'utf8')).toBe(original);
  expect(original).not.toContain('studioAdapter');
}));

test('API import, field tree, mock and real preview keep custom test values out of source',async({page})=>minimal(async(studio,app,cwd)=>{
  const raw=html('<p id="label">Placeholder</p>');
  writeFileSync(entry(cwd),raw);
  await page.goto(studio+'workbench');
  await page.locator('#data-center').click();
  await field(page,'数据类型').selectOption('api');
  await page.getByText('导入 / 同步 OpenAPI 或 Swagger',{exact:true}).click();
  await field(page,'接口文档').setInputFiles({name:'products.json',mimeType:'application/json',buffer:readFileSync(new URL('./fixtures/products.json',import.meta.url))});
  await page.getByText('解析接口文档',{exact:true}).click();
  await page.getByText('使用接口映射',{exact:true}).click();
  await expect(field(page,'接口路径')).toHaveValue('/products');
  await page.getByText('接口测试与 Mock · 仅本窗口',{exact:true}).click();
  await field(page,'测试环境').fill('http://127.0.0.1:4186');
  await page.route('http://127.0.0.1:4186/products',r=>r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{data:{items:[{name:'Test Preview'}],token:'hidden-field'}}}));
  await page.getByText('发送测试请求',{exact:true}).click();
  await expect(page.locator('.data-settings pre')).toContainText('Test Preview');
  await expect(page.locator('.data-settings pre')).not.toContainText('hidden-field');
  await field(page,'模拟响应').fill('{"data":{"items":[{"name":"Private Fixture"}]}}');
  await page.getByText('使用模拟响应',{exact:true}).click();
  await submit(page).click();
  await expect(page.locator('#modal')).not.toBeVisible();
  await page.frameLocator('#canvas').locator('#label').click();
  await page.locator('#inspect').getByText('数据绑定',{exact:true}).click();
  await page.locator('.field-tree').getByText('0.name',{exact:true}).click();
  await submit(page).click();
  await expect(page.locator('#code')).toHaveValue(/index\.html\.data\.js/);
  // Reproduce backpressure before dispatch, then build the real preview.
  await page.route(studio+'work/preview',r=>r.fulfill({status:429,json:{error:'Busy'}}),{times:4});
  await page.locator('#data-debug').click();
  const preview=page.frameLocator('#runtime iframe');
  await expect(preview.locator('#label')).toHaveText('Private Fixture',{timeout:15000});
  await expect(page.locator('#log')).toContainText('响应 · listProducts');
  await page.locator('[data-mode=design]').click();
  await page.locator('#save').click();
  await submit(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(entry(cwd)+'.data.js','utf8')).not.toMatch(/Private Fixture|Test Preview|postMessage|4186|hidden-field/);
  await page.route('**/products',r=>r.fulfill({json:{data:{items:[{name:'Real item'}]}}}));
  await page.goto(app+'index.html');
  await expect(page.locator('#label')).toHaveText('Real item');
}));

test('native controller connects computed data, URL, actions, failure and a TypeScript hook',async({page})=>minimal(async(studio,app,cwd)=>{
  const {emit}=await import('../compiler/rust/src/dev/studio/data-source.js');
  const raw=html('<span hidden id="seed">[{"name":"Pear"},{"name":"Apple"}]</span><input id="search"><output id="count"></output><ul id="items"></ul><button id="run">Run</button><p id="result"></p><form id="repeated"></form><script type="module" src="./index.html.data.js"></script>');
  const model={
    sources:[
      {name:'query',type:'query',key:'q',value:''},
      {name:'rows',type:'rendered',key:'seed'},
      {name:'matches',type:'derived',from:'rows',filter:'name',filterValue:'$query',sort:'name'},
      {name:'count',type:'derived',from:'matches',compute:'count'},
      {name:'status',type:'state',value:''},
      {name:'api',type:'api',method:'GET',manual:true,url:'/info',params:{search:'$query'},path:'value',maxAge:1000}
    ],
    bindings:[
      {source:'query',target:'search',kind:'value'},
      {source:'count',target:'count',kind:'text'},
      {source:'matches',target:'items',kind:'list',label:'name'},
      {source:'status',target:'result',kind:'text'},
      {source:'rows',target:'repeated',kind:'repeat',key:'name'}
    ],
    events:[{target:'run',on:'click',steps:[{kind:'request',target:'api'},{kind:'call',target:'./business.ts',value:'format'}],
      success:[{kind:'set',target:'status',value:'$result'}],failure:[{kind:'set',target:'status',value:'Failed'}]}]
  };
  writeFileSync(entry(cwd)+'.data.js',emit(model));
  writeFileSync(join(cwd,'src/pages/business.ts'),'export function format({result}: {result:string}) {return "OK "+result;}');
  writeFileSync(entry(cwd),raw);
  let calls=0;
  await page.route('**/info?search=*',r=>r.fulfill(++calls===1?{status:500}:{json:{value:'Tea'}}));
  await page.goto(studio+'workbench');
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
  await page.goto(app+'index.html?q=pear');
  await expect(page.locator('#items li')).toHaveText('Pear');
  await expect(page.locator('#repeated input')).toHaveCount(2);
  await page.locator('#search').fill('');
  await expect(page.locator('#count')).toHaveText('2');
  await page.locator('#search').fill('apple');
  await expect(page).toHaveURL(/\?q=apple/);
  await page.locator('#run').click();
  await expect(page.locator('#result')).toHaveText('Failed');
  await page.locator('#run').click();
  await expect(page.locator('#result')).toHaveText('OK Tea');
  await page.locator('#run').click();
  expect(calls).toBe(2);
}));

test('inert data stays static, requests coalesce and writes cannot race or use the GET cache',async({page})=>minimal(async(studio,app,cwd)=>{
  const {emit}=await import('../compiler/rust/src/dev/studio/data-source.js');
  const buttons='<button id="read">Read</button><button id="post">Write</button><button id="cancel">Cancel</button><span id="busy">Busy</span><button class="nb-button" style="display:inline-flex!important;color:red" id="retry">Retry</button><p id="none">None</p><p id="result"></p>';
  const file=entry(cwd);
  writeFileSync(file,html(buttons));
  await page.goto(studio+'workbench');
  await page.locator('#data-center').click();
  await field(page,'数据源名称').fill('items');
  await field(page,'默认值').fill('[1,2]');
  await submit(page).click();
  await page.locator('#save').click();
  await submit(page).click();
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(file,'utf8')).toBe(html(buttons));
  await page.goto(app+'index.html');
  await expect(page.locator('script[type=module]')).toHaveCount(0);

  const sources=['GET','POST'].map((method,i)=>({type:'api',name:i?'save':'items',url:'/tasks',manual:true,method,maxAge:60000}));
  const events=[['read','items'],['post','save'],['cancel','items']].map(([target,name])=>({
    on:'click',target,steps:[{kind:target==='cancel'?'cancel':'request',target:name}],success:[],failure:[]
  }));
  sources.push({type:'derived',name:'matches',from:'items'});
  const bindings=[
    {source:'matches',target:'busy',kind:'loading'},
    {source:'matches',target:'none',kind:'empty'},
    {source:'items',target:'retry',kind:'retry'},
    {source:'save',target:'result',kind:'text'}
  ];
  writeFileSync(file+'.data.js',emit({sources,events,bindings}));
  writeFileSync(file,html(buttons+'<script type="module" src="./index.html.data.js"></script>'));
  let gets=0,posts=0;
  const held=[];
  await page.route('**/tasks',route=>{
    if(route.request().method()==='POST')posts++;else gets++;
    held.push(route);
  });
  await page.goto(studio+'workbench');
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
  await page.goto(app+'index.html');
  await expect(page.locator('#busy')).toBeHidden();
  const twice=selector=>page.locator(selector).evaluate(el=>{el.click();el.click();});
  await twice('#read');
  await expect(page.locator('#busy')).toBeVisible();
  await expect.poll(()=>gets).toBe(1);
  await page.locator('#cancel').click();
  await expect(page.locator('#busy')).toBeHidden();
  await held.shift().fulfill({json:[]}).catch(()=>{});
  await twice('#post');
  await expect.poll(()=>posts).toBe(1);
  await held.shift().fulfill({json:'saved'});
  await expect(page.locator('#result')).toHaveText('saved');
  await page.locator('#post').click();
  await expect.poll(()=>posts).toBe(2);
  await held.shift().fulfill({json:'again'});
  await expect(page.locator('#result')).toHaveText('again');
  expect(gets).toBe(1);
  const retry=page.locator('#retry');
  await expect(retry).toBeHidden();
  await expect(page.locator('#none')).toBeHidden();
  await twice('#read');
  await expect.poll(()=>gets).toBe(2);
  await held.shift().fulfill({status:503});
  await expect(retry).toBeVisible();
  await expect(page.locator('#busy')).toBeHidden();
  await expect(page.locator('#none')).toBeHidden();
  expect(await retry.evaluate(el=>[el.style.display,el.style.getPropertyPriority('display'),el.style.color])).toEqual(['inline-flex','important','red']);
  await retry.click();
  await expect.poll(()=>gets).toBe(3);
  await expect(retry).toBeHidden();
  await expect(page.locator('#busy')).toBeVisible();
  await held.shift().fulfill({json:[]});
  await expect(page.locator('#none')).toBeVisible();
  await expect(page.locator('#busy')).toBeHidden();
  await expect(page.locator('output[data-feedback]')).toHaveText('');
}));


test('offline history pressure and cleanup protect both live drafts',async({page})=>minimal(async studio=>{
  await page.goto(studio+'workbench');
  const result=await page.evaluate(async()=>{
    const {draftStore}=await import('/drafts.js');
    let errors=0;
    const open=()=>draftStore('offline-sample',()=>errors++);
    const first=await open(),second=await open();
    const file='pages/item.html';
    function save(store,owner,text){
      store.write(new Map([[file,{base:'',digest:null,text}]]),file,owner,100);
    }
    save(first,'one','unpublished');
    await first.history(file);
    for(let i=0;i<18;i++)save(second,'two','edit '+i);
    const history=await second.history(file);
    await first.prune(file);
    const kept=await first.history(file);
    return {errors,history:history.length,values:kept.map(v=>v.text)};
  });
  expect(result).toEqual({errors:0,history:12,values:['edit 17','unpublished']});
}));

test('slow draft storage coalesces edits across files and respects synchronization barriers',async({page})=>minimal(async studio=>{
  await page.goto(studio+'workbench');
  const result=await page.evaluate(async()=>{
    const {sessions}=await import('/sessions.js');
    const drafts=await sessions('queue-test',null,()=>{},()=>{});
    const send=window.fetch;
    const batches=[];
    let release,start;
    const wait=new Promise(r=>{release=r;});
    const started=new Promise(r=>{start=r;});
    window.fetch=async(url,options)=>{
      const changes=url==='/work/drafts' && JSON.parse(options.body).changes;
      if(!changes)return send(url,options);
      batches.push(changes.map(v=>v.text ?? 'closed'));
      if(batches.length===1){start();await wait;}
      const response=await send(url,options);
      if(changes.some(v=>v.text==='lost'))throw new Error('Lost response');
      return response;
    };
    const tabs=new Map();
    function write(entry,text){
      if(text===null)tabs.delete(entry);
      else tabs.set(entry,{base:'',text,digest:null});
      return drafts.write(tabs,entry);
    }
    try{
      const a='pages/a.html',b='pages/b.html';
      const first=write(a,'first');
      await started;
      for(let i=0;i<500;i++)write(a,'step '+i);
      write(b,'second');
      const barrier=drafts.sync();
      write(a,null);
      const last=write(b,'latest');
      release();
      const results=await Promise.all([first,barrier,last]);
      const history=await drafts.history(b);
      const failure=await write(b,'lost');
      const closed=await write(b,null);
      return {batches,ok:results.map(r=>r.ok),latest:history[0].text,failed:!failure.ok,closed:closed.ok,active:drafts.usage().active};
    }finally{window.fetch=send;}
  });
  expect(result).toEqual({
    batches:[['first'],['step 499','second'],['latest','closed'],['lost'],['closed']],
    ok:[true,true,true],latest:'latest',failed:true,closed:true,active:0
  });
}));
