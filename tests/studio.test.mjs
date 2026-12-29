import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseContract, reconcile } from '../compiler/rust/src/dev/studio/contract.js';

function example() {
  return JSON.parse(readFileSync(new URL('../compiler/rust/src/dev/studio/example.json',import.meta.url),'utf8'));
}

for (const version of ['3.0.3','3.1.0']) test('Studio reads OpenAPI ' + version + ' without acquiring data or server settings',() => {
  const doc = example();
  doc.openapi = version;
  doc.servers = [{url:'https://example.invalid'}];
  const fields = doc.components.schemas.Member.properties;
  fields.password = { type:'string', format:'password', writeOnly:true, default:'secret', example:'private' };
  fields.note = version === '3.1.0' ? {type:['string','null']} : {type:'string',nullable:true};
  const {groups,warnings} = parseContract(doc);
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

test('Swagger path parameters, query overrides, array response, allOf, body and fallback ID',() => {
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
  const { groups:[page], warnings } = parseContract(doc);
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

test('Malformed, recursive, external and unsupported inputs are diagnosed by operation',() => {
  assert.throws(() => parseContract({paths:{}}),/OpenAPI/);
  for (const model of [
    { $ref:'https://example.invalid/model' },{ $ref:'#/components/schemas/Member' },
    { oneOf:[{type:'integer'},{type:'string'}] }, { type:'array' }, { type:'string',format:'binary' }
  ]) {
    const doc = example();
    doc.components.schemas.Member = model;
    const {warnings,groups} = parseContract(doc);
    assert(warnings.some(m=>m.startsWith('POST /members ·')));
    assert(!groups.some(g=>g.operations.some(op=>op.kind==='create')));
  }
  const other = example();
  other.paths['/members'].get.parameters.push({in:'header',name:'tenant',required:true});
  assert.match(parseContract(other).warnings[0],/tenant/);
});

test('Re-import preserves names and order but restores inputs that became required',() => {
  const [old] = parseContract(example()).groups;
  old.columns.reverse();
  old.columns[0].label = '自定义标题';
  old.operations.find(o=>o.kind==='edit').fields[0].visible = false;
  const changed = example();
  changed.paths['/members/{id}'].patch.requestBody.content['application/json'].schema.required = ['name'];
  delete changed.paths['/members/{id}'].delete;
  const [next] = parseContract(changed).groups;
  const changes = [];
  reconcile(next,old,changes);
  assert.equal(next.columns[0].label,'自定义标题');
  assert.equal(next.operations.find(o=>o.kind==='edit').fields[0].visible,true);
  assert.match(changes.join(' '),/约束变化.*DELETE/);
});
