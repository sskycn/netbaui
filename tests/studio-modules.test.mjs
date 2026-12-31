import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createScope} from '../src/data/scope.js';
import {createExtensions} from '../src/data/extensions.js';
import {inspectModules,changeModule,serializeModules,unpackModule} from '../compiler/rust/src/dev/studio/module-model.js';
import {instantiate,templates} from '../compiler/rust/src/dev/studio/module-templates.js';
import {emit,parseModule} from '../compiler/rust/src/dev/studio/data-source.js';

test('independent scopes, lifecycle, subscription deduplication and cache invalidation',async()=>{
  const errors=[];
  const root=createScope('erp',{report:e=>errors.push(e.message)});
  const module=root.child('inventory'),page=module.child('stock'),one=page.child('picker-1'),two=page.child('picker-2');
  one.state('id',1).set(2);
  assert.equal(two.state('id',1).get(),1);
  const data=root.state('changes',0);
  const listener=()=>{data.set(data.get()+1);root.emit('posted');};
  root.on('posted',listener,module.signal);
  root.on('posted',listener,module.signal);
  root.emit('posted');
  assert.equal(data.get(),1);
  assert.match(errors[0],/Circular/);
  let reads=0;
  const stock=module.resource('list',async()=>++reads,{maxAge:60000});
  assert.deepEqual(await Promise.all([stock.read(1),stock.read(1)]),[1,1]);
  assert.equal(await stock.read(1),1);
  module.invalidate('list');
  assert.equal(await stock.read(1),2);
  module.destroy();
  assert(one.signal.aborted && two.signal.aborted);
  assert.throws(()=>stock.get(),/destroyed/);
  root.emit('posted');
  assert.equal(data.get(),1);
  root.child('inventory');
  root.destroy();
});

test('trusted project extension activation orders dependencies and reverses failures',()=>{
  const closed=[];
  const spec=(name,needs=[])=>({kind:'step',name,needs,api:1,setup:({signal})=>{
    signal.addEventListener('abort',()=>closed.push(name));
    return {value:()=>name};
  }});
  const r=createExtensions();
  r.install([spec('submit',['step/validate']),spec('validate')]);
  assert.equal(r.get('step','submit')(),'submit');
  assert.throws(()=>r.install([spec('submit')]),/duplicate/);
  assert.throws(()=>r.install([spec('load'),spec('sync',['step/missing'])]),/Missing/);
  assert.throws(()=>r.install([spec('loop',['step/loop'])]),/Circular/);
  assert.throws(()=>r.install([{...spec('create'),api:2}]),/Incompatible/);
  assert.throws(()=>r.install([spec('check'),{...spec('broken'),setup(){throw Error('failed');}}]),/failed/);
  r.destroy();
  assert.deepEqual(closed,['load','check','submit','validate']);
});

test('module graph uses parsed local imports, verifies owners and updates renamed dependencies',()=>{
  const item=(id,depends=[])=>({id,depends,title:id,roles:[],version:'1.0.0',files:['pages/'+id+'.html']});
  const config={version:1,modules:[item('sale',['goods']),item('goods')]};
  const entries=new Set(config.modules.flatMap(m=>m.files));
  const uses={'pages/sale.html':['pages/goods.html']};
  assert.match(inspectModules(config,entries,uses).errors.join(),/循环/);
  assert.throws(()=>serializeModules(config,new Set()),/缺少/);
  const next=changeModule(config,'goods',{...item('goods'),id:'catalog'});
  assert.equal(next.modules[0].depends[0],'catalog');
  assert.equal(JSON.parse(serializeModules(next,entries)).modules[0].id,'catalog');
  assert.throws(()=>unpackModule(next,{format:1,module:next.modules[0],requires:[],files:[{entry:'../invalid.js',text:'x'}]}),/移植/);
});

test('every business template emits round-trippable sources, isolated step precision and early validation',()=>{
  for(const template of Object.keys(templates)){
    const {files,next}=instantiate({template,id:'entry',title:'Catalog',fields:'id,parent,qty,price',url:'/api/items',path:'items'});
    const source=files.get(next.entry+'.data.js');
    assert.equal(emit(parseModule(source).model),source);
  }
  const model={sources:[{name:'start',type:'state',value:1},{name:'amount',type:'derived',from:'start',expression:'multiply',operand:'2',
    pipeline:[{expression:'divide',operand:'3',precision:5,rounding:'even'}]}],events:[],bindings:[]};
  assert.match(emit(model),/pipeline\[0\]\.precision/);
  model.sources[1].pipeline[0].precision=-1;
  assert.throws(()=>emit(model),/精度/);
});
