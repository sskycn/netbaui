import {linesSource, journalSource} from './line-source.js';
import {emit,tableLabels} from './data-source.js';
import {catalogSource} from './catalog.js';

const column=(name,label,kind='string')=>({name,label,kind,place:'output'});
const number=(name,label)=>column(name,label,'integer');
const amount=(name,label)=>column(name,label,'decimal');
const itemFields=[number('id','编号'),column('name','商品名称'),column('category','分类'),number('qty','可用库存'),amount('price','结算单价'),amount('value','库存金额')];
const lineFields=[column('name','商品'),number('qty','数量'),amount('price','单价'),amount('amount','小计')];
const orderFields=[number('id','单号'),column('kind','单据类型'),column('date','日期'),column('partner','往来单位'),amount('total','金额')];
const api=(name,fields)=>({method:'GET',url:'/api/'+name,fields,path:'items',group:'库存管理'});
const contracts={
  categoriesReport:api('orders',[column('category','分类'),column('kind','单据类型'),number('count','单数'),amount('total','金额')]),
  stock:api('stock',itemFields),orders:api('orders',orderFields),suppliers:api('suppliers',[number('id','编号'),column('name','供应商')]),
  receipt:{...api('orders',orderFields),fields:[...orderFields,{name:'requestId',place:'query',kind:'string',required:true}]},
  submit:{url:'/api/orders',method:'POST',group:'单据',fields:[{name:'supplier',place:'body',kind:'string'},{name:'requestId',place:'body',kind:'string',required:true},{name:'lines',place:'body',kind:'array',required:true,minItems:1,items:{name:'line',kind:'object',fields:[{name:'id',kind:'integer',required:true},{name:'qty',kind:'integer',min:1,required:true},{name:'price',kind:'decimal',required:true}]}},{name:'kind',place:'body',kind:'string',required:true}]}
};
const state=(name,value)=>({name,value,type:'state'});
const bind=(target,source,kind='text',options={})=>({target,source,kind,...options});
const query=(name,extra={})=>({type:'api',name,contract:name,method:contracts[name].method,catalog:'../scripts/data-contracts.ts',...extra});
const derive=(name,from,props)=>({type:'derived',name,from,...props});
const sum=(name,from,select)=>derive(name,from,{select,compute:'sum',exact:true,precision:2});
const table=(target,source,fields,settings={})=>bind(target,source,'table',{
  key:fields.map(f=>f.name).join(','),search:false,pagination:!['lines','detail'].includes(target),
  labels:{table:({items:'库存明细',stock:'库存台账',master:'单据记录',detail:'明细行',lines:'待过账商品'})[target],
    ...tableLabels},...settings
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
  write('scripts/lines.ts',linesSource(guarded));
  write('scripts/journal.js',journalSource);
  write('scripts/changes.js',`export function observe({signal}) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('inventory-change');
  channel.onmessage = event => {
    if (event.data === 'posted') document.getElementById('refresh')?.click();
  };
  signal.addEventListener('abort', () => channel.close(), {once:true});
}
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
    const reads=sources.filter(s=>s.type==='api' && s.method==='GET' && !s.manual);
    if(!['stock.html','purchase.html','sale.html'].includes(file)){
      write('pages/'+file,files['pages/'+file].replace('<main>', '<main><button id="refresh" class="nb-button">刷新</button>'));
      events.push(event('refresh',reads.map(s=>step('refresh',s.name))));
    }
    const primary=reads[0].name;
    bindings.push(bind('loading',primary,'loading'),bind('retry',primary,'retry'));
    if(guarded)for(const source of sources)if(source.type==='api'){
      source.module='../scripts/authorized.js';
      source.exported='request';
    }
    if(!sources.some(s=>s.name==='submit'))events.push(event('',[{...step('call','../scripts/changes.js','observe'),lifetime:true}],[],'load'));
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
[hidden]{display:none!important}fieldset{border:0;min-width:0;margin:0;padding:0}#lines input{max-width:9rem}.bar{align-items:end}.bar label{flex:1;min-width:150px}.bar input,.bar select{display:block;width:100%}.sheet{overflow:auto}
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
    const hook=fn=>step('call','../scripts/lines.ts',fn);
    const transaction=(id,steps,after)=>({...event(id,steps,[hook(after),step('message',undefined,'单据已过账'),step('refresh','stock')]),
      failure:[{...hook('failed'),error:true},step('message',undefined,'$result')]});
    page(kind+'.html',header('业务登记',purchase?'采购入库':'销售出库')+
      '<div class="bar"><label>草稿与待确认单据<select id="drafts" class="nb-select" disabled></select></label><button id="blank" class="nb-button" disabled>新建单据</button></div><fieldset id="fields" disabled>'+panel('<form class="bar" id="add" data-kind="'+kind+'">'+supplier+'<label>商品<select class="nb-select" id="product" required></select></label><label>数量<input class="nb-input" id="qty" type="number" value="1" required min="1"></label><button class="nb-button">加入单据</button></form>')+
      panel('<h2>单据明细</h2>'+grid('lines')+'<button id="clear" class="nb-button">清空</button>')+'</fieldset>'+
      '<p id="pending" role="status"></p><section id="review" class="panel" hidden><h2>冲突核对</h2><pre id="compare"></pre><label><input type="checkbox" id="checked"> 已核对，确认不会重复过账</label><div class="bar"><button class="nb-button" id="archive">仅归档</button><button class="nb-button" id="copy">归档并复制为新草稿</button></div></section><div class="bar"><button id="submit" disabled class="nb-button nb-button-primary">确认过账</button><button id="receipt" class="nb-button" hidden>查询结果</button><a href="./orders.html">单据记录</a></div>',
      [query('stock'),...(purchase?[query('suppliers')]:[]),state('supplier',''),state('product',''),state('qty',1),state('lines',[]),state('snapshot',null),state('requestId',''),...(guarded?[state('account','')]:[]),
        query('receipt',{manual:true,params:{requestId:'$requestId'}}),
        query('submit',{body:{kind,...(guarded?{account:'$account'}:{}),requestId:'$requestId',supplier:'$snapshot.supplier',lines:'$snapshot.lines'}})],
      [bind('product','stock','options',{key:'id',label:'name'}),bind('product','product','value'),bind('qty','qty','value'),
        ...(purchase?[bind('supplier','suppliers','options',{key:'id',label:'name'}),bind('supplier','supplier','value')]:[]),
        bind('lines','lines','details',{key:'name,qty,price',label:'商品',precision:2,fixed:true})],
      [event('add',[{...hook('restore'),lifetime:true}],[],'load'),event('add',[hook('addLine')],[],'submit'),event('clear',[hook('clear')]),
        transaction('submit',[hook('prepare'),step('request','submit')],'confirmed'),
        transaction('receipt',[hook('query'),step('request','receipt')],'reconcile')]);
  }
  write('scripts/pager.js',`export function change({event, get, set}) {
  const n = Number(get('current')) || 1;
  set('current', event.target.id === 'previous' ? Math.max(1, n - 1) : n + 1);
}
export function watch({signal, get}) {
  const next = document.getElementById('next');
  const previous = document.getElementById('previous');
  // Only the native GET submit commits a filter. Typing must not fetch.
  for (const field of document.querySelectorAll('#filters [name]')) field.value = get(field.name) ?? '';
  const update = () => {
    if (signal.aborted) return;
    previous.disabled = Number(get('current')) <= 1;
    const total = get('pageTotal');
    next.disabled = Number.isSafeInteger(total) ? Number(get('current')) * 20 >= total
      : (get(document.querySelector('[data-page-source]').dataset.pageSource)?.length || 0) < 20;
  };
  const observer = new MutationObserver(update);
  observer.observe(document.querySelector('[data-page-source]'), {childList:true,subtree:true});
  update();
  signal.addEventListener('abort', () => observer.disconnect(), {once:true});
}
`);
  const paged=(id,source)=>'<div data-page-source="'+source+'">'+grid(id)+'</div><div class="bar"><button class="nb-button" id="previous">上一页</button><output id="current" aria-label="页码"></output><button class="nb-button" id="next">下一页</button></div>';
  const paging=['previous','next'].map(id=>event(id,[step('call','../scripts/pager.js','change')]));
  paging.push(event('',[{...step('call','../scripts/pager.js','watch'),lifetime:true}],[],'load'));
  const param=(key,value='')=>({name:key,key,type:'query',value});
  const current=bind('current','current');
  const params={view:'page',page:'$current',limit:20};
  const position={position:'page',first:1,pageTotal:'pageTotal'};
  page('orders.html',header('单据中心','采购与销售')+
    '<form class="bar" method="get" id="filters"><label>单号或往来单位<input class="nb-input" name="term" id="term"></label><label>类型<select class="nb-select" name="kind" id="kind"><option value="">全部</option><option value="purchase">采购</option><option value="sale">销售</option></select></label><label>开始<input id="from" name="from" type="date"></label><label>结束<input id="to" name="to" type="date"></label><button class="nb-button">查询</button></form>'+panel(paged('master','orders'))+panel('<h2>单据明细</h2><p id="empty">请在主表选择单据</p>'+grid('detail'))+'<p id="missing">找不到此页面</p>',
    [param('current',1),state('pageTotal',null),...['term','kind','from','to'].map(k=>param(k)),
      query('orders',{...position,params:{...params,q:'$term',kind:'$kind',from:'$from',to:'$to'}}),
      query('orders',{name:'record',waitFor:'id',params:{view:'detail',id:'$route.params.id'}}),state('selected',null),{type:'route',name:'route',routes:[{path:'/orders.html',name:'list',title:'单据明细'},{path:'#/order/:id',name:'detail',title:'单据明细',params:[{name:'id',kind:'integer'}]}]},
      derive('matches','record',{filter:'id',filterValue:'$route.params.id',equal:true}),derive('lines','matches',{path:'0.lines'})],
    [current,table('master','orders',orderFields,{selection:'selected',rowKey:'id',pagination:false}),table('detail','lines',lineFields),
      bind('missing','route','show',{path:'name',equals:'notFound'}),bind('empty','lines','empty')],
    [...paging,{target:'master',on:'nb:selectionchange',when:'selected',steps:[step('navigate',undefined,'#/order/{selected}')],success:[],failure:[]}]);
  page('report.html',header('经营分析','统计报表')+'<div class="metrics">'+metric('可用库存 · 件','qty')+metric('库存金额 · 元','value')+metric('销售总额 · 元','sales')+metric('平均单价 · 元','avg')+'</div>'+panel('<h2>商品明细</h2>'+paged('items','products'))+
    panel('<button class="nb-button" id="by-category">按过账分类汇总</button>'+grid('category-totals')),
    [query('categoriesReport',{manual:true,params:{view:'categories'}}),param('current',1),state('pageTotal',null),query('stock',{params:{view:'summary'}}),query('stock',{...position,name:'products',params}),query('orders',{params:{view:'summary'}}),derive('sold','orders',{filter:'kind',equal:true,filterValue:'销售'}),derive('qty','stock',{select:'qty',compute:'sum'}),sum('value','stock','value'),sum('sales','sold','total'),
      derive('avg','stock',{select:'price',compute:'average',precision:2,exact:true})],
    [table('category-totals','categoriesReport',contracts.categoriesReport.fields),bind('qty','qty'),bind('value','value'),bind('sales','sales'),bind('avg','avg'),current,table('items','products',itemFields,{pagination:false})],[...paging,event('by-category',[step('refresh','categoriesReport')])]);
  return files;
}
