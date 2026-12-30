import { sortable, imageUpload, bulkDelete } from './business.js';
import { createTable } from './netbaui-data.min.js';
import { createPager } from './paging.js';
import { mountResource } from './resource.js';
import { createLookups } from './lookups.js';

const byId = id => document.getElementById(id);
const names = ['林沐','周祺','陈语','许川'];
function sample(field, i) {
  if (field.options.length) return field.options[i % field.options.length];
  if (field.name === 'name') return names[i % names.length];
  if (field.kind === 'email' || field.name === 'email') return ['lin','zhou','chen','xu'][i % 4] + '@example.test';
  if (field.kind === 'date') return '2026-01-0' + (i % 8 + 1);
  if (field.kind === 'boolean') return i % 2 === 0;
  if (['integer','number'].includes(field.kind)) return i + 1;
  return field.label + ' ' + (i + 1);
}
function put(obj, path, value) {
  if (!path) return value;
  const keys = path.split('.');
  const name = keys.pop();
  let current = obj;
  for (const k of keys) {
    if (!Object.hasOwn(current,k)) current[k] = Object.create(null);
    current = current[k];
  }
  current[name] = value;
  return obj;
}

let view;
// Exercise the generated selectors without ever contacting a business API.
function simulateDictionaries(page) {
  const fields=[...page.columns,...page.operations.flatMap(op=>op.fields)];
  const values=new Map();
  const sources=(page.dictionaries || []).map(d=>{
    if (!d.remote) return d;
    const options=fields.find(f=>f.dictionary===d.id && f.options.length)?.options;
    values.set(d.id,options || (d.kind==='boolean' ? [false,true] : d.kind==='string' ? ['A','B','C'] : [1,2,3]));
    const parent=d.remote.parameter || d.remote.path.includes('{');
    return {...d,remote:{operation:d.id,path:'/',rows:'',valueKey:'value',labelKey:'label',parameter:parent?'parent':''}};
  });
  const byId=new Map(sources.map(d=>[d.id,d]));
  function options({operation,query}) {
    const prefix=query.parent==null ? '' : query.parent+' · ';
    return values.get(operation).map((value,i)=>({value,label:prefix+byId.get(operation).name+' '+(i+1)}));
  }
  function record(i) {
    const row=Object.create(null);
    function fill(f) {
      if (!f || Object.hasOwn(row,f.name)) return;
      row[f.name]=sample(f,i);
      const d=byId.get(f.dictionary);
      if (!d || f.name===page.rowKey) return;
      if (f.dependsOn) fill(page.columns.find(p=>p.name===f.dependsOn));
      const choices=values.get(d.id) || (d.items || [])
        .filter(item=>item.parent==null || item.parent===String(row[f.dependsOn])).map(item=>item.value);
      if (choices.length) row[f.name]=choices[i%choices.length];
    }
    page.columns.forEach(fill);
    return row;
  }
  return {record,lookups:sources.length ? createLookups(sources,'',options,()=>true) : undefined};
}

export function preview(page) {
  view?.destroy();
  byId('active-page').textContent = byId('crumb').textContent = byId('title').textContent = page.title;
  view = simulate(page,byId('preview'),byId('trace'),byId('fail'),byId('empty'));
}

export function simulate(page,root,trace,failControl,emptyControl) {
  root.setAttribute('aria-label', page.title);
  trace.textContent = '等待操作';
  const { rowKey, rows, total, pageKey, sizeKey, paging, nextCursor, previousCursor } = page;
  const tools=page.interactions || {};
  const columns = page.columns.filter(c => c.visible);
  const list = page.operations.find(op => op.kind === 'list');
  const {record,lookups}=simulateDictionaries(page);
  let records = Array.from({ length:paging || page.hasMore ? 24 : 4 }, (_, i) => record(i));
  let sequence = records.length;
  function run(op, { id, query, body, signal }) {
    signal.throwIfAborted();
    const safe = Object.entries(query).filter(([k]) => !op.fields.some(f => f.writeOnly && f.name === k));
    const args = new URLSearchParams(safe).toString();
    const fail = failControl?.checked;
    const route = op.path.replace(/\{[^}]+\}/, () => encodeURIComponent(id));
    const request = op.method + ' ' + route + (args ? '?' + args : '') + (fail ? ' · 422' : op.method === 'GET' ? ' · 200' : ' · 204');
    trace.textContent = op.kind === 'list' && trace.dataset.last ? trace.dataset.last + ' → ' + request : request;
    trace.title = trace.textContent;
    trace.dataset.last = !fail && op.method !== 'GET' ? request : '';
    if (fail) throw new Error('模拟请求失败，请检查输入后重试');
    const row = records.find(r => r[rowKey] === id);
    if (op.kind === 'list') {
      let data = emptyControl?.checked ? [] : records.filter(r => Object.entries(query).every(([name, value]) =>
        name === pageKey || name === sizeKey || name===tools.sort || name===tools.direction || (Object.hasOwn(r,name) && op.fields.some(f=>f.name===name && f.dictionary)
          ? r[name]===value : Object.values(r).some(v => String(v).includes(String(value))))));
      const sort=tools.sort && query[tools.sort];
      if(sort)data.sort((a,b)=>String(a[sort]).localeCompare(String(b[sort]),'zh',{numeric:true})*(query[tools.direction]==='desc'?-1:1));
      const length = data.length;
      const size=query[sizeKey] || 10;
      const position=query[pageKey];
      const start=paging==='cursor' ? Number(position?.slice(1) || 0) : paging==='offset' ? position :
        (position-(paging==='zero'?0:1))*size;
      if (pageKey) data = data.slice(start,start+size);
      const result = put(Object.create(null), rows, data);
      if (total && rows) put(result,total,length);
      if (page.hasMore && rows) put(result,page.hasMore,start+size<length);
      if (paging==='cursor') {
        if (nextCursor && start+size<length) put(result,nextCursor,'c'+(start+size));
        if (previousCursor && start>0) put(result,previousCursor,'c'+Math.max(0,start-size));
      }
      return result;
    }
    if (op.kind === 'detail') {
      const item = Object.fromEntries(op.fields.filter(f => f.place === 'output').map(f => [f.name, row?.[f.name] ?? sample(f,0)]));
      return put(Object.create(null), op.result, item);
    }
    if (op.kind === 'delete') records = records.filter(r => r !== row);
    if (op.kind === 'edit' && row) Object.assign(row, body);
    if (op.kind === 'create') records.unshift({ ...body, ...(rowKey && { [rowKey]:++sequence }) });
    if (row && op.path.endsWith('/disable') && 'status' in row) row.status = '已停用';
  }
  trace.dataset.last = '';
  try {
    if (!page.operations.some(op=>!op.hidden)) throw new Error('请选择页面操作');
    if (list && !columns.length) throw new Error('请至少保留一个列表字段');
    if (page.operations.some(op => op.path.includes('{')) && (!list || !page.columns.some(f => f.name === rowKey)))
      throw new Error('行操作需要列表与有效的行键');
    const operations = page.operations.filter(op=>!op.hidden).map(op => ({ ...op, row:op.path.includes('{'),
      fields:op.fields.filter(f => f.visible), run:args => run(op,args),
      onSuccess:op.successEvent ? ()=>{
        trace.textContent+=' · '+op.successEvent;
        trace.title=trace.textContent;
        if (trace.dataset.last) trace.dataset.last=trace.textContent;
      } : undefined }));
    const sizes=list?.fields.find(f=>f.name===sizeKey)?.pageSizes;
    const pagination=sizes?.length ? {pageSize:sizes[0],pageSizes:sizes.length>1?sizes:[]} : undefined;
    const bulk=tools.bulk ? bulkDelete(tools.bulk,createTable,Number(tools.workers) || 1) : null;
    return mountResource(root, bulk?.create || createTable, { ...page, columns, pagination, bulk,
      order:tools.sort && tools.direction ? sortable(tools.sort,tools.direction) : null,
      upload:tools.field && tools.upload ? imageUpload(tools.field,tools.name,tools.upload,tools.result,async()=>put(Object.create(null),tools.result,'/example.jpg')) : null,
      pager:paging || page.hasMore ? createPager(page) : null }, operations, () => true,lookups);
  } catch (error) { lookups?.destroy(); root.textContent = error.message; }
}

export function destroyPreview() { view?.destroy(); }
