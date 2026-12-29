import { createTable } from './netbaui-data.min.js';
import { mountResource } from './resource.js';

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
export function preview(page) {
  view?.destroy();
  byId('active-page').textContent = byId('crumb').textContent = byId('title').textContent = page.title;
  view = simulate(page,byId('preview'),byId('trace'),byId('fail'),byId('empty'));
}

export function simulate(page,root,trace,failControl,emptyControl) {
  root.setAttribute('aria-label', page.title);
  trace.textContent = '等待操作';
  const { rowKey, rows, total, pageKey, sizeKey } = page;
  const columns = page.columns.filter(c => c.visible);
  const list = page.operations.find(op => op.kind === 'list');
  let records = Array.from({ length:4 }, (_, i) => Object.fromEntries(page.columns.map(f => [f.name,sample(f,i)])));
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
        name === pageKey || name === sizeKey || Object.values(r).some(v => String(v).includes(String(value)))));
      const length = data.length;
      if (pageKey) data = data.slice((query[pageKey]-1)*query[sizeKey], query[pageKey]*query[sizeKey]);
      const result = put(Object.create(null), rows, data);
      if (total && rows) put(result,total,length);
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
      fields:op.fields.filter(f => f.visible), run:args => run(op,args) }));
    return mountResource(root, createTable, { ...page, columns }, operations, () => true);
  } catch (error) { root.textContent = error.message; }
}

export function destroyPreview() { view?.destroy(); }
