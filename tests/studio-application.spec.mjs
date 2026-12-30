import {test,expect} from '@playwright/test';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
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

test('company pages compile reusable cards and export standalone HTML and feeds',async({page})=>minimal(async(studio,app,cwd)=>{
  await setup(page,studio,'company');
  await deliver(page);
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
    await md.fill(await md.inputValue()+'\n<script>alert(1)</script>');
    await expect(page.locator('#content article')).toContainText('<script>');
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
