import {test,expect} from '@playwright/test';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {workspace} from './studio-workspace.mjs';
import {emit,parseModule} from '../compiler/rust/src/dev/studio/data-source.js';

test.use({javaScriptEnabled:true});
const minimal=fn=>workspace(fn,'minimal');
const root=cwd=>join(cwd,'src/pages/index.html');
const html=body=>'<!doctype html><html lang="en"><head><title>Stock</title></head><body>'+body+'</body></html>';
const state=(name,value)=>({name,type:'state',value});
const bind=(source,target,kind='text',options={})=>({target,kind,source,...options});
const property=(page,name)=>page.getByLabel(name,{exact:true});
const apply=async page=>{await page.locator('#actions .primary').click();await expect(page.locator('#modal')).not.toBeVisible();};
async function build(page,studio,cwd,body,sources,bindings,events=[]){
  const file=root(cwd);
  writeFileSync(file,html(body+'<script type="module" src="./index.html.data.js"></script>'));
  writeFileSync(file+'.data.js',emit({sources,bindings,events}));
  await page.goto(studio+'workbench');
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
}

test('mapping preserves names, grouped values, disabled controls and repeat row identity',async({page})=>minimal(async(studio,app,cwd)=>{
  const form='<form id="record"><input name="type" type="radio" value="A"><input name="type" type="radio" value="B">'+
    '<input name="tag" type="checkbox" value="yes"><input name="tag" type="checkbox" value="no"><input name="flag" type="checkbox">'+
    '<input name="names"><input name="names" value="locked" disabled><input name="names"><input name="qty" type="number" value="7">'+
    '<select name="items" multiple><option>a</option><option>b</option><option>c</option></select>'+
    '<input name="elements"><input name="pin" type="password" value="unchanged"></form>';
  const controls='<form><input id="x" type="radio" name="grade" value="X"><input id="y" type="radio" name="grade" value="Y">'+
    '<input name="sizes" id="s" type="checkbox" value="S"><input name="sizes" id="m" type="checkbox" value="M">'+
    '<select multiple id="items"><option>a</option><option>b</option><option>c</option></select><input id="num" type="number"></form>'+
    '<form id="lines"></form><output id="out"></output><output id="mark"></output><output id="tags"></output><output id="selected"></output><output id="total"></output>';
  const values={type:'B',flag:true,tag:['yes'],names:['first','second'],qty:null,items:['a','c'],elements:'native',pin:'ignored'};
  const sources=[state('record',values),state('grade','Y'),state('sizes',['M']),state('items',['b','c']),state('num',0),
    {...state('lines',[{qty:1},{qty:2}]),fields:[{name:'qty',kind:'integer'}]},
    {name:'total',type:'derived',from:'lines',select:'qty',compute:'sum'}];
  const bindings=[bind('record','record','form'),bind('grade','x','value'),bind('sizes','s','value'),bind('items','items','value'),bind('num','num','value'),
    bind('lines','lines','repeat',{key:'qty',writeBack:true}),bind('total','total'),bind('num','out'),bind('grade','mark'),bind('sizes','tags'),bind('items','selected')];
  await build(page,studio,cwd,form+controls,sources,bindings);
  await page.goto(app+'index.html');
  await expect(page.locator('#total')).toHaveText('3');
  const data=await page.locator('#record').evaluate(form=>[...new FormData(form)]);
  expect(data).toEqual([['type','B'],['tag','yes'],['flag','on'],['names','first'],['names','second'],['qty',''],['items','a'],['items','c'],['elements','native'],['pin','unchanged']]);
  await expect(page.locator('#record :disabled')).toHaveValue('locked');
  await expect(page.locator('#record input').first()).toHaveValue('A');
  await expect(page.locator('#y')).toBeChecked();
  await page.locator('#x').check();
  await expect(page.locator('#mark')).toHaveText('X');
  await page.locator('#s').check();
  await expect(page.locator('#tags')).toHaveText('S,M');
  await expect(page.locator('#items')).toHaveValues(['b','c']);
  await page.locator('#items').selectOption(['a','c']);
  await expect(page.locator('#selected')).toHaveText('a,c');
  await expect(page.locator('#num')).toHaveValue('0');
  await page.locator('#num').fill('');
  await expect(page.locator('#out')).toHaveText('');
  const first=page.locator('#lines input').first();
  const handle=await first.elementHandle();
  await first.fill('9');
  await expect(page.locator('#total')).toHaveText('11');
  expect(await handle.evaluate(el=>el.isConnected)).toBe(true);
}));

test('project API shared review, grouped undo and typed import in an actual build',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=root(cwd),shared=join(cwd,'src/scripts/data-contracts.ts');
  writeFileSync(file,html('<span id="product">Pick</span>'));
  await page.goto(studio+'workbench');
  await page.locator('#data-center').click();
  await property(page,'数据类型').selectOption('api');
  await page.getByText('导入 / 同步 OpenAPI 或 Swagger',{exact:true}).click();
  await property(page,'接口文档').setInputFiles({name:'products.json',mimeType:'application/json',buffer:readFileSync(new URL('./fixtures/products.json',import.meta.url))});
  await page.getByText('解析接口文档',{exact:true}).click();
  await page.getByText('使用接口映射',{exact:true}).click();
  await page.getByText('项目接口与公共参数',{exact:true}).click();
  await property(page,'共享接口名').fill('products');
  await property(page,'公共查询参数').fill('{"locale":"zh"}');
  await page.getByText('保留项目接口',{exact:true}).click();
  await expect(page.locator('#content')).toContainText('已加入本次审阅');
  await apply(page);
  await expect(page.locator('#tabs')).toContainText('data-contracts.ts');
  await page.locator('#undo').click();
  await expect(page.locator('#tabs')).not.toContainText('data-contracts.ts');
  await page.locator('#redo').click();
  await page.frameLocator('#canvas').locator('#product').click();
  await page.locator('#inspect').getByText('数据绑定',{exact:true}).click();
  await property(page,'绑定路径').fill('0.name');
  await apply(page);
  await page.locator('#save').click();
  await apply(page);
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(existsSync(shared)).toBe(true);
  expect(readFileSync(shared,'utf8')).toMatch(/export type productsRow/);
  expect(parseModule(readFileSync(file+'.data.js','utf8')).model.sources[0].contract).toBe('products');
  await page.route('**/products?locale=zh',r=>r.fulfill({json:{data:{items:[{name:'Tea'}]}}}));
  await page.goto(app+'index.html');
  await expect(page.locator('#product')).toHaveText('Tea');
}));

test('route transitions, master selection, accurate totals and coalesced dependencies',async({page})=>minimal(async(studio,app,cwd)=>{
  const rows=[{id:1,p:'-2.50'},{id:2,p:'-3.25'},{id:3,p:'6.05'}];
  const routes=[{path:'#/stock/:id',name:'stock',title:'Warehouse',params:[{name:'id',kind:'integer'}]}];
  const derived={type:'derived',from:'items',sort:'p',select:'p',compute:'sum',precision:2,exact:true,size:2};
  const sources=[{name:'route',type:'route',routes},state('items',rows),state('picked',null),
    {...derived,name:'all',beforePage:true},{...derived,name:'page'},
    {type:'derived',name:'row',from:'items',filter:'id',filterValue:'$picked',equal:true},
    {type:'api',name:'info',method:'GET',url:'/inventory',params:{id:'$route.params.id'},debounce:25}];
  const bindings=[bind('route','err','show',{path:'name',equals:'notFound'}),bind('route','path','text',{path:'params.id'}),
    bind('page','page'),bind('all','all'),bind('items','master','table',{key:'id,p',selection:'picked',rowKey:'id'}),bind('row','detail','text',{path:'0.p'}),bind('info','response')];
  const requests=[];
  await page.route(/\/inventory(\?|$)/,r=>{const id=new URL(r.request().url()).searchParams.get('id');requests.push(id);return r.fulfill({json:id});});
  await build(page,studio,cwd,'<section id="err">404</section><span id="path"></span><span id="all"></span><span id="page"></span><table id="master"></table><p id="detail"></p><p id="response"></p>',sources,bindings);
  await page.goto(app+'index.html#/stock/2');
  await expect(page.locator('#response')).toHaveText('2');
  await expect(page.locator('#err')).toBeHidden();
  await expect(page.locator('#page')).toHaveText('-5.75');
  await expect(page.locator('#all')).toHaveText('0.30');
  await page.locator('#master tbody input').first().check();
  await expect(page.locator('#detail')).toHaveText('-2.50');
  await page.evaluate(()=>{location.hash='/stock/3';location.hash='/stock/4';});
  await expect(page.locator('#response')).toHaveText('4');
  expect(requests).toEqual(['2','4']);
  await page.evaluate(()=>{location.hash='/bad';});
  await expect(page.locator('#err')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#err')).toBeHidden();
  await expect(page).toHaveTitle('Warehouse');
}));

test('empty and malformed writes, business failures and stale completion cannot replay or commit',async({page})=>minimal(async(studio,app,cwd)=>{
  const sources=[state('outcome',''),{name:'save',type:'api',method:'POST',url:'/orders',path:'data'},
    {name:'checked',type:'api',method:'POST',url:'/business',successPath:'ok',successValue:true}];
  const events=['save','checked'].map(target=>({target,on:'click',policy:'ignore',steps:[{kind:'request',target}],success:[{kind:'set',target:'outcome',value:'done'}],failure:[{kind:'set',target:'outcome',value:'$result'}]}));
  events.push({target:'search',on:'input',policy:'latest',steps:[{kind:'call',target:'./hook.ts',value:'load'}],success:[{kind:'set',target:'outcome',value:'$result'}],failure:[]});
  writeFileSync(join(cwd,'src/pages/hook.ts'),'export async function load({event,set}){ const v=event.target.value; if(v==="old") await new Promise(resolve=>document.addEventListener("release",resolve,{once:true})); set("outcome",v);return v;}');
  await build(page,studio,cwd,'<button id="save">Submit</button><button id="checked">Check</button><input id="search"><span id="result"></span>',sources,[bind('outcome','result')],events);
  let calls=0;
  await page.route('**/orders',r=>r.fulfill(++calls===1?{status:201,body:''}:{status:200,contentType:'application/json',body:'{'}));
  await page.route('**/business',r=>r.fulfill({json:{ok:false,message:'Rejected'}}));
  await page.goto(app+'index.html');
  const result=page.locator('#result');
  await page.locator('#save').evaluate(el=>{el.click();el.click();});
  await expect(result).toHaveText('done');
  expect(calls).toBe(1);
  await page.locator('#save').click();
  await expect(result).not.toHaveText('done');
  expect(calls).toBe(2);
  await page.locator('#checked').click();
  await expect(result).toHaveText('Rejected');
  await page.locator('#search').fill('old');
  await page.locator('#search').fill('new');
  await expect(result).toHaveText('new');
  await page.evaluate(()=>document.dispatchEvent(new Event('release')));
  await expect(result).toHaveText('new');
}));

test('stock ledger, purchase posting and reports use the same contract across pages',async({page})=>minimal(async(studio,app,cwd)=>{
  const {inventory}=await import('./fixtures/inventory.mjs');
  inventory(cwd);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack || e.message));
  const orders=[],stock=[{id:1,name:'Tea',qty:10,price:'1.05',value:'10.50',category:'Beverage'}];
  let sends=0;
  await page.route('**/api/*',async route=>{
    const r=route.request(),key=new URL(r.url()).pathname.slice(5);
    if(r.method()==='POST'){
      sends++;
      const {kind,lines,supplier}=r.postDataJSON();
      if(!lines.length)return route.fulfill({status:422,json:{message:'Missing lines'}});
      expect(kind).toBe('purchase');
      expect(supplier).toBe('4');
      expect(lines[0].qty).toBe(2);
      orders.push({id:1,kind:'采购',total:'2.10',lines:[{...lines[0],amount:'2.10'}]});
      stock[0].qty+=2;
      stock[0].value='12.60';
      return route.fulfill({status:201,body:''});
    }
    await route.fulfill({json:{items:({stock,suppliers:[{id:4,name:'Trade'}],orders})[key]}});
  });
  await page.goto(studio+'workbench');
  await expect(page.locator('#data-center')).toBeEnabled();
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
  // Reopen through the page dialog with no selected canvas element.
  // A text node precedes the bound input in the parsed node array.
  await page.locator('[data-pane=pages]').click();
  await page.locator('#items [title="pages/stock.html"]').click();
  await expect(page.locator('#tabs .current')).toContainText('stock.html');
  await page.locator('#data-center').click();
  await page.locator('.data-index').getByText('search · 表单双向值',{exact:true}).click();
  await page.getByText('保留并继续',{exact:true}).click();
  await expect(page.locator('#content [role=alert]')).toHaveText('');
  await page.keyboard.press('Escape');
  await page.goto(app+'index.html');
  await expect(page.locator('script')).toHaveCount(0);
  await page.goto(app+'purchase.html');
  await page.locator('#supplier').selectOption('4');
  await page.locator('#product').selectOption('1');
  await page.locator('#qty').fill('2');
  await page.locator('#add button').click();
  await expect(page.locator('#lines')).toContainText('Tea');
  await page.locator('#submit').click();
  await expect(page.locator('[data-feedback]')).toHaveText('单据已过账');
  expect(sends).toBe(1);
  await page.goto(app+'orders.html#/order/1');
  await expect(page.locator('#detail')).toContainText('2.10');
  await page.goto(app+'report.html');
  await expect(page.locator('#value')).toHaveText('12.60');
  await expect(page.locator('#qty')).toHaveText('12');
  await expect(page.locator('#sales')).toHaveText('0.00');
  await expect(page.locator('#avg')).toHaveText('1.05');
  expect(errors).toEqual([]);
}));

test('schema-driven DataForm round trips number and checkbox values',async({page})=>minimal(async(studio,app,cwd)=>{
  const fields=[{name:'qty',label:'Quantity',kind:'integer',place:'body',required:true,min:1},
    {name:'stocked',label:'Available',kind:'boolean',place:'body'}];
  const sources=[state('draft',{qty:3,stocked:true}),{name:'save',type:'api',method:'POST',url:'/save',fields,
    body:{qty:'$draft.qty',stocked:'$draft.stocked'}}];
  const bindings=[bind('draft','entry','form',{fieldsFrom:'save',writeBack:true}),bind('draft','amount','text',{path:'qty'})];
  const posts=[];
  await page.route('**/save',r=>{posts.push(r.request().postDataJSON());return r.fulfill({status:201});});
  await build(page,studio,cwd,'<form id="entry"></form><p id="amount"></p><button id="post">Save</button>',sources,bindings,
    [{target:'post',on:'click',steps:[{kind:'request',target:'save'}],success:[],failure:[]}]);
  await page.goto(app+'index.html');
  await expect(page.locator('input[type=number]')).toHaveValue('3');
  await expect(page.locator('input[type=checkbox]')).toBeChecked();
  await page.locator('input[type=number]').fill('7');
  await expect(page.locator('#amount')).toHaveText('7');
  await page.locator('input[type=checkbox]').uncheck();
  await page.locator('#post').click();
  await expect.poll(()=>posts).toEqual([{qty:7,stocked:false}]);
}));

test('bulk adapter retries only rejected rows and accepts an empty receipt',async({page})=>minimal(async(studio,app)=>{
  await page.goto(studio);
  await expect(page.locator('main')).not.toHaveAttribute('aria-busy','true');
  await page.locator('#file').setInputFiles({name:'products.json',mimeType:'application/json',buffer:readFileSync(new URL('./fixtures/products.json',import.meta.url))});
  await expect(page.locator('#source')).toHaveText('products.json');
  await page.locator('#designer').getByText('操作按钮',{exact:true}).click();
  await property(page,'启用 deleteProduct').check();
  await page.locator('#designer').getByText('表格列',{exact:true}).click();
  await page.locator('.grid-tools summary').click();
  await property(page,'批量删除接口').selectOption('deleteProduct');
  await property(page,'后端批量路径').fill('/products/batch-delete');
  await property(page,'详情链接参数').fill('id');
  await property(page,'详情历史记录').selectOption('replace');
  await page.locator('#review').click();
  await page.locator('#apply').click();
  await expect(page.locator('#status')).toContainText('构建成功');
  let items=[{id:1,name:'Tea'},{id:2,name:'Coffee'}];
  const requests=[];
  await page.route(/\/products\?.+$/,r=>r.fulfill({json:{data:{items,total:items.length}}}));
  await page.route('**/products/batch-delete',r=>{
    requests.push(r.request().postDataJSON());
    items=items.slice(1);
    return r.fulfill(items.length?{json:{failed:[2]}}:{status:204});
  });
  await page.goto(app+'products/');
  await expect(page.locator('tbody')).toContainText('Coffee');
  await page.route('**/products/1',r=>r.fulfill({json:items[0]}));
  const historySize=await page.evaluate(()=>history.length);
  await page.locator('tbody tr').first().locator('button').first().click();
  await page.getByRole('menuitem',{name:'详情',exact:true}).click();
  await expect(page).toHaveURL(/\?id=1$/);
  expect(await page.evaluate(()=>history.length)).toBe(historySize);
  await page.reload();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('Tea');
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  await expect(page).not.toHaveURL(/\?id=1$/);
  for(const check of await page.locator('tbody input[type=checkbox]').all())await check.check();
  page.on('dialog',d=>d.accept());
  await page.getByRole('button',{name:'批量删除',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'失败 1 条'})).toBeVisible();
  await page.getByRole('button',{name:'重试失败项'}).click();
  await expect(page.locator('tbody')).not.toContainText('Coffee');
  expect(requests).toEqual([{ids:[1,2]},{ids:[2]}]);
  await page.goto(app+'index.html');
  await expect(page.locator('body')).toBeVisible();
}));

test('nested form fields preserve quoted money and block invalid partial edits before a write',async({page})=>minimal(async(studio,app,cwd)=>{
  const fields=[{name:'qty',kind:'integer',place:'body',required:true},
    {name:'lines',kind:'array',place:'body',minItems:1,required:true,items:{name:'item',kind:'object',fields:[
      {name:'price',kind:'decimal',required:true},{name:'count',kind:'integer',required:true,min:1}
    ]}}];
  const sources=[state('record',{qty:2,lines:[{price:'0.10',count:1}]}),
    {name:'create',type:'api',method:'POST',url:'/basket',fields,body:{qty:'$record.qty',lines:'$record.lines'}}];
  const writes=[];
  await page.route('**/basket',r=>{writes.push(r.request().postDataJSON());return r.fulfill({status:201});});
  await build(page,studio,cwd,'<form id="form"></form><button id="save">Save</button>',sources,
    [bind('record','form','form',{fieldsFrom:'create',writeBack:true})],
    [{target:'save',on:'click',steps:[{kind:'request',target:'create'}],success:[],failure:[]}]);
  await page.goto(app+'index.html');
  const lines=page.locator('textarea'),qty=page.locator('input[name=qty]');
  await expect(lines).toHaveValue(/"0.10"/);
  await lines.fill('[{"price":"0.99","count":"1e-324"}]');
  await page.locator('#save').press('Enter');
  await expect(lines).toBeFocused();
  await lines.fill('[{"price":"9007199254740993.01","count":"3"}]');
  await qty.fill('9007199254740991.1');
  await page.locator('#save').press('Enter');
  await expect(qty).toBeFocused();
  await qty.fill('4');
  await page.locator('#save').press('Enter');
  await expect.poll(()=>writes).toEqual([{qty:4,lines:[{price:'9007199254740993.01',count:3}]}]);
}));

test('two editable detail states validate linked fields, distinct rows and exact totals',async({page})=>minimal(async(studio,app,cwd)=>{
  const columns=[
    {name:'sku',kind:'string',options:['A','B'],unique:true,required:true},
    {name:'limit',kind:'integer'},{name:'qty',kind:'integer',atMost:'limit',total:true,required:true},
    {name:'price',kind:'decimal'},{name:'due',kind:'date'},{name:'active',kind:'boolean'},
    {name:'cost',kind:'decimal',op:'multiply',left:'qty',right:'price',total:true}
  ];
  const row={sku:'A',qty:1,limit:3,price:'0.10',active:true};
  await build(page,studio,cwd,'<table id="a"></table><table id="b"></table><output id="sum"></output>',
    [state('a',[row,{...row,sku:'B'}]),state('b',[row])],
    [bind('a','a','details',{columns}),bind('b','b','details',{columns}),bind('a','sum','text',{path:'0.cost'})]);
  await page.goto(app+'index.html');
  await expect(page.locator('#sum')).toHaveText('0.10');
  const qty=page.locator('#a [aria-label="qty · 1"]');
  await qty.fill('5');
  await expect(qty).toHaveAttribute('aria-invalid','true');
  await qty.fill('2');
  await expect(page.locator('#sum')).toHaveText('0.20');
  await expect(page.locator('#a tfoot')).toContainText('0.30');
  await expect(page.locator('#b tfoot')).toContainText('0.10');
  const sku=page.locator('#a select').last();
  await sku.selectOption('A');
  await expect(sku).toHaveAttribute('aria-invalid','true');
  await sku.selectOption('B');
  await expect(sku).not.toHaveAttribute('aria-invalid','true');
  await page.locator('#a tbody button').last().click();
  await expect(page.locator('#a tfoot')).toContainText('0.20');
}));

test('visual expression preview and ordered branches use real GETs and the runtime scheduler',async({page})=>minimal(async(studio,app,cwd)=>{
  writeFileSync(join(cwd,'src/pages/list.html'),html('first'));
  writeFileSync(join(cwd,'src/pages/report.html'),html('second'));
  const sources=[state('qty',3),state('unit','0.10'),state('done',''),
    {type:'derived',name:'cost',from:'qty',expression:'multiply',operand:'$unit',precision:2,compute:'raw'},
    {type:'derived',name:'small',from:'cost',expression:'less',operand:'1'},
    ...['list','report'].map(name=>({type:'api',method:'GET',name,manual:true,url:'/console/'+name+'.html',responseType:'text'}))];
  await build(page,studio,cwd,'<input id="num" type="number"><output id="cost">0</output><button id="run">Check</button><p id="done">—</p><meter id="meter" max="10"></meter>',sources,
    [bind('qty','num','value'),bind('cost','cost'),bind('done','done'),bind('qty','meter','meter')],
    [{target:'run',on:'click',policy:'ignore',steps:[{kind:'parallel',targets:['list','report'],when:'small'},
      {kind:'set',target:'done',value:'$result.1',when:'small'},{kind:'set',target:'done',value:'large',when:'small',unless:true}],
      success:[],failure:[{kind:'message',value:'$result'}]}]);
  await page.locator('#data-center').click();
  await page.locator('.data-index button').filter({hasText:/^cost$/}).click();
  await expect(page.locator('#content')).toContainText('预览 · 0.30');
  await property(page,'右值').fill('1.25');
  await expect(page.locator('#content')).toContainText('预览 · 3.75');
  await page.keyboard.press('Escape');
  await page.goto(app+'index.html');
  await expect(page.locator('#cost')).toHaveText('0.30');
  await page.locator('#run').click();
  await expect(page.locator('#done')).toContainText('second');
  await page.locator('#num').fill('10');
  await expect(page.locator('#cost')).toHaveText('1.00');
  await expect(page.locator('#meter')).toHaveJSProperty('value',10);
  await page.locator('#run').click();
  await expect(page.locator('#done')).toHaveText('large');
}));

test('hierarchical tables reuse Table, preserve focus and reject cycles',async({page})=>minimal(async(studio,app,cwd)=>{
  const rows=[{id:2,parentId:1,name:'Tea',qty:4},{id:1,name:'Drinks',qty:4}];
  const tree=(source,target)=>bind(source,target,'treeTable',{key:'name,qty',rowKey:'id',parentKey:'parentId'});
  await build(page,studio,cwd,'<table id="goods"></table><table id="invalid"></table>',
    [state('rows',rows),state('loop',[{id:1,parentId:1,name:'Self'}])],[tree('rows','goods'),tree('loop','invalid')]);
  await page.goto(app+'index.html');
  await expect(page.locator('[data-feedback]')).toContainText('Cyclic');
  await expect(page.locator('#goods tbody')).not.toContainText('Tea');
  const toggle=page.locator('#goods button[aria-expanded]');
  await toggle.press('Enter');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#goods tbody')).toContainText('Tea');
  await toggle.press('Space');
  await expect(page.locator('#goods tbody')).not.toContainText('Tea');
}));

test('large lookup columns populate a single native picker and validate against the full catalog',async({page})=>minimal(async(studio,app,cwd)=>{
  const columns=[{name:'sku',kind:'string',source:'products',unique:true,required:true},
    {name:'price',kind:'decimal',op:'lookup',left:'sku',right:'price',total:true}];
  const products=Array.from({length:1000},(_,i)=>({id:String(i+1),name:'Item '+(i+1),price:i?'0.05':'0.10'}));
  const rows=products.slice(0,500).map(({id})=>({sku:id}));
  await build(page,studio,cwd,'<table id="lines"></table>',[state('rows',rows),state('products',products)],
    [bind('rows','lines','details',{columns})]);
  await page.goto(app+'index.html');
  const table=page.locator('#lines'),first=table.locator('select').first(),second=table.locator('select').nth(1);
  await expect(table.locator('tfoot')).toContainText('25.05');
  await expect(table.locator('option')).toHaveCount(96);
  await first.focus();
  await expect(first.locator('option')).toHaveCount(1001);
  await first.selectOption('500');
  await expect(first).toHaveAttribute('aria-invalid','true');
  await first.selectOption('1000');
  await expect(table.locator('tfoot')).toContainText('25.00');
  await second.dispatchEvent('pointerdown');
  await expect(second.locator('option')).toHaveCount(1001);
  await expect(first.locator('option')).toHaveCount(2);
  await expect(first).toHaveValue('1000');
  await expect(first.locator('option:checked')).toHaveText('Item 1000');
  await expect(second).toHaveValue('2');
}));

test('a thousand rows validate read-only, calculated and equivalent decimal keys beyond the viewport',async({page})=>minimal(async(studio,app,cwd)=>{
  const columns=[{name:'sku',kind:'decimal',unique:true,required:true},
    {name:'qty',kind:'integer',min:1,atMost:'limit'},{name:'limit',kind:'integer',readonly:true,min:1},
    {name:'cost',kind:'decimal',op:'multiply',left:'qty',right:'limit',total:true,max:100}];
  const rows=Array.from({length:1000},(_,i)=>({sku:i?String(i+1):'1.00',qty:1,limit:10}));
  rows[999].limit=0;
  rows[998].qty=11;
  const sources=[state('rows',rows),{name:'post',type:'api',method:'POST',url:'/lines',manual:true,body:{rows:'$rows'}}];
  await build(page,studio,cwd,'<form><table id="lines"></table></form><button id="send">Send</button>',sources,
    [bind('rows','lines','details',{columns})],[{target:'send',on:'click',steps:[{kind:'request',target:'post'}],success:[],failure:[]}]);
  await page.goto(app+'index.html');
  const table=page.locator('#lines');
  await expect(table).toHaveAttribute('aria-rowcount','1002');
  expect(await table.locator('tbody tr').count()).toBeLessThan(60);
  await expect(table.locator('[aria-label="sku · 1"]')).toHaveValue('1.00');
  const edit=table.locator('[aria-label="sku · 2"]');
  for(const value of ['1','1.0','1.00','1e0']){
    await edit.fill(value);
    await expect(edit).toHaveAttribute('aria-invalid','true');
  }
  await edit.fill('2.00');
  await expect(edit).not.toHaveAttribute('aria-invalid','true');
  const attempts=[];
  page.on('request',r=>{if(r.method()==='POST')attempts.push(r.url());});
  await page.locator('#send').click();
  await expect(table.locator('[aria-rowindex="1000"] td:nth-child(4)')).toHaveAttribute('aria-invalid','true');
  await expect(table.locator('[aria-rowindex="1001"] td:nth-child(3)')).toHaveAttribute('aria-invalid','true');
  await expect(table.locator('[aria-label="qty · 999"]')).toBeFocused();
  expect(await table.evaluate(el=>el.closest('form').checkValidity())).toBe(false);
  expect(attempts).toEqual([]);
}));

test('nested conditions, switch, shared steps, event detail, stop and cleanup run in production',async({page})=>minimal(async(studio,app,cwd)=>{
  const sources=[state('amount','9007199254740993.01'),state('out','pending'),state('done','')];
  const set=(target,value)=>({kind:'set',target,value});
  const flow=(target,steps,more={})=>({target,on:'click',steps,success:[],failure:[],...more});
  const events=[
    flow('notify',[{kind:'notify',target:'listen',event:'nb:amount',value:'$amount'}],{flow:'dispatch'}),
    flow('listen',[set('out','$event')],{on:'nb:amount'}),
    flow('run',[{kind:'if',tests:[{op:'greater',value:'$amount',right:'9007199254740993'}],
      then:[{kind:'switch',value:'$out',cases:[{value:'pending',steps:[{kind:'reuse',target:'dispatch'},{kind:'stop'}]}],otherwise:[set('out','wrong')]}],
      otherwise:[set('out','wrong')]}],{success:[set('out','continued')],finally:[set('done','finished')]})
  ];
  await build(page,studio,cwd,'<button id="run">Go</button><button id="notify">Send</button><span id="listen"></span><output id="out"></output><output id="done"></output>',
    sources,[bind('out','out'),bind('done','done')],events);
  await page.goto(app+'index.html');
  await page.locator('#run').click();
  await expect(page.locator('#out')).toHaveText('9007199254740993.01');
  await expect(page.locator('#done')).toHaveText('finished');
}));

test('cross-page paste brings a bound subtree and local styles through one history entry',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=root(cwd),other=join(cwd,'src/pages/other.html');
  mkdirSync(join(cwd,'src/components'),{recursive:true});
  writeFileSync(join(cwd,'src/components/caption.html'),'<p>Shared caption</p>');
  const item='<section id="part"><button class="price" id="amount">Amount</button><nb-use src="../components/caption.html"></nb-use></section>';
  writeFileSync(file,html(item+'<script type="module" src="./index.html.data.js"></script>').replace('</head>','<style>.price { color: red; }</style></head>'));
  writeFileSync(file+'.data.js',emit({sources:[state('value','hello')],bindings:[bind('value','amount')],events:[
    {on:'click',target:'amount',steps:[{kind:'set',target:'value',value:'changed'}],success:[],failure:[]}]}));
  writeFileSync(other,html('<section id="to">Here</section><p id="amount">Keep</p>'));
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas'),inspect=page.locator('#inspect');
  await page.locator('#tree').getByText('section#part',{exact:false}).first().click();
  await expect(inspect.getByText('删除',{exact:true})).toBeDisabled();
  await inspect.getByText('复制',{exact:true}).click();
  await page.locator('[data-pane=pages]').click();
  await page.locator('#items').getByText('other.html',{exact:false}).first().click();
  await frame.locator('#to').click();
  await inspect.getByText('粘贴',{exact:true}).click();
  await expect(page.locator('#content')).toContainText('1 个绑定');
  await apply(page);
  await expect(frame.locator('#amount-2')).toHaveCSS('color','rgb(255, 0, 0)');
  await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
  await page.locator('#undo').click();
  await expect(frame.locator('#amount-2')).toHaveCount(0);
  await page.locator('#redo').click();
  await expect(frame.locator('#amount-2')).toHaveCount(1);
  await page.locator('#save').click();
  await apply(page);
  await expect.poll(()=>existsSync(other+'.data.js')).toBe(true);
  expect(parseModule(readFileSync(other+'.data.js','utf8')).model.events[0].target).toBe('amount-2');
  expect(readFileSync(other,'utf8')).toContain('../components/caption.html');
  await page.goto(app+'other.html');
  await expect(page.locator('#part p')).toHaveText('Shared caption');
  await page.locator('#amount-2').click();
  await expect(page.locator('#amount-2')).toHaveText('changed');
}));

test('extracted business fragments carry a private controller into each instance',async({page})=>minimal(async(studio,app,cwd)=>{
  const file=root(cwd),other=join(cwd,'src/pages/next.html');
  writeFileSync(file,html('<article id="picker"><button class="select" id="choose">Pick</button></article>'+
    '<script type="module" src="./index.html.data.js"></script>').replace('</head>','<style>.select { color: red; }</style></head>'));
  writeFileSync(file+'.data.js',emit({sources:[state('value','Pick'),state('unused','Unrelated')],
    bindings:[bind('value','choose')],events:[{target:'choose',on:'click',steps:[{kind:'set',target:'value',value:'Done'}],success:[],failure:[]}]}));
  writeFileSync(other,html('<main id="place">Here</main>'));
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await page.locator('#tree').getByText('article#picker').first().click();
  await page.locator('#inspect').getByText('提取组件').click();
  await apply(page);
  await expect(page.locator('#dirty')).toHaveText('3 个文件未保存');
  await page.locator('#save').click();
  await apply(page);
  const pack=join(cwd,'src/components/article.html.bindings.json');
  await expect.poll(()=>existsSync(pack)).toBe(true);
  expect(JSON.parse(readFileSync(pack)).model.sources.map(s=>s.name)).toEqual(['value']);
  await page.locator('[data-pane=pages]').click();
  await page.locator('#items').getByText('next.html').first().click();
  for(let i=0;i<2;i++){
    await frame.locator('#place').click({position:{x:3,y:3}});
    if(!i)await page.locator('[data-pane=library]').click();
    await page.locator('#items').getByText('article.html',{exact:true}).first().click();
    await page.locator('#actions .primary').click();
    await expect(page.locator('#content')).toContainText('1 个绑定');
    await apply(page);
    await expect(page.locator('#dirty')).toHaveText('2 个文件未保存');
  }
  await page.locator('#save').click();
  await apply(page);
  await expect(page.locator('#dirty')).toHaveText('已保存');
  await page.goto(app+'next.html');
  await expect(page.locator('button')).toHaveText(['Pick','Pick']);
  await page.locator('button').first().click();
  await expect(page.locator('button')).toHaveText(['Done','Pick']);
  await expect(page.locator('button').last()).toHaveCSS('color','rgb(255, 0, 0)');
}));
