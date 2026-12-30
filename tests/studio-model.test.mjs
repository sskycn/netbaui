import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregate,formatted,sortRows,convert} from '../src/data/values.js';
import {decodeResponse,requestHttp} from '../src/data/response.js';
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
  const prev=globalThis.fetch;
  let calls=0;
  try{
    globalThis.location=new URL('https://example.invalid/');
    globalThis.fetch=async()=>{calls++;throw new TypeError('offline');};
    await assert.rejects(requestHttp({path:'/post',method:'POST',body:{a:1}}),{kind:'network'});
    assert.equal(calls,1);
  }finally{globalThis.fetch=prev;delete globalThis.location;}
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
