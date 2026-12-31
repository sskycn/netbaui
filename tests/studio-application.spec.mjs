import {test,expect} from '@playwright/test';
import {cpSync,readdirSync,renameSync,statSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {workspace,studioHeaders} from './studio-workspace.mjs';

test.use({javaScriptEnabled:true});
const minimal=fn=>workspace(fn,'minimal');
const read=(cwd,path)=>readFileSync(join(cwd,path),'utf8');
const field=(page,label)=>page.getByLabel(label,{exact:true});
const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
async function setup(page,studio,template,edit){
  await page.goto(studio+'workbench');
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await field(page,'项目模板').selectOption(template);
  if(edit)await edit();
  await click(page,'生成并审阅');
  await expect(page.locator('#actions .primary')).toHaveText('确认写入并构建',{timeout:12000}).catch(async e=>{throw Error((await page.locator('#log').textContent())+e.message);});
  await page.locator('#actions .primary').click();
  await expect(page.locator('#log')).toContainText('构建完成',{timeout:15000});
  await expect(page.locator('#dirty')).toHaveText('已保存');
}
async function deliver(page,server=false){
  await page.reload();
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await click(page,'构建与交付');
  if(server)await field(page,'交付目标').selectOption('server');
  await click(page,'构建并深度校验');
  await expect(page.locator('#content')).toContainText('深度校验通过',{timeout:15000});
}

async function verifyStandalone(page,cwd,folder){
  const {binary,root}=await import('../compiler/src/native.mjs');
  const {execFileSync}=await import('node:child_process');
  const output=join(cwd,'..','standalone');
  cpSync(join(cwd,'src'),join(output,'src'),{recursive:true});
  const pending=page.waitForEvent('download');
  await click(page,'下载发布配置');
  const file=await pending;
  expect(file.suggestedFilename()).toBe('netbaui.release.json');
  await file.saveAs(join(output,file.suggestedFilename()));
  const config=JSON.parse(read(output,file.suggestedFilename()));
  expect(config).toMatchObject({outDir:folder,maxCompress:true,manifest:folder==='release-server'});
  expect(config).not.toHaveProperty('host');
  expect(config).not.toHaveProperty('port');
  execFileSync(binary,['--ui-root',root,'publish','--config',file.suggestedFilename()],{cwd:output,env:{...process.env,PATH:''},stdio:'pipe'});
  const list=dir=>readdirSync(join(dir,folder),{recursive:true,withFileTypes:true})
    .filter(entry=>entry.isFile()).map(entry=>join(entry.parentPath,entry.name).slice(dir.length+1)).sort();
  const files=list(cwd);
  expect(list(output)).toEqual(files);
  for(const path of files)expect(readFileSync(join(output,path)).equals(readFileSync(join(cwd,path))),path).toBe(true);
}

test('switching application panels while references load cannot leak controls or inspect partial state',async({page})=>minimal(async(studio,app,cwd)=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await setup(page,studio,'company');
  await page.reload();
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  for(const tab of ['组件版本','业务模块']){
    let release;
    const ready=new Promise(resolve=>{release=resolve;});
    const request=page.waitForRequest('**/work/uses');
    await page.route('**/work/uses',async route=>{await ready;await route.continue();},{times:1});
    await click(page,tab);
    await request;
    const done=page.waitForResponse('**/work/uses');
    try{
      if(tab==='组件版本')await expect(field(page,'项目片段')).toBeDisabled();
      await click(page,'项目概览');
    }finally{release();}
    await (await done).finished();
    await expect(field(page,'项目模板')).toBeVisible();
    await expect(field(page,'业务模块')).toHaveCount(0);
    await expect(field(page,'项目片段')).toHaveCount(0);
  }
  await click(page,'组件版本');
  await field(page,'项目片段').selectOption('components/product-card.html');
  await expect(page.locator('#content pre')).toContainText('参数 title');
  await expect(field(page,'业务模块')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'导出版本'})).toHaveCount(1);
  expect(errors).toEqual([]);
}));

test('company pages compile reusable cards and export standalone HTML and feeds',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'company');
  await deliver(page);
  await verifyStandalone(page,cwd,'release-site');
  await click(page,'组件版本');
  const selected=field(page,'项目片段');
  await selected.selectOption('components/product-card.html');
  await expect(page.locator('#content pre')).toContainText('参数 title');
  await expect(page.locator('#content pre')).toContainText('插槽 default');
  const exported=page.waitForEvent('download');
  await click(page,'导出版本');
  const packagePath=join(cwd,'card.json');
  await (await exported).saveAs(packagePath);
  const pack=JSON.parse(readFileSync(packagePath,'utf8'));
  const upload=async text=>{
    writeFileSync(packagePath,JSON.stringify({...pack,text,version:'1.1.0'}));
    await field(page,'导入版本').setInputFiles(packagePath);
    await click(page,'检查兼容性并审阅');
  };
  await upload(pack.text.replace('nb:title','nb:caption'));
  await expect(page.locator('#content [role=alert]')).toContainText('不兼容');
  await upload(pack.text.replace('<nb-slot>','<nb-slot><script>throw Error()</script>'));
  await expect(page.locator('#content [role=alert]')).toContainText('静态片段');
  await upload(pack.text.replace('<h3>','<h3 class="headline">'));
  await click(page,'确认写入并构建');
  await expect(page.locator('#log')).toContainText('构建完成');
  expect(read(cwd,'src/components/product-card.html')).toContain('headline');
  await page.reload();
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await click(page,'组件版本');
  await field(page,'项目片段').selectOption('components/product-card.html');
  await click(page,'恢复上次升级前版本');
  await click(page,'确认写入并构建');
  await expect(page.locator('#log')).toContainText('构建完成');
  await expect.poll(()=>read(cwd,'src/components/product-card.html')).toBe(pack.text);
  const html=read(cwd,'release-site/index.html');
  expect(html).toContain('库存管理');
  expect(html).not.toMatch(/<script|<nb-use|application.json|Studio|draft/i);
  expect(read(cwd,'release-site/sitemap.xml')).toContain('/field.html');
  expect(read(cwd,'release-site/feed.xml')).toContain('来自现场');
  await page.goto(app+'index.html');
  await expect(page.locator('main h3')).toHaveCount(3);
  await expect(field(page,'电子邮箱')).toHaveAttribute('required','');
  expect(await page.locator('form').evaluate(el=>el.checkValidity())).toBe(false);
}));

test('journal Markdown is escaped and paginated and only search loads JS',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'journal',async()=>{
    await click(page,'内容集合');
    const md=field(page,'Markdown');
    const previews=[];
    page.on('request',r=>{if(r.url()===studio+'work/content')previews.push(r);});
    await md.evaluate(input=>{
      for(const char of '\n<script>alert(1)</script>'){
        input.value+=char;
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }
    });
    await expect(page.locator('#content article')).toContainText('<script>');
    expect(previews.length).toBeLessThanOrEqual(2);
  });
  expect(read(cwd,'src/content/field.md')).toContain('<script>');
  await page.goto(app+'field.html');
  await expect(page.locator('article')).toContainText('alert(1)');
  await expect(page.locator('script')).toHaveCount(0);
  await page.goto(app+'index.html');
  await page.getByText('下一页').click();
  await expect(page.locator('main li')).toHaveCount(1);
  await page.getByText('搜索',{exact:true}).click();
  await field(page,'标题或摘要').fill('库存');
  await expect(page.locator('output')).toHaveText('1 篇文章');
}));

test('inventory permission gate, shared API reachability and delivery',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'inventory',async()=>{
    await click(page,'登录与权限');
    await field(page,'启用服务端会话').check();
    await field(page,'采购入库').fill('buyer');
    await field(page,'过账按钮').fill('manager');
  });
  await deliver(page,true);
  await verifyStandalone(page,cwd,'release-server');
  expect(existsSync(join(cwd,'release-server/application.routes.json'))).toBe(true);
  const headers=await studioHeaders(studio);
  const result=await fetch(studio+'work/impact',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({key:'stock',drafts:{
    'scripts/api.ts':"export { api_stock as stock } from './data-contracts.ts';",
    'scripts/test.ts':"import {stock as s} from './api.ts'; const item=s; const value=item.price; function f(item:any){return item.other;}"
  }})});
  const hits=await result.json();
  expect(hits['scripts/test.ts']?.fields).toEqual(['price']);
  expect(hits['pages/report.html.data.js']?.targets).toContain('value');
  expect(hits['pages/report.html']).toBeTruthy();
  expect(hits['pages/orders.html']).toBeUndefined();
  await page.route('**/api/session',r=>r.fulfill({json:{name:'Lin',roles:['seller']}}));
  await page.goto(app+'index.html');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('nav').getByText('采购入库')).toBeHidden();
  await expect(page.locator('nav').getByText('销售出库')).toBeVisible();
  await page.goto(app+'purchase.html');
  await expect(page.locator('[data-session-error]')).toBeVisible();
  await expect(page.locator('main')).toBeHidden();
  await page.route('**/api/session',r=>r.fulfill({status:401}));
  await page.goto(app+'index.html');
  await expect(page).toHaveURL(/login.html$/);
}));

test('posting a multi-line order is atomic across overselling, lost receipts and double clicks',async({page})=>minimal(async(studio,app,cwd)=>{
  const products=[{id:1,name:'Tea',price:'0.10',qty:3},{id:2,name:'Milk',price:'1.15',qty:1}];
  const orders=[],requests=[],receipts=new Set();
  const money=cents=>(cents/100).toFixed(2);
  const cents=row=>[10,115][row.id-1]*row.qty;
  let lost=true;
  await page.route('**/api/*',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()==='GET')return route.fulfill({json:{items:path==='/api/stock'?products.map(p=>({...p,value:money(cents(p))})):path==='/api/orders'?orders:[{id:4,name:'Supplier'}]}});
    const {requestId,kind,lines}=req.postDataJSON();
    requests.push(requestId);
    if(receipts.has(requestId))return route.fulfill({status:204});
    if(kind==='sale' && lines.some(row=>row.qty>products[row.id-1].qty))return route.fulfill({status:422,json:{message:'Insufficient stock'}});
    const total=money(lines.reduce((sum,row)=>sum+cents(row),0));
    for(const row of lines)products[row.id-1].qty+=(kind==='sale'?-1:1)*row.qty;
    orders.unshift({id:orders.length+1,kind:kind==='sale'?'销售':'采购',total,lines:lines.map(row=>({...row,amount:money(cents(row))}))});
    receipts.add(requestId);
    if(lost){lost=false;return route.abort();}
    return route.fulfill({status:201});
  });
  await setup(page,studio,'inventory');
  const line=async(id,qty)=>{
    await page.locator('#product').selectOption(String(id));
    await page.locator('#qty').fill(String(qty));
    await page.locator('#add button').click();
    await expect(page.locator('#lines')).toContainText(products[id-1].name);
  };
  const submit=async message=>{
    await page.locator('#submit').evaluate(b=>{b.click();b.click();});
    await expect(page.locator('[data-feedback]')).toContainText(message);
  };
  await page.goto(app+'purchase.html');
  await page.locator('#supplier').selectOption('4');
  await line(1,2);await line(2,3);
  await submit(/fetch|load|network/i);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toBeTruthy();
  await submit('单据已过账');
  expect(requests).toEqual([requests[0],requests[0]]);
  expect(orders.map(x=>x.total)).toEqual(['3.65']);
  await page.goto(app+'sale.html');
  await line(1,2);await line(2,5);
  await submit('422');
  expect(products.map(x=>x.qty)).toEqual([5,4]);
  await expect(page.locator('#lines tbody tr')).toHaveCount(2);
  await page.locator('#clear').click();
  await line(1,3);await line(2,2);
  await submit('单据已过账');
  expect(requests).toHaveLength(4);
  expect(new Set(requests).size).toBe(3);
  await page.goto(app+'report.html');
  await expect(page.locator('#qty')).toHaveText('4');
  await expect(page.locator('#sales')).toHaveText('2.60');
  await expect(page.locator('#value')).toHaveText('2.50');
  await page.goto(app+'orders.html#/order/2');
  await expect(page.locator('#detail tbody tr')).toHaveCount(2);
  await expect(page.locator('#detail')).toContainText('2.30');
  expect(orders).toHaveLength(2);
}));

test('route table builds parameterized SSG pages and a lazy CSR client with a server manifest',async({page})=>workspace(async(studio,app,cwd)=>{
  await setup(page,studio,'company',async()=>{
    await click(page,'路由与布局');
    for(const [name,path,mode] of [['catalog','/products/:slug','ssg'],['list','/list','csr'],['order','/orders/:id','ssr']]){
      await click(page,'新增路由');
      const box=page.locator('#content details').last();
      await field(box,'模块名').fill(name);
      await field(box,'匹配路径').fill(path);
      await field(box,'渲染方式').selectOption(mode);
      if(mode==='ssg')await field(box,'路径枚举值').fill('tea,milk');
      if(mode==='csr'){
        await field(box,'查询参数').fill('sort');
        await field(box,'查询参数类型').selectOption('integer');
        await field(box,'默认值').fill('3');
      }
    }
  });
  await deliver(page,true);
  const map=JSON.parse(read(cwd,'release-server/application.routes.json'));
  expect(map.routes.filter(r=>r.mode==='ssg').map(r=>r.path)).toEqual(['/products/tea','/products/milk']);
  expect(read(cwd,'release-server/catalog-tea.html')).not.toContain('<script');
  expect(map.routes.find(r=>r.mode==='csr').queryType).toBe('integer');
  const built=JSON.parse(read(cwd,'release-server/netbaui-manifest.json'));
  expect(built.pages.some(p=>p.render==='ssr')).toBe(true);
  expect(built.pages.some(p=>p.render==='csr')).toBe(true);
},'minimal',{},['--manifest']));
test('pending lines stay frozen through lost replies, reload, retry and reconciliation',async({page})=>minimal(async(studio,app)=>{
  const writes=[];
  let respond, matched=false;
  await page.route('**/api/**',async r=>{
    if(r.request().method()==='POST'){
      writes.push(r.request().postDataJSON());
      await new Promise(resolve=>{respond=resolve;});
      return r.abort();
    }
    const items=r.request().url().includes('/api/orders')?[matched?writes[0]:{...writes[0],lines:[{id:1,qty:9,price:"1.05"}]}]:[{id:1,name:'Tea',price:'1.05',qty:12}];
    return r.fulfill({json:{items}});
  });
  await setup(page,studio,'inventory');
  await page.goto(app+'sale.html');
  await page.locator('#product').selectOption('1');
  await page.locator('#add button').click();
  await page.locator('#lines input').fill('3');
  await expect(page.locator('#lines tfoot')).toContainText('3.15');
  await page.reload();
  await expect(page.locator('#lines input')).toHaveValue('3');
  for(let i=1;i<=2;i++){
    await page.locator('#submit').click();
    await expect.poll(()=>writes.length).toBe(i);
    for(const target of ['#add button','#clear','#lines input','#lines button','#submit'])await expect(page.locator(target)).toBeDisabled();
    respond();
    await expect(page.locator('#receipt')).toBeEnabled();
    await page.reload();
    await expect(page.locator('#lines input')).toHaveValue('3');
    await expect(page.locator('#add button')).toBeDisabled();
  }
  expect(writes[1]).toEqual(writes[0]);
  await page.locator('#receipt').click();
  await expect(page.locator('#pending')).toContainText('冲突',{timeout:3000});
  await expect(page.locator('#lines input')).toHaveValue('3');
  await expect(page.locator('#submit')).toBeDisabled();
  matched=true;
  await page.locator('#receipt').click();
  await expect(page.locator('#lines tbody tr')).toHaveCount(0);
  await expect(page.locator('#clear')).toBeEnabled();
  await page.reload();
  await expect(page.locator('#receipt')).toBeHidden();
  expect(writes).toHaveLength(2);
}));

test('changing publication status reviews stale pages and leaves hand edits alone',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'journal');
  const entry='src/pages/team.html';
  writeFileSync(join(cwd,entry),read(cwd,entry)+'\n<!-- manual -->');
  await page.reload();
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await click(page,'内容集合');
  await field(page,'文章文件').selectOption('content/field.md');
  // Deliver the preview between pointerdown and pointerup. The action
  // must stay under the pointer even if the article is taller than the form.
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  await page.route(studio+'work/content',async r=>{
    if(r.request().postDataJSON().source?.includes('draft: true'))await held;
    await r.continue();
  });
  await field(page,'文章草稿 · 不发布').check();
  const button=page.getByRole('button',{name:'生成并审阅',exact:true});
  await button.hover();
  const before=await button.boundingBox();
  await page.mouse.down();
  release();
  await expect(page.locator('#content article')).toContainText('来自现场');
  const after=await button.boundingBox();
  await page.mouse.up();
  expect(after.y).toBeCloseTo(before.y,0);
  await expect(page.locator('#actions .primary')).toHaveText('确认写入并构建');
  await expect(page.locator('#content')).toContainText('src/pages/field.html');
  expect(existsSync(join(cwd,'src/pages/field.html'))).toBe(true);
  await click(page,'确认写入并构建');
  await expect(page.locator('#log')).toContainText('构建完成');
  expect(existsSync(join(cwd,'src/pages/field.html'))).toBe(false);
  expect(existsSync(join(cwd,'src/pages/page-2.html'))).toBe(false);
  expect(read(cwd,'src/feed.xml')).not.toContain('/field.html');
  expect(read(cwd,entry)).toContain('<!-- manual -->');
}));

test('native content publication stages changes, protects manual files and skips unchanged pages',async({page})=>minimal(async(studio,app,cwd)=>{
  const {binary,root}=await import('../compiler/src/native.mjs');
  const {execFileSync}=await import('node:child_process');
  const cli=(...flags)=>JSON.parse(execFileSync(binary,['--ui-root',root,'content','--json',...flags],{cwd,env:{...process.env,PATH:''},stdio:'pipe'}));
  await setup(page,studio,'journal');
  const offline=join(cwd,'..','offline');
  for(const file of ['src','netbaui.config.json'])cpSync(join(cwd,file),join(offline,file),{recursive:true});
  cwd=offline;
  const entry='src/content/field.md';
  const path='src/pages/field.html';
  const old=read(cwd,path);
  const edit=value=>writeFileSync(join(cwd,entry),value);
  const original=read(cwd,entry);
  expect(cli().changes).toEqual([]);
  cli('--write');
  const untouched=()=>statSync(join(cwd,'dist/team.html')).mtimeMs;
  const before=untouched();
  edit(original+'\n**New** text\n');
  expect(cli().changes.map(c=>c.file).sort()).toEqual(['src/application.json',path]);
  expect(read(cwd,path)).toBe(old);
  const publish=()=>JSON.parse(execFileSync(binary,['--ui-root',root,'publish','--json'],{cwd,env:{...process.env,PATH:''},stdio:'pipe'}));
  const {rebuilt,verified}=publish();
  expect(verified).toBe(true);
  expect(rebuilt).toContain('pages/field.html');
  expect(untouched()).toBe(before);
  expect(read(cwd,path)).toContain('<strong>New</strong>');
  expect(cli('--write').changes).toEqual([]);
  edit(original.replace('slug: field','slug: field\ndraft: true'));
  cli('--write');
  expect(existsSync(join(cwd,path))).toBe(false);
  expect(read(cwd,'src/sitemap.xml')).not.toContain('/field.html');
  edit(original.replace('slug: field','slug: news-new'));
  cli('--write');
  expect(read(cwd,'src/application.routes.json')).toContain('news-new.html');
  writeFileSync(join(cwd,'src/pages/news-new.html'),'<!-- code -->');
  edit(original);
  expect(()=>cli('--write')).toThrow();
  expect(()=>publish()).toThrow();
  expect(read(cwd,'src/pages/news-new.html')).toBe('<!-- code -->');
  expect(existsSync(join(cwd,path))).toBe(false);
}));

test('the running Studio rebuilds a changed article without unrelated pages',async({page})=>minimal(async studio=>{
  await setup(page,studio,'journal');
  await page.reload();
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#application').click();
  await click(page,'内容集合');
  const md=field(page,'Markdown');
  await field(page,'文章文件').selectOption('content/field.md');
  await md.fill(await md.inputValue()+'\n\nNew paragraph');
  await click(page,'生成并审阅');
  const saved=page.waitForResponse(r=>r.url()===studio+'apply');
  await click(page,'确认写入并构建');
  const response=await (await saved).json();
  expect(response.rebuilt).toEqual(['pages/field.html']);
}));

test('a published CSR view decodes empty bodies, malformed JSON and ignores superseded loads',async({page})=>minimal(async(studio,app)=>{
  await setup(page,studio,'company',async()=>{
    await click(page,'路由与布局');
    await click(page,'新增路由');
    const box=page.locator('#content details').last();
    await field(box,'模块名').fill('cart');
    await field(box,'匹配路径').fill('/console/cart/:id');
    await field(box,'渲染方式').selectOption('csr');
    await field(box,'数据接口').fill('/api/cart');
  });
  let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/cart?*',async r=>{
    const id=new URL(r.request().url()).searchParams.get('id');
    if(id==='slow')await delayed;
    const status=Number(id) || 200;
    await r.fulfill({status,contentType:'application/json',body:id==='bad'?'{':id==='slow' || id==='ok'?JSON.stringify({id}):''});
  });
  await page.route(app+'cart/*',async r=>r.fulfill({response:await page.request.get(app+'cart.html')}));
  await page.goto(app+'cart/bad');
  const view=page.locator('[data-route]');
  await expect(view).toHaveText('响应格式错误');
  const visit=id=>page.evaluate(id=>{
    history.pushState({},'',id);
    dispatchEvent(new PopStateEvent('popstate'));
  },id);
  for(const [id,message] of [['204',''],['503','HTTP 503'],['200','']]){
    await visit(id);
    await expect(view).toHaveText(message);
  }
  const started=page.waitForRequest('**/api/cart?id=slow');
  await visit('slow');
  await started;
  await visit('ok');
  try { await expect(view).toContainText('ok'); } finally {release();}
  await expect(view).not.toContainText('slow');
}));

test('SQLite release reconciles a committed HTTP write after the connection drops',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'inventory',async()=>{
    await click(page,'登录与权限');
    await field(page,'启用服务端会话').check();
    await field(page,'过账按钮').fill('admin');
  });
  await deliver(page,true);
  const {spawn}=await import('node:child_process');
  const {once}=await import('node:events');
  const {createInterface}=await import('node:readline');
  const host=spawn('python3',['-B','-u','-c',`
import secrets, sys
from pathlib import Path
from server import initialize, create_account, serve
root = Path(sys.argv[1])
db = root / 'ledger.sqlite'
initialize(db)
password = secrets.token_urlsafe()
create_account(db, 'operator', 'admin', password)
print(password)
serve(db, root / 'release-server', 0)
`,cwd],{cwd:'examples/inventory',stdio:['ignore','pipe','inherit']});
  try{
    const lines=createInterface({input:host.stdout})[Symbol.asyncIterator]();
    const password=(await lines.next()).value;
    const url=(await lines.next()).value;
    await page.goto(url+'login.html');
    await page.locator('input[name=username]').fill('operator');
    await page.locator('input[name=password]').fill(password);
    await click(page,'登录');
    await expect(page.locator('[data-user]')).toHaveText('operator');
    const headers={Origin:new URL(url).origin};
    for(const [path,data] of [['categories',{name:'Tea'}],['suppliers',{name:'Farm'}],
      ['products',{name:'Green',price:'0.10',category:'Tea'}],['products',{name:'Black',price:'1.15',category:'Tea'}]]){
      expect((await page.request.post(url+'api/'+path,{data,headers})).status()).toBe(201);
    }
    await page.goto(url+'purchase.html');
    await page.locator('#supplier').selectOption('1');
    for(const [id,qty] of [['1','2'],['2','3']]){
      await page.locator('#product').selectOption(id);
      await page.locator('#qty').fill(qty);
      await page.locator('#add button').click();
    }
    await expect(page.locator('#lines tfoot')).toContainText('3.65');
    let committed;
    await page.route(url+'api/orders',async route=>{
      committed=(await route.fetch()).status();
      await route.abort('connectionclosed');
    },{times:1});
    await page.locator('#submit').click();
    await expect(page.locator('#receipt')).toBeEnabled();
    expect(committed).toBe(201);
    await page.reload();
    await expect(page.locator('#lines tbody tr')).toHaveCount(2);
    await page.locator('#receipt').click();
    await expect(page.locator('#lines tbody tr')).toHaveCount(0);
    const receipts=await (await page.request.get(url+'api/orders')).json();
    expect(receipts.items).toHaveLength(1);
    expect(receipts.items[0].total).toBe('3.65');
    const reads=[];
    page.on('request',req=>{
      if(req.method()==='GET' && req.url().startsWith(url+'api/orders?'))reads.push(new URL(req.url()).searchParams.get('view'));
    });
    await page.goto(url+'orders.html');
    await expect(page.locator('#master tbody')).toContainText('Farm');
    await page.locator('#term').fill('Farm');
    await page.locator('#kind').selectOption('purchase');
    await click(page,'查询');
    await expect(page.locator('#master tbody')).toContainText('Farm');
    await expect(page.locator('#term')).toHaveValue('Farm');
    expect(reads).toEqual(['page','page']);
    await page.locator('#master tbody input').first().check();
    await expect(page.locator('#detail tbody')).toContainText('Black');
    expect(reads).toEqual(['page','page','detail']);
    await page.goto(url+'report.html');
    await expect(page.locator('#qty')).toHaveText('5');
    await expect(page.locator('#value')).toHaveText('3.65');
    await page.locator('#by-category').click();
    await expect(page.locator('#category-totals')).toContainText('Tea');
    await expect(page.locator('#category-totals')).toContainText('3.65');
    const tab=await page.context().newPage();
    await tab.goto(url+'sale.html');
    await tab.locator('#product').selectOption('1');
    await tab.locator('#qty').fill('2');
    await tab.locator('#add button').click();
    await expect(tab.locator('#lines input')).toHaveValue('2');
    await tab.route(url+'api/orders',async route=>{
      const data=route.request().postDataJSON();
      data.lines[0].qty=1;
      expect((await page.request.post(url+'api/orders',{headers,data})).status()).toBe(201);
      await route.continue();
    },{times:1});
    await tab.locator('#submit').click();
    await expect(tab.locator('#pending')).toContainText('冲突');
    await tab.close();
    await page.goto(url+'sale.html');
    await expect(page.locator('#pending')).toContainText('冲突');
    await expect(page.locator('#submit')).toBeDisabled();
    await page.locator('#receipt').click();
    await expect(page.locator('[data-feedback]')).toContainText('冲突');
    await expect(page.locator('#lines input')).toHaveValue('2');
    await expect(page.locator('#compare')).toContainText('原单');
    await expect(page.locator('#copy')).toBeDisabled();
    await page.locator('#checked').check();
    await page.locator('#copy').click();
    await expect(page.locator('#drafts option')).toHaveCount(2);
    await expect(page.locator('#drafts')).toContainText('已归档');
    await expect(page.locator('#lines input')).toHaveValue('2');
    await expect(page.locator('#submit')).toBeEnabled();
    await page.locator('#blank').click();
    await expect(page.locator('#lines tbody tr')).toHaveCount(0);
    await expect(page.locator('#drafts option')).toHaveCount(3);
    expect((await (await page.request.get(url+'api/stock?view=summary')).json()).items[0].qty).toBe(4);
  }finally{
    if(host.exitCode===null && !host.signalCode){
      host.kill();
      await once(host,'exit');
    }
  }
}));

test('recover a partially applied operation and refuse to overwrite later edits',async({request})=>minimal(async(studio,app,cwd)=>{
  const headers=await studioHeaders(studio);
  const post=(name,data={})=>request.post(studio+name,{headers,data});
  const json=async(...args)=>{
    const response=await post(...args);
    expect(response.ok(),await response.text()).toBeTruthy();
    return response.json();
  };
  const {revision}=await json('work/tree');
  const original=read(cwd,'src/pages/index.html');
  const {digest}=await json('work/read',{entry:'pages/index.html'});
  const edits=[{entry:'pages/index.html',text:original+'\n<!-- saved -->',digest},{entry:'pages/extra.css',text:'p{color:red}'}];
  const plan=await json('work/plan',{revision,edits});
  await json('apply',{id:plan.id});
  const [{id}]=await json('work/history');
  const path=key=>join(cwd,'.netbaui/history',key+'.json');
  renameSync(path(id),path(id+'.pending'));
  writeFileSync(join(cwd,'src/pages/index.html'),original);
  const operation={kind:'restore',id:id+'.pending'};
  const undo=await json('work/plan',{revision,operation});
  expect(undo.changes.map(c=>c.file)).toEqual(['src/pages/extra.css']);
  writeFileSync(join(cwd,'src/pages/extra.css'),'/* manual */');
  expect((await post('apply',{id:undo.id})).ok()).toBeFalsy();
  expect((await post('work/plan',{revision,operation})).ok()).toBeFalsy();
  expect(read(cwd,'src/pages/extra.css')).toBe('/* manual */');
  writeFileSync(join(cwd,'src/pages/extra.css'),edits[1].text);
  const fresh=await json('work/plan',{revision,operation});
  await json('apply',{id:fresh.id});
  expect(existsSync(join(cwd,'src/pages/extra.css'))).toBe(false);
  expect(read(cwd,'src/pages/index.html')).toBe(original);
}));

test('two tabs editing one draft cannot replace each other or submit stale lines',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'inventory');
  const second=await page.context().newPage();
  await page.context().route('**/api/stock',r=>r.fulfill({json:{items:[{id:1,name:'Tea',price:'1.05'}]}}));
  await page.goto(app+'sale.html');
  await page.locator('#product').selectOption('1');
  await page.locator('#add button').click();
  await expect(page.locator('#drafts option')).toContainText(['草稿']);
  await second.goto(app+'sale.html');
  await expect(second.locator('#lines input')).toHaveValue('1');
  await page.locator('#lines input').fill('2');
  await page.reload();
  await expect(page.locator('#lines input')).toHaveValue('2');
  await second.locator('#lines input').fill('3');
  await expect(second.locator('#pending')).toContainText('其他窗口');
  await expect(second.locator('#submit')).toBeDisabled();
  await second.close();
  await page.reload();
  await expect(page.locator('#lines input')).toHaveValue('2');
}));

test('registered handwritten page renames and selective component forks are reviewed atomically',async({page,request})=>minimal(async(studio,app,cwd)=>{
  writeFileSync(join(cwd,'src/pages/office.html'),'<!doctype html><html lang="en"><head><title>Office</title></head><body>Office</body></html>');
  await setup(page,studio,'company');
  const headers=await studioHeaders(studio);
  const post=async(name,data={})=>{
    const response=await request.post(studio+name,{data,headers});
    expect(response.ok(),await response.text()).toBeTruthy();
    return response.json();
  };
  const {revision}=await post('work/tree');
  const plan=await post('work/plan',{revision,operation:{kind:'move',from:'pages/office.html',to:'pages/branch.html'}});
  expect(plan.changes.map(c=>c.file)).toContain('src/sitemap.xml');
  await post('apply',{id:plan.id});
  expect(read(cwd,'src/sitemap.xml')).toContain('/branch.html');
  expect(read(cwd,'src/application.routes.json')).not.toContain('office.html');
  const entry='components/product-card.html',to='components/product-card-v2-0-0.html';
  const text=read(cwd,'src/'+entry);
  const [owner]=(await post('work/uses'))[entry];
  const edits=await post('work/retarget',{entry,to,owners:[owner]});
  expect(edits[0].text).toContain('product-card-v2-0-0.html');
  const next=await post('work/plan',{revision,version:'2.0.0',edits:[{entry:to,text:text.replace('<h3>','<h3 class="new">')},
    ...edits.map(e=>({entry:e.entry,digest:e.file.digest,text:e.text}))]});
  const original=read(cwd,'src/'+owner);
  writeFileSync(join(cwd,'src/'+owner),original+'<!-- later -->');
  expect((await request.post(studio+'apply',{headers,data:{id:next.id}})).ok()).toBeFalsy();
  expect(existsSync(join(cwd,'src/'+to))).toBe(false);
  expect(read(cwd,'src/'+entry)).toBe(text);
  expect(read(cwd,'src/'+owner)).toContain('later');
  writeFileSync(join(cwd,'src/content/field.md'),read(cwd,'src/content/field.md')+'\nNew article text');
  const stale=await request.post(studio+'work/deliver',{headers,data:{revision}});
  expect(stale.ok()).toBeFalsy();
  expect((await stale.json()).error).toContain('publish');
}));
