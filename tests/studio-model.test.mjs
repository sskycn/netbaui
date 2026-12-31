import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregate,formatted,sortRows,convert,calculate,decimalKey,decimalTotal} from '../src/data/values.js';
import {decodeResponse,createRequest} from '../src/data/response.js';
import {actionRunner,scheduler} from '../src/data/schedule.js';
import {routeState} from '../src/data/routes.js';
import {catalogSource,impact,readCatalog} from '../compiler/rust/src/dev/studio/catalog.js';
import {emit,parseModule} from '../compiler/rust/src/dev/studio/data-source.js';

test('typed stable sort leaves input and null placement independent of direction',()=>{
  const sort=(values,type,more={})=>sortRows(values,[{type,...more}],v=>v);
  const values=['2.5',-1,-12,'2.15',null,0,-3.41];
  assert.deepEqual(sort(values),[-12,-3.41,-1,0,'2.15','2.5',null]);
  assert.deepEqual(sort(values,'decimal',{desc:true,nulls:'first'}),[null,'2.5','2.15',0,-1,-3.41,-12]);
  assert.equal(values[0],'2.5');
  assert.deepEqual(sort(['1e3','9007199254740993.0001','9007199254740993','-1.1'],'decimal'),['-1.1','1e3','9007199254740993','9007199254740993.0001']);
  assert.deepEqual(sort(['S10','S2'],'natural'),['S2','S10']);
  assert.deepEqual(sort(['S10','S2'],'string'),['S10','S2']);
  assert.deepEqual(sort([true,false,'false'],'boolean'),[false,'false',true]);
  assert.deepEqual(sort(['2026-01-01T00:00:00Z','2026-01-01T01:00:00+08:00'],'date'),['2026-01-01T01:00:00+08:00','2026-01-01T00:00:00Z']);
  const rows=[{a:1,b:2},{a:1,b:1},{a:1,b:1},{a:0,b:3}];
  assert.deepEqual(sortRows(rows,[{field:'a'},{field:'b'}],(v,k)=>v[k]).map(r=>rows.indexOf(r)),[3,1,2,0]);
});

test('decimal aggregate rounds only after division, invalid values do not enter the denominator',()=>{
  const a=['0.1',0.2,null,'','bad'];
  assert.equal(aggregate(a,'sum'),.3);
  assert.equal(aggregate(a,'average'),.15);
  assert.equal(aggregate(a,'min'),.1);
  assert.equal(aggregate(a,'max'),.2);
  assert.equal(aggregate(a,'count'),5);
  assert.equal(aggregate([],'sum'),0);
  assert.equal(aggregate([],'min'),null);
  assert.throws(()=>aggregate(a,'average',{invalid:'error'}));
  assert.equal(aggregate(['9007199254740993.005','-0.01'],'sum',{precision:2,exact:true}),'9007199254740993.00');
  assert.equal(aggregate(['1.004','1.006'],'average',{precision:2,rounding:'even',exact:true}),'1.00');
  assert.equal(formatted('-1.005',{format:'amount'}),'-1.01');
  assert.equal(formatted(null,{format:'amount',fallback:'—'}),'—');
  assert.equal(convert('false',{kind:'boolean'}),false);
  assert.throws(()=>convert('2.5',{kind:'integer'}));
  assert.throws(()=>convert('2026-02-29',{kind:'date'}));
  assert.throws(()=>convert('0.10000000000000001',{kind:'decimal',max:'0.1'}));
  assert.throws(()=>convert('A',{kind:'string',minLength:2}));
  assert.throws(()=>convert('B',{kind:'string',options:['A']}));
  assert.equal(convert('2024-02-29',{kind:'date'}),'2024-02-29');
});

test('all empty 2xx writes succeed, HTTP and invalid JSON failures stay distinguishable',async()=>{
  for(const status of [200,201,202,204,205])assert.equal(await decodeResponse(new Response(null,{status})),null);
  assert.equal(await decodeResponse(new Response('ok')),'ok');
  assert.equal(await decodeResponse(new Response(new TextEncoder().encode('ok'))),'ok');
  assert.equal(await decodeResponse(new Response('{"a":2}',{headers:{'Content-Type':'application/problem+json'}})).then(o=>o.a),2);
  assert.equal((await decodeResponse(new Response(new Uint8Array([0,2]),{headers:{'Content-Type':'application/octet-stream'}}))).size,2);
  await assert.rejects(decodeResponse(new Response('not json'),'json'),{kind:'parse',status:200});
  await assert.rejects(decodeResponse(new Response('<html>',{status:503})),{kind:'http',status:503});
  await assert.rejects(decodeResponse(new Response('{"errors":{"q":"wrong"}}',{status:422})),{kind:'http',fields:{q:'wrong'}});
  let calls=0;
  const request=createRequest(async()=>{calls++;throw new TypeError('offline');},'https://example.invalid/');
  await assert.rejects(request({path:'/post',method:'POST',body:{a:1}}),{kind:'network'});
  assert.equal(calls,1);
});

test('topological scheduling batches a diamond and drops work on disposal',async()=>{
  const lifetime=new AbortController();
  const {task,flush}=scheduler(lifetime.signal),log=[];
  const a=task(()=>{log.push('a');b();draw();}),b=task(()=>{log.push('b');draw();}),draw=task(()=>log.push('render'),2);
  b();a();a();draw();flush();
  assert.deepEqual(log,['a','b','render']);
  a();lifetime.abort();await Promise.resolve();
  assert.equal(log.length,3);
});

test('action concurrency, ordered completion, stale protection and lifecycle',async()=>{
  for(const [policy,expected] of Object.entries({ignore:[1],latest:[2],queue:[1,2],parallel:[2,1]})){
    const controller=new AbortController(),releases=[],log=[];
    const run=actionRunner(policy,async(event,input,signal,id)=>{
      await new Promise(resolve=>{releases[id]=resolve;});
      if(!signal.aborted)log.push(input);
    },controller.signal,assert.fail);
    run(null,1);run(null,2);
    await new Promise(resolve=>setImmediate(resolve));
    releases[2]?.();releases[1]();
    await new Promise(resolve=>setImmediate(resolve));
    releases[2]?.();
    await new Promise(resolve=>setImmediate(resolve));
    controller.abort();run(null,3);
    assert.deepEqual(log,expected,policy);
  }
});

test('typed nested route defaults, decoding and not-found handling',()=>{
  const routes=[{name:'stock',path:'#/warehouse/:name/item/:id',params:[{name:'id',kind:'integer'},{name:'page',kind:'integer',value:'2'}]}];
  const match=s=>routeState(routes,new URL('https://example.invalid/#/warehouse/A%20B/item/'+s));
  assert.deepEqual(match('4').params,{name:'A B',id:4,page:2});
  assert.equal(match('5?page=7').params.page,7);
  for(const bad of ['1.2','%ZZ','x','7/bad'])assert.equal(match(bad).name,'notFound');
});

test('shared source round trips without executing or replacing custom TypeScript',()=>{
  const api={method:'GET',url:'/stock/{id}',fields:[{place:'path',name:'id',kind:'integer',required:true},{place:'output',name:'amount',kind:'decimal'}]};
  const text=catalogSource({defaults:{},items:{stock:api}});
  assert.match(text,/stockRow = .*"amount"\?: string/);
  assert.deepEqual(readCatalog(text).items.stock,api);
  assert.throws(()=>readCatalog(text.replace('export type','// custom\nexport type')));
  assert.throws(()=>catalogSource({defaults:{headers:{Authorization:'secret'}},items:{}}));
  assert.equal(impact(api,{...api,fields:[]}).length,2);
  const s={name:'stock',type:'api',method:'GET',contract:'stock',catalog:'../scripts/data-contracts.ts'};
  const page={sources:[s],bindings:[],events:[]};
  assert.deepEqual(parseModule(emit(page)).model,page);
  assert.doesNotMatch(emit(page),/trace\(|postMessage|mock|actionRunner|createTable/i);
});

test('integer conversion checks the coefficient before binary rounding at both limits',()=>{
  const int=v=>convert(v,{name:'qty',kind:'integer',required:true});
  for(const raw of ['9007199254740991.1','9007199254740992','-9007199254740992','1.00000000000000001','-2.0000000000000001','1e-324','0x10','Infinity'])assert.throws(()=>int(raw),TypeError);
  assert.equal(int('90071992547409910e-1'),Number.MAX_SAFE_INTEGER);
  assert.equal(int('-9.007199254740991e15'),Number.MIN_SAFE_INTEGER);
  assert.equal(int('0.000e-324'),0);
  assert.equal(int('-.005e3'),-5);
});
test('nested order models round trip through source, validation and TypeScript',()=>{
  const lines={place:'body',kind:'array',name:'lines',minItems:1,maxItems:2,items:{name:'item',kind:'object',fields:[
    {name:'price',kind:'decimal',required:true},{name:'qty',kind:'integer',required:true,min:1},{name:'note',kind:'string',nullable:true,required:true}
  ]}};
  const row={price:'9007199254740993.0001',qty:'3.0',note:null};
  const code=catalogSource({items:{orders:{method:'POST',url:'/orders',fields:[lines]}},defaults:{}});
  assert.match(code,/Array<\{ "price": string; "qty": number; "note": string \| null \}>/);
  assert.deepEqual(convert([row],readCatalog(code).items.orders.fields[0]),[{...row,qty:3}]);
  for(const bad of [null,{},[],[row,row,row],[{...row,qty:'0.99999999999999999'}],[{...row,qty:0}],[{...row,note:undefined}],[null]])assert.throws(()=>convert(bad,{...lines,required:true}));
});
test('large fan-out runs once per task in phase and dependency order',()=>{
  const {task,flush}=scheduler(new AbortController().signal);
  let count=0;
  const all=Array.from({length:12000},(_,i)=>task(()=>assert.equal(count++,i)));
  const draw=task(()=>assert.equal(count,12000),2);
  draw();
  for(const enqueue of all.reverse()){enqueue();enqueue();}
  flush();
  assert.equal(count,12000);
});
test('bulk cancellation preserves pending rows, retries only definite failures and releases controls on refresh error',async t=>{
  const {bulkDelete}=await import('../compiler/rust/src/dev/studio/business.js');
  const rows=[1,2,3,4].map(id=>({id})),calls=[],buttons=[],target={};
  const before=[globalThis.document,globalThis.confirm];
  t.after(()=>{[globalThis.document,globalThis.confirm]=before;});
  globalThis.document={createElement:()=>({})};
  globalThis.confirm=()=>true;
  const view={getSelectedRows:()=>rows,clearSelection(){},async refresh(){throw Error('offline');}};
  const bulk=bulkDelete('remove',()=>view);
  bulk.create(target,{});
  let status='',attempt=0;
  bulk.mount({target:()=>target,toolbar:{append:(...b)=>buttons.push(...b)},rowKey:'id',signal:new AbortController().signal,can:()=>true,notify:v=>status=v,
    operations:[{id:'remove',async run({id,signal}){
      calls.push(id);
      if(id===2 && !attempt++)throw Object.assign(Error('denied'),{status:422});
      if(id===3){buttons[1].onclick();signal.throwIfAborted();}
    }}]});
  const [start,stop,retry,resume]=buttons;
  await Promise.all([start.onclick(),start.onclick()]);
  assert.equal(start.disabled,false);
  assert.equal(stop.hidden,true);
  assert.match(status,/已删除 1 条.*失败 1 条.*未执行 1 条.*1 条结果不明.*刷新失败/);
  await resume.onclick();
  await retry.onclick();
  await start.onclick();
  assert.deepEqual(calls,[1,2,3,4,2]);
  assert.ok(resume.hidden && retry.hidden);
});

test('application sources escape untrusted content, reject ambiguous routing and keep static pages script free',async()=>{
  const {generate,defaults}=await import('../compiler/rust/src/dev/studio/application-source.js');
  const app=defaults('company');
  const files=generate({...app,title:'<img src=x>'},{},()=>false);
  assert.match(files['pages/index.html'],/&lt;img src=x&gt;/);
  assert.equal(Object.keys(files).some(k=>k.endsWith('.js')),false);
  assert.throws(()=>generate({...app,contact:'//outside.example'},[],()=>false));
  assert.throws(()=>generate({...app,origin:'https://user@example.invalid'},[],()=>false));
  const view={mode:'csr',path:'/products/:id',name:'product',title:'Product'};
  assert.throws(()=>generate({...app,routes:[view,{...view,name:'other',path:'/products/:x'}]},[],()=>false));
  assert.throws(()=>generate({...app,routes:[{...view,parent:'missing'}]},[],()=>false));
  const routes=[{name:'account',path:'/account',title:'Account',layout:'outer',mode:'static'},
    {...view,parent:'account',layout:'inner'}];
  const nested=generate({...app,routes},[],()=>false);
  assert.equal(JSON.parse(nested['application.routes.json']).routes[1].path,'/account/products/:id');
  assert.match(nested['pages/product.nbhtml'],/outer\.html.*inner\.html/);
});
test('legacy form controller migrates to pre-submit validation without replacing hand-written hooks',()=>{
  const model={sources:[{type:'state',name:'record',value:{}},{type:'api',method:'POST',name:'save',url:'/save'}],
    bindings:[{source:'record',kind:'form',target:'entry',fieldsFrom:'save',writeBack:true}],
    events:[{target:'saveButton',on:'click',steps:[{kind:'request',target:'save'}],success:[],failure:[]}]};
  const current=emit(model);
  const old=current.replace('Controller 4','Controller 2').replace(/if \(!element\("entry"\)\.reportValidity\(\)\) \{.*?return; \} /,'');
  const parsed=parseModule('// hand-written\n'+old+'// tail\n');
  assert.equal(parsed.prefix,'// hand-written\n');
  assert.equal(parsed.suffix,'// tail\n');
  assert.equal(emit(parsed.model),current);
  assert.match(current,/reportValidity/);
});
test('route ownership is checked on expanded paths and all output names',async()=>{
  const {generate,defaults}=await import('../compiler/rust/src/dev/studio/application-source.js');
  const app=defaults('company');
  const products={name:'goods',title:'Goods',path:'/products/:slug',mode:'ssg',values:'tea,milk'};
  const page={name:'info',title:'Info',path:'/products/tea',mode:'static'};
  const site=(...routes)=>generate({...app,routes},{'pages/news.html':'<main>News</main>'},()=>false);
  for(const conflicting of [page,{...page,mode:'csr',path:'/products/:id'}, {...page,path:'/other',name:'goods-tea'}]){
    assert.throws(()=>site(products,conflicting));
    assert.throws(()=>site(conflicting,products));
  }
  for(const path of ['/404','/error','/news','/:page'])assert.throws(()=>site({...page,mode:'csr',path}));
  assert.throws(()=>site({...products,values:'a,a'}));
  const files=site(products,{...page,path:'/info'});
  assert.match(files['sitemap.xml'],/\/products\/tea</);
  assert.match(files['pages/goods-tea.nbhtml'],/canonical" href="https:\/\/example.com\/products\/tea"/);
  assert.match(files['pages/info.html'],/canonical" href="https:\/\/example.com\/info"/);
});

test('a durable submission cannot change after a lost reply or failed write',async()=>{
  const {submission}=await import('../src/data/document.js');
  const {product}=await import('../src/data/values.js');
  assert.equal(product('9007199254740991.23',3,2),'27021597764222973.69');
  let data,sequence=0;
  const open=()=>submission({read:()=>JSON.parse(data),write:v=>data=JSON.stringify(v),id:()=>String(++sequence)});
  const a=open(),draft={lines:[{qty:2}]};
  const first=a.start(draft);
  draft.lines[0].qty++;
  assert.throws(()=>a.edit(draft));
  assert.throws(()=>a.start(draft));
  a.finish('1','unknown');
  const b=open();
  assert.equal(b.restore().lines[0].qty,2);
  assert.deepEqual(b.start(draft),first);
  assert.equal(b.finish('other','confirmed'),false);
  b.finish('1','confirmed');
  assert.equal(open().restore(),undefined);
  const c=submission({id:()=>1,write:()=>{throw Error('quota');}});
  assert.throws(()=>c.start(draft),/quota/);
  assert.equal(c.busy,false);
})

test('exact expressions, guarded steps and parallel read groups compile only on demand',async()=>{
  const {calculate}=await import('../src/data/values.js');
  assert.equal(calculate('multiply','9007199254740993.01',2,2),'18014398509481986.02');
  assert.equal(calculate('subtract','1.01','-0.10',2),'1.11');
  assert.equal(calculate('equal','1.00',1),true);
  assert.equal(calculate('less','-1.20','-1.19'),true);
  assert.throws(()=>calculate('add','1.0x',1));
  const model={sources:[{type:'state',name:'qty',value:3},{type:'state',name:'unit',value:'0.10'},
    {type:'derived',name:'cost',from:'qty',expression:'multiply',operand:'$unit',precision:2},
    {type:'derived',name:'small',from:'cost',expression:'less',operand:'1'},
    ...['a','b'].map(name=>({name,type:'api',manual:true,method:'GET',url:'/'+name}))],
    bindings:[],events:[{on:'load',steps:[{kind:'parallel',targets:['a','b'],when:'small'}],success:[],failure:[]}]};
  const code=emit(model);
  assert.deepEqual(parseModule(code).model,model);
  assert.match(code,/Promise.allSettled/);
  assert.doesNotMatch(code,/performance\.now|执行结束/);
  assert.match(emit(model,{origin:'http:\/\/localhost'}),/执行结束/);
  model.sources[4].method='POST';
  assert.throws(()=>emit(model),/GET/);
  model.sources[2].operand='$small';
  assert.throws(()=>emit(model),/循环依赖/);
  assert.doesNotMatch(emit({sources:[model.sources[0]],bindings:[],events:[]}),/calculate|allSettled/);
});

test('decimal identity, reversible totals and quotient rounding never pass through Number',()=>{
  assert.equal(new Set([1,'1','1.0','1.00','1e0','10e-1','+01.00'].map(decimalKey)).size,1);
  assert.equal(decimalKey('-0.000'),decimalKey(0));
  assert.notEqual(decimalKey('9007199254740993.0001'),decimalKey('9007199254740993.0000'));
  const total=decimalTotal(2,'even');
  total.add('1.005');
  assert.equal(total.text(),'1.00');
  total.add('9007199254740993.001');
  assert.equal(total.text(),'9007199254740994.01');
  total.add('9007199254740993.001',-1);
  assert.equal(total.text(),'1.00');
  assert.equal(calculate('divide','1','-8'),'-0.13');
  assert.equal(calculate('divide','1','8',2,'even'),'0.12');
  assert.equal(calculate('percent','1','6',3,'truncate'),'16.666');
  assert.throws(()=>calculate('divide','1','-0.0'),RangeError);
});

test('the flow graph rejects cycles and generates native branches without production debug handlers',()=>{
  const event={target:'e',on:'click',flow:'common',success:[],failure:[],steps:[{kind:'reuse',target:'common'}]};
  const model={sources:[],bindings:[],events:[event]};
  assert.throws(()=>emit(model),/循环/);
  event.on='nb:update';
  event.steps=[{kind:'notify',event:event.on,target:'e'}];
  assert.throws(()=>emit(model),/循环/);
  event.steps=[{kind:'if',tests:[{value:'$event.amount',op:'greater',right:'1'}],
    then:[{kind:'switch',value:'$event.type',cases:[{value:'ok',steps:[{kind:'stop'}]}],otherwise:[]}],otherwise:[]}];
  const source=emit(model);
  assert.deepEqual(parseModule(source).model,model);
  assert.doesNotMatch(source,/pauseStep|step-control|执行时间/);
  assert.match(source,/switch \(String\(read\(event\?\.detail/);
});
