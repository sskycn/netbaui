import {emit} from './data-source.js';
import {catalogSource} from './catalog.js';

const column=(name,label,kind='string')=>({name,label,kind,place:'output'});
const number=(name,label)=>column(name,label,'integer');
const amount=(name,label)=>column(name,label,'decimal');
const itemFields=[number('id','编号'),column('name','商品名称'),column('category','分类'),number('qty','可用库存'),amount('price','结算单价'),amount('value','库存金额')];
const lineFields=[column('name','商品'),number('qty','数量'),amount('price','单价'),amount('amount','小计')];
const orderFields=[number('id','单号'),column('kind','单据类型'),column('date','日期'),column('partner','往来单位'),amount('total','金额')];
const api=(name,fields)=>({method:'GET',url:'/api/'+name,fields,path:'items',group:'库存管理'});
const contracts={
  stock:api('stock',itemFields),orders:api('orders',orderFields),suppliers:api('suppliers',[number('id','编号'),column('name','供应商')]),
  submit:{url:'/api/orders',method:'POST',group:'单据',fields:[{name:'lines',place:'body',kind:'array',required:true,minItems:1,items:{name:'line',kind:'object',fields:[{name:'id',kind:'integer',required:true},{name:'qty',kind:'integer',min:1,required:true},{name:'price',kind:'decimal',required:true}]}},{name:'kind',place:'body',kind:'string',required:true}]}
};
const state=(name,value)=>({name,value,type:'state'});
const bind=(target,source,kind='text',options={})=>({target,source,kind,...options});
const query=(name,extra={})=>({type:'api',name,contract:name,method:contracts[name].method,catalog:'../scripts/data-contracts.ts',...extra});
const derive=(name,from,props)=>({type:'derived',name,from,...props});
const sum=(name,from,select)=>derive(name,from,{select,compute:'sum',exact:true,precision:2});
const table=(target,source,fields,settings={})=>bind(target,source,'table',{
  key:fields.map(f=>f.name).join(','),search:false,pagination:!['lines','detail'].includes(target),
  labels:{table:({items:'库存明细',stock:'库存台账',master:'单据记录',detail:'明细行',lines:'待过账商品'})[target],
    empty:'暂无记录',pageSize:'每页条数',previous:'上一页',next:'下一页',page:'第',total:'共',records:'条记录',
    select:'选择',selected:'条已选',clearSelection:'取消选择',search:'搜索',noResults:'没有匹配记录'},...settings
});
const step=(kind,target,value)=>({kind,target,value});
const event=(target,steps,success=[],on='click')=>({target,on,steps,success,failure:[step('message',undefined,'$result')],policy:'ignore'});
const header=(caption,title)=>'<p class="section">'+caption+'</p><h1>'+title+'</h1>';
const metric=(title,id)=>'<div class="metric"><span>'+title+'</span><strong id="'+id+'">—</strong></div>';
const panel=body=>'<section class="panel">'+body+'</section>';
const grid=id=>'<div class="sheet"><table class="nb-table" id="'+id+'"></table></div>';
export const menu={
  'stock.html':'库存查询','products/':'商品管理','categories/':'商品分类','suppliers/':'供应商',
  'purchase.html':'采购入库','sale.html':'销售出库','orders.html':'单据明细','report.html':'统计报表'
};
export function inventorySources(exists=()=>false,guarded=false){
  const files={};
  const write=(name,text)=>{files[name]=text;};
  write('scripts/data-contracts.ts',catalogSource({items:contracts,defaults:{}}));
  write('scripts/lines.ts',`// A draft contains editable detail lines. The server validates and prices them.
import {convert} from '@netba/ui/dist/data/values.js';

export function addLine({event, get, set}) {
  const id = convert(get("product"), {name:"product", kind:"integer", required:true});
  const qty = convert(event.target.querySelector("#qty").value, {name:"qty", kind:"integer", required:true, min:1});
  const stock = get("stock").find(item => item.id === id);
  if (!stock || !Number.isSafeInteger(qty) || qty < 1) throw new Error("请选择商品并填写正整数数量");
  const lines = get("lines").slice();
  const index = lines.findIndex(item => item.id === id);
  const count = qty + (lines[index]?.qty || 0);
  if (!Number.isSafeInteger(count)) throw new Error("数量超出范围");
  const row = {id, name:stock.name, qty:count, price:stock.price};
  if (index < 0) lines.push(row);
  else lines[index] = row;
  set("lines", lines);
}
export function prepare({get,set}) {
  if (!get("lines").length) throw new Error("请先加入商品");
  const fingerprint = JSON.stringify([get("lines"),get("supplier")]);
  if (get("fingerprint") !== fingerprint) {
    set("requestId", crypto.randomUUID());
    set("fingerprint", fingerprint);
  }
}
export function reset({set}) { set("lines", []); set("fingerprint", ""); }
`);
  function page(file,body,sources,bindings,events=[]){
    const title=menu[file];
    const script='./'+file+'.data.js';
    write('pages/'+file,`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · 轻仓</title><link rel="stylesheet" href="./ledger.css"></head>
<body class="nb-body"><nb-include src="../layouts/inventory.html"></nb-include>
<main>${body}
<p id="loading">正在读取…</p><button class="nb-button" id="retry">读取失败，重新加载</button></main>
<script type="module" src="${script}"></script></body></html>\n`);
    const primary=sources.find(s=>s.type==='api').name;
    bindings.push(bind('loading',primary,'loading'),bind('retry',primary,'retry'));
    if(guarded)for(const source of sources)if(source.type==='api'){
      source.module='../scripts/authorized.js';
      source.exported='request';
    }
    write('pages/'+file+'.data.js',emit({sources,bindings,events}));
  }
  write('layouts/inventory.html','<header><a class="logo" href="../pages/index.html">轻仓</a><nav aria-label="模块">'+
    Object.entries(menu).filter(([href])=>!href.endsWith('/') || exists('pages/'+href+'index.html'))
      .map(([href,title])=>'<a href="../pages/'+(href.endsWith('/')?href+'index.html':href)+'">'+title+'</a>').join('')+'</nav></header>');
  write('pages/ledger.css',`body.nb-body{margin:0;color:#182a39;background:#f5f7fa;font:15px/1.6 system-ui,sans-serif}
header,nav,.bar,.metrics{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
header{background:#102c37;padding:16px 5vw;gap:36px}
header a{color:#e4f4f3;text-decoration:none}header a:hover{text-decoration:underline}.logo{font-weight:800;letter-spacing:.05em;font-size:22px}
main{max-width:1180px;margin:36px auto;padding:0 5vw}.section{color:#126f62;font-weight:600;letter-spacing:.1em;margin:0}
h1{margin:4px 0 22px;font-size:28px}h2{margin-top:0;font-size:18px}.metric,.panel{background:white;border:1px solid #dfe6eb;padding:20px;border-radius:12px}
.panel{margin:22px 0}.metric{flex:1;min-width:150px}.metric span{color:#526675}.metric strong{display:block;font-size:26px;font-variant-numeric:tabular-nums}
.bar{align-items:end}.bar label{flex:1;min-width:150px}.bar input,.bar select{display:block;width:100%}.sheet{overflow:auto}
main a{color:#116756}output[data-feedback]{display:block;margin:auto;max-width:920px}output[data-feedback]:empty{display:none}
@media(max-width:700px){header,nav,.metrics,.bar{gap:10px}main{margin:18px auto}.panel,.metric{padding:12px}.metric{min-width:116px}}
`);
  write('pages/index.html','<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>轻仓 · 进销存</title><link rel="stylesheet" href="./ledger.css"></head><body class="nb-body"><nb-include src="../layouts/inventory.html"></nb-include><main>'+header('工作台','库存与交易')+panel('<h2>业务登记</h2><div class="bar"><a href="./purchase.html">采购入库</a><a href="./sale.html">销售出库</a><a href="./orders.html">查看单据</a></div>')+panel('<h2>库存管理</h2><div class="bar"><a href="./stock.html">查库存</a><a href="./report.html">查看统计</a></div>')+'</main></body></html>');
  page('stock.html',header('库存台账','库存查询')+'<div class="bar"><label>筛选商品<input class="nb-input" id="search" type="search"></label><button class="nb-button" id="refresh">刷新</button></div>'+panel(grid('stock')),
    [query('stock'),{type:'query',name:'search',value:'',key:'q'},derive('matches','stock',{filter:'name',filterValue:'$search',sort:'qty'})],
    [bind('search','search','value'),table('stock','matches',itemFields)],[event('refresh',[step('refresh','stock')])]);
  for(const kind of ['purchase','sale']){
    const purchase=kind==='purchase';
    const supplier=purchase?'<label>供应商<select id="supplier" class="nb-select" required></select></label>':'';
    page(kind+'.html',header('业务登记',purchase?'采购入库':'销售出库')+panel('<form class="bar" id="add">'+supplier+'<label>商品<select class="nb-select" id="product" required></select></label><label>数量<input class="nb-input" id="qty" type="number" required min="1"></label><button class="nb-button">加入单据</button></form>')+
      panel('<h2>单据明细</h2>'+grid('lines')+'<div class="bar"><button id="submit" class="nb-button nb-button-primary">确认过账</button><button id="clear" class="nb-button">清空</button><a href="./orders.html">单据记录</a></div>'),
      [query('stock'),...(purchase?[query('suppliers')]:[]),state('supplier',''),state('product',''),state('qty',1),state('lines',[]),state('fingerprint',''),state('requestId',''),
        query('submit',{body:{kind,requestId:'$requestId',supplier:'$supplier',lines:'$lines'}})],
      [bind('product','stock','options',{key:'id',label:'name'}),bind('product','product','value'),bind('qty','qty','value'),
        ...(purchase?[bind('supplier','suppliers','options',{key:'id',label:'name'}),bind('supplier','supplier','value')]:[]),
        table('lines','lines',lineFields.slice(0,-1))],
      [event('add',[step('call','../scripts/lines.ts','addLine')],[],'submit'),event('clear',[step('call','../scripts/lines.ts','reset')]),
        event('submit',[step('call','../scripts/lines.ts','prepare'),step('request','submit')],[step('call','../scripts/lines.ts','reset'),step('message',undefined,'单据已过账'),step('refresh','stock')])]);
  }
  page('orders.html',header('单据中心','采购与销售')+panel(grid('master'))+panel('<h2>单据明细</h2><p id="empty">请在主表选择单据</p>'+grid('detail'))+'<p id="missing">找不到此页面</p>',
    [query('orders'),state('selected',null),{type:'route',name:'route',routes:[{path:'/orders.html',name:'list',title:'单据明细'},{path:'#/order/:id',name:'detail',title:'单据明细',params:[{name:'id',kind:'integer'}]}]},
      derive('matches','orders',{filter:'id',filterValue:'$route.params.id',equal:true}),derive('lines','matches',{path:'0.lines'})],
    [table('master','orders',orderFields,{selection:'selected',rowKey:'id',search:true}),table('detail','lines',lineFields),
      bind('missing','route','show',{path:'name',equals:'notFound'}),bind('empty','lines','empty')],
    [{target:'master',on:'nb:selectionchange',when:'selected',steps:[step('navigate',undefined,'#/order/{selected}')],success:[],failure:[]}]);
  page('report.html',header('经营分析','统计报表')+'<div class="metrics">'+metric('可用库存 · 件','qty')+metric('库存金额 · 元','value')+metric('销售总额 · 元','sales')+metric('平均单价 · 元','avg')+'</div>'+panel('<h2>商品明细</h2>'+grid('items')),
    [query('stock'),query('orders'),derive('sold','orders',{filter:'kind',equal:true,filterValue:'销售'}),derive('qty','stock',{select:'qty',compute:'sum'}),sum('value','stock','value'),sum('sales','sold','total'),
      derive('avg','stock',{select:'price',compute:'average',precision:2,exact:true})],
    [bind('qty','qty'),bind('value','value'),bind('sales','sales'),bind('avg','avg'),table('items','stock',itemFields)]);
  return files;
}
