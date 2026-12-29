import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { studioHeaders, workspace } from './studio-workspace.mjs';
import { selection } from '../compiler/rust/src/dev/studio/contract.js';

// Run the original mapping fixtures through the native editor endpoints.
function mapping(name, run) {
  test(name, () => workspace(async studio => {
    const headers = await studioHeaders(studio);
    async function post(path,body) {
      const response = await fetch(studio+path, {method:'POST',headers:{
        ...headers,
        'Content-Type':path==='document'?'application/octet-stream':'application/json'
      },body:JSON.stringify(body)});
      const json = await response.json();
      if (!response.ok) throw new Error(json.error);
      return json;
    }
    const parseContract = doc => post('document',doc);
    async function reconcile(groups,old) {
      const [match] = await post('reconcile',{groups,previous:[old]});
      if (match.error) throw new Error(match.error);
      return match;
    }
    await run(parseContract,reconcile);
  }));
}

function example() {
  return JSON.parse(readFileSync(new URL('../compiler/rust/src/dev/studio/example.json',import.meta.url),'utf8'));
}

for (const version of ['3.0.3','3.1.0']) mapping('Studio reads OpenAPI ' + version + ' without acquiring data or server settings', async (parseContract,reconcile) => {
  const doc = example();
  doc.openapi = version;
  doc.servers = [{url:'https://example.invalid'}];
  const fields = doc.components.schemas.Member.properties;
  fields.password = { type:'string', format:'password', writeOnly:true, default:'secret', example:'private' };
  fields.note = version === '3.1.0' ? {type:['string','null']} : {type:'string',nullable:true};
  const {groups,warnings} = await parseContract(doc);
  assert.deepEqual(warnings,[]);
  const [page] = groups;
  assert.equal(groups.length,1);
  assert.equal(page.rows,'data.items');
  assert.equal(page.total,'data.total');
  assert.equal(page.rowKey,'id');
  assert.equal(page.pageKey,'page');
  assert.equal(page.sizeKey,'limit');
  assert.equal(page.columns.some(f=>f.name==='password'),false);
  assert.equal(page.columns.at(-1).nullable,true);
  const find = kind => page.operations.find(o=>o.kind===kind);
  assert.deepEqual(find('create').fields.map(f=>f.name),['name','email','role','password','note']);
  assert.equal(find('create').fields[0].required,true);
  assert.equal(find('edit').fields[0].required,false);
  assert.equal(find('action').fields[0].name,'reason');
  assert.equal(find('delete').method,'DELETE');
  assert.doesNotMatch(JSON.stringify(groups),/example\.invalid|private|secret/);
});

mapping('nested list, count and detail envelopes use the same paths as generated requests', async parseContract=>{
  const doc=example();
  const json=path=>doc.paths[path].get.responses[200].content['application/json'];
  const object=properties=>({type:'object',properties});
  const list=json('/members').schema.properties.data.properties;
  doc.components.schemas.Page=object({records:list.items,pagination:object({totalCount:list.total})});
  const payload=object({page:{$ref:'#/components/schemas/Page'}});
  json('/members').schema=object({status:{type:'integer'},payload});
  const detail=json('/members/{id}');
  detail.schema=object({data:object({result:detail.schema})});
  const {groups:[page],warnings}=await parseContract(doc);
  assert.deepEqual(warnings,[]);
  assert.equal(page.rows,'payload.page.records');
  assert.equal(page.total,'payload.page.pagination.totalCount');
  assert.equal(page.pageKey,'page');
  const op=page.operations.find(o=>o.kind==='detail');
  assert.equal(op.result,'data.result');
  assert.ok(op.fields.some(f=>f.name==='name'));
  const query=doc.paths['/members'].get.parameters;
  query.find(field=>field.name==='page').name='cursor';
  const cursor=await parseContract(doc);
  assert.ok(cursor.warnings.some(w=>w.includes('cursor') && w.includes('游标')));
  assert.equal(cursor.groups[0].pageKey,'');
  assert.ok(cursor.groups[0].operations.find(op=>op.kind==='list').fields.some(f=>f.name==='cursor'));
  json('/members').schema.properties.result=payload;
  const conflict=await parseContract(doc);
  assert.ok(conflict.warnings.some(w=>w.includes('payload') && w.includes('result')));
  assert.ok(!conflict.groups.some(p=>p.columns.length));
  delete json('/members').schema.properties.result;
  payload.writeOnly=true;
  assert.ok(!(await parseContract(doc)).groups.some(p=>p.columns.length));
  delete payload.writeOnly;
  doc.components.schemas.Page=object({page:{$ref:'#/components/schemas/Page'}});
  const cycle=await parseContract(doc);
  assert.ok(cycle.warnings.some(w=>w.includes('递归')));
});

mapping('Swagger path parameters, query overrides, array response, allOf, body and fallback ID', async (parseContract,reconcile) => {
  const schema = { $ref:'#/definitions/Account' };
  const doc = {
    swagger:'2.0',
    definitions:{ Account:{ allOf:[
      {type:'object',properties:{id:{type:'integer',readOnly:true}}},
      {type:'object',properties:{active:{type:'boolean'}},required:['active']}
    ] } },
    paths:{'/accounts':{
      parameters:[{in:'query',name:'scope',type:'string',required:true}],
      get:{parameters:[{in:'query',name:'scope',type:'string',enum:['all','mine']}],
        responses:{200:{schema:{type:'array',items:schema}}}},
      post:{parameters:[{in:'body',name:'account',schema}],responses:{201:{}}}
    },'/accounts/{id}':{
      parameters:[{in:'path',name:'id',required:true,type:'integer'}],
      get:{responses:{200:{schema}}}
    }}
  };
  const { groups:[page], warnings } = await parseContract(doc);
  assert.deepEqual(warnings,[]);
  assert.equal(page.rows,'');
  const [list,create,detail] = page.operations;
  assert.equal(list.id,'GET /accounts');
  assert.equal(list.fields[0].required,false);
  assert.deepEqual(list.fields[0].options,['all','mine']);
  assert.deepEqual(create.fields.map(f => f.name),['scope','active']);
  assert.equal(detail.kind,'detail');
  assert.equal(detail.fields[1].kind,'boolean');
});

mapping('Malformed, recursive, external and unsupported inputs are diagnosed by operation', async (parseContract,reconcile) => {
  await assert.rejects(parseContract({paths:{}}),/OpenAPI/);
  for (const model of [
    { $ref:'https://example.invalid/model' },{ $ref:'#/components/schemas/Member' },
    { oneOf:[{type:'integer'},{type:'string'}] }, { type:'array' }, { type:'string',format:'binary' }
  ]) {
    const doc = example();
    doc.components.schemas.Member = model;
    const {warnings,groups} = await parseContract(doc);
    assert(warnings.some(m=>m.startsWith('POST /members ·')));
    assert(!groups.some(g=>g.operations.some(op=>op.kind==='create')));
  }
  const other = example();
  other.paths['/members'].get.parameters.push({in:'header',name:'tenant',required:true});
  assert.match((await parseContract(other)).warnings[0],/tenant/);
});

mapping('Re-import preserves names and order but restores inputs that became required', async (parseContract,reconcile) => {
  const [old] = (await parseContract(example())).groups;
  old.columns.reverse();
  old.columns[0].label = '自定义标题';
  old.operations.find(o=>o.kind==='edit').fields[0].visible = false;
  const changed = example();
  changed.paths['/members/{id}'].patch.requestBody.content['application/json'].schema.required = ['name'];
  delete changed.paths['/members/{id}'].delete;
  delete old.originals;
  const {page:next,review:{changes}} = await reconcile((await parseContract(changed)).groups,old);
  assert.equal(next.columns[0].label,'自定义标题');
  assert.equal(next.operations.find(o=>o.kind==='edit').fields[0].visible,true);
  assert.match(changes.join(' '),/约束变化.*DELETE/);
});

mapping('Sync follows IDs across route changes and carries overrides into new contract defaults', async (parseContract,reconcile) =>{
  const [model] = (await parseContract(example())).groups;
  const chosen = model.operations.filter(op=>op.kind!=='delete').map(op=>op.id);
  model.slug = 'people';
  model.title = 'Contacts';
  model.base = '/gateway';
  model.columns.find(f=>f.name==='email').label = 'Mail';
  model.operations.find(o=>o.kind==='edit').after = 'none';
  const old = selection(model,chosen);
  assert.doesNotMatch(JSON.stringify(old),/deleteMember/);
  const changed = example();
  for (const path of Object.keys(changed.paths)) {
    changed.paths['/v2'+path] = changed.paths[path];
    delete changed.paths[path];
  }
  const edit = changed.paths['/v2/members/{id}'].patch;
  edit.summary = 'Update';
  edit.requestBody.content['application/json'].schema.properties.role.enum.push('guest');
  changed.components.schemas.Member.properties.email.title = 'New mail';
  changed.components.schemas.Member.properties.name.title = 'New name';
  const data = changed.paths['/v2/members'].get.responses[200].content['application/json'].schema.properties.data.properties;
  data.records = data.items;
  delete data.items;
  const {page:next,review:{changes:notes,enabled}} = await reconcile((await parseContract(changed)).groups,old);
  const synced = selection(next,enabled);
  assert.equal(synced.slug,'people');
  assert.equal(synced.base,'/gateway');
  assert.equal(synced.title,'Contacts');
  assert.equal(synced.rows,'data.records');
  assert.equal(synced.columns.find(f=>f.name==='email').label,'Mail');
  assert.equal(synced.columns.find(f=>f.name==='name').label,'New name');
  assert.equal(synced.operations.find(o=>o.kind==='edit').label,'Update');
  assert.equal(synced.operations.find(o=>o.kind==='edit').after,'none');
  assert.ok(synced.operations.every(o=>o.path.startsWith('/v2/')));
  assert.match(notes.join(' '),/请求变化/);
  assert.match(notes.join(' '),/options/);
  assert.doesNotMatch(JSON.stringify(synced),/deleteMember/);
});

mapping('Route fallback, opt-in actions and ambiguous resources during sync', async (parseContract,reconcile) =>{
  const [old] = (await parseContract(example())).groups;
  const changed = example();
  delete changed.paths['/members'].post.operationId;
  changed.paths['/members'].put = {operationId:'newAction',responses:{204:{}}};
  const groups = (await parseContract(changed)).groups;
  const {page,review:{enabled}} = await reconcile(groups,old);
  assert(enabled.includes('POST /members'));
  assert(!enabled.includes('newAction'));
  await assert.rejects(reconcile([],old),/未找到/);
  await assert.rejects(reconcile([{...page,operations:page.operations.slice(0,1)},{...page,operations:page.operations.slice(1)}],old),/不同资源/);
});

mapping('Design choices follow matching fields and actions through changed types and repeated sync',async (parseContract,reconcile)=>{
  const [old]=(await parseContract(example())).groups;
  const column=(page,key)=>page.columns.find(f=>f.name===key);
  const operation=(page,kind)=>page.operations.find(op=>op.kind===kind);
  Object.assign(column(old,'id'),{align:'end',format:'number',width:156});
  Object.assign(column(old,'name'),{label:'项目昵称',customLabel:true,format:'badge'});
  const edit=operation(old,'edit');
  Object.assign(edit,{variant:'outline',submitLabel:'保存编辑',label:'保存资料',customLabel:true,after:'none'});
  Object.assign(edit.fields[0],{kind:'textarea',placeholder:'你的昵称',help:'展示给团队',visible:false});
  operation(old,'action').hidden=true;
  old.operations.reverse();
  const next=example();
  const member=next.components.schemas.Member.properties;
  member.id.type='string';
  member.name.title='项目昵称';
  delete member.status;
  member.city={type:'string',title:'所在地'};
  const update=next.paths['/members/{id}'].patch;
  update.operationId='updateContact';
  update.summary='保存资料';
  const body=update.requestBody.content['application/json'].schema;
  body.required=['name'];
  body.properties.name.enum=['A','B'];
  const {page,review}=await reconcile((await parseContract(next)).groups,old);
  assert.equal(column(page,'id').format,undefined);
  assert.equal(column(page,'id').width,156);
  assert.equal(column(page,'id').align,'end');
  assert.equal(column(page,'status'),undefined);
  assert.equal(page.columns.at(-1).name,'city');
  assert.equal(page.operations[0].id,old.operations[0].id);
  assert.equal(operation(page,'action').hidden,true);
  const field=operation(page,'edit').fields[0];
  assert.equal(field.kind,'string');
  assert.equal(field.visible,true);
  assert.equal(field.help,'展示给团队');
  assert.equal(field.placeholder,'你的昵称');
  assert.equal(operation(page,'edit').id,'updateContact');
  assert.equal(operation(page,'edit').variant,'outline');
  assert.equal(operation(page,'edit').submitLabel,'保存编辑');
  assert.equal(operation(page,'edit').after,'none');
  assert.match(review.changes.join(' '),/已恢复默认显示格式/);
  assert.match(review.changes.join(' '),/恢复显示/);
  assert.match(review.changes.join(' '),/恢复接口对应的控件/);
  member.name.title='文档新标题';
  update.summary='另一个标题';
  const {page:again}=await reconcile((await parseContract(next)).groups,page);
  assert.equal(column(again,'name').label,'项目昵称');
  assert.equal(column(again,'name').format,'badge');
  assert.equal(operation(again,'edit').label,'保存资料');
  next.paths['/members/{id}'].put=update;
  delete next.paths['/members/{id}'].patch;
  const changed=await reconcile((await parseContract(next)).groups,again);
  assert.equal(changed.review.confirmation,true);
  assert(!changed.review.enabled.includes('updateContact'));
  assert.equal(operation(changed.page,'edit').variant,'outline');
  assert.equal(operation(changed.page,'edit').fields[0].help,'展示给团队');
});

mapping('reconciliation reserves stable IDs globally before route fallback and rejects ambiguity',async(parseContract,reconcile)=>{
  const {groups:[page]}=await parseContract(example());
  const before=structuredClone(page);
  const [a,b]=before.operations;
  before.operations=[a,b];
  const moved={...b,path:a.path,method:a.method};
  const current={...page,operations:[moved]};
  const {review}=await reconcile([current],before);
  assert.deepEqual(review.missing,[a.id]);
  assert.deepEqual(review.enabled,[]);
  assert.equal(review.confirmation,true);
  await assert.rejects(reconcile([current,current],before),/多个操作匹配/);
  const fallback={...current,operations:[{...moved,id:'renamed'}]};
  await assert.rejects(reconcile([fallback,fallback],before),/多个操作匹配/);
});

mapping('dictionary sync detaches an incompatible ancestor and its dependent chain even in reverse order',async(parseContract,reconcile)=>{
  const {groups:[page]}=await parseContract(example());
  const old=structuredClone(page);
  const fields=['district','city','region'].map(name=>({...old.columns[0],kind:'integer',name}));
  old.columns=structuredClone(fields);
  page.columns=structuredClone(fields);
  old.dictionaries=fields.map(({name},i)=>({
    id:name,name,kind:'integer',items:[{value:1,label:'one',...(i<2?{parent:'1'}:{})}]
  }));
  for (const [i,f] of old.columns.entries()){
    f.dictionary=f.name;
    if (i<2) f.dependsOn=fields[i+1].name;
  }
  page.columns[2].kind='string';
  const result=await reconcile([page],old);
  for(const f of result.page.columns) {
    assert.equal(f.dictionary,undefined,f.name);
    assert.equal(f.dependsOn,undefined,f.name);
  }
  assert.equal(result.review.changes.filter(c=>c.includes('解除字典绑定')).length,3);
});

mapping('offset and opaque cursor pagination validate paths, types and sync without guessing',async (parse,reconcile)=>{
  const doc=example();
  const get=doc.paths['/members'].get;
  const fields=get.responses[200].content['application/json'].schema.properties.data.properties;
  const page=get.parameters.find(p=>p.name==='page');
  page.name='offset';
  const offset=(await parse(doc)).groups[0];
  assert.equal(offset.paging,'offset');
  assert.equal(offset.pageKey,'offset');
  page.name='cursor';
  page.schema={type:'string'};
  page.required=false;
  delete fields.total;
  fields.meta={type:'object',properties:{nextCursor:{type:'string'},prevCursor:{type:'string'}}};
  const cursor=(await parse(doc)).groups[0];
  assert.equal(cursor.paging,'cursor');
  assert.equal(cursor.nextCursor,'data.meta.nextCursor');
  assert.equal(cursor.previousCursor,'data.meta.prevCursor');
  assert.equal(cursor.sizeKey,'limit');
  assert.equal((await reconcile([cursor],cursor)).page.nextCursor,cursor.nextCursor);
  fields.nextPageToken={type:'string'};
  assert.ok(!(await parse(doc)).groups[0].paging);
  fields.nextPageToken.writeOnly=true;
  assert.equal((await parse(doc)).groups[0].paging,'cursor');
  fields.meta.properties.nextCursor.writeOnly=true;
  assert.ok(!(await parse(doc)).groups[0].paging);
});
