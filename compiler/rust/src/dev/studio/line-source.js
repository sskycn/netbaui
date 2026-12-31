// The application owns account boundaries, persistence and receipt semantics.
// IndexedDB serializes competing read/compare/write transactions across tabs.
export const journalSource=`export async function openJournal(scope, signal) {
  const db = await new Promise((resolve,reject) => {
    const open = indexedDB.open('inventory-documents', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts', {keyPath:'key'}).createIndex('scope','scope');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  db.onversionchange = () => db.close();
  signal.addEventListener('abort', () => db.close(), {once:true});
  const pointer = scope + ':active';
  const rescue = scope + ':editing';
  let key, version, saved, flushed = Promise.resolve();
  const outstanding = new Set();
  function list() {
    return new Promise((resolve,reject) => {
      const req = db.transaction('drafts').objectStore('drafts').index('scope').getAll(scope);
      req.onsuccess = () => resolve(req.result.sort((a,b) => b.time - a.time));
      req.onerror = () => reject(req.error);
    });
  }
  async function select(id) {
    await flushed;
    const docs = await list();
    if (id === undefined && sessionStorage.getItem(rescue)) {
      const local = JSON.parse(sessionStorage.getItem(rescue));
      const previous = docs.find(d => d.key === local.key);
      // Only replay an interrupted edit over our own revision chain.
      if (local.versions.includes(previous?.version ?? null) && !previous?.record.requestId) {
        key = local.key;
        version = previous?.version;
        write(local.record);
        await flushed;
        return select(key);
      }
      sessionStorage.removeItem(rescue);
    }
    const current = id === undefined ? docs.find(d => d.key === sessionStorage.getItem(pointer)) || docs[0] : docs.find(d => d.key === id);
    if (id && !current) throw new Error('单据已在其他窗口处理，请重新载入');
    key = current?.key || crypto.randomUUID();
    version = current?.version;
    saved = current?.record;
    sessionStorage.setItem(pointer, key);
    return docs;
  }
  function write(record, copy) {
    const value = structuredClone(record);
    const next = value ? crypto.randomUUID() : undefined;
    if (value && !value.requestId) {
      try {
        sessionStorage.setItem(rescue, JSON.stringify({key,record:value,versions:[version,...outstanding]}));
      } catch { /* IndexedDB remains authoritative. */ }
    }
    outstanding.add(next);
    flushed = flushed.then(() => new Promise((resolve,reject) => {
      const tx = db.transaction('drafts','readwrite');
      const store = tx.objectStore('drafts');
      const req = store.get(key);
      tx.onabort = () => reject(tx.error || new Error('单据已在其他窗口变更，请重新载入核对'));
      req.onsuccess = () => {
        if (req.result?.version !== version || (req.result && req.result.scope !== scope)) return tx.abort();
        if (copy) store.add(copy);
        if (value) store.put({key,scope,version:next,time:Date.now(),record:value});
        else store.delete(key);
      };
      tx.oncomplete = () => {
        version = next;
        saved = value;
        outstanding.delete(next);
        if (!outstanding.size) sessionStorage.removeItem(rescue);
        resolve();
      };
    }));
  }
  async function archive(duplicate) {
    await flushed;
    if (!saved?.conflict || saved.archived) throw new Error('请选择待核对的冲突单据');
    const copy = duplicate ? {key:crypto.randomUUID(),scope,version:crypto.randomUUID(),time:Date.now(),
      record:{draft:saved.draft, copiedFrom:saved.requestId}} : null;
    write({...saved,archived:Date.now(),copy:copy?.key}, copy);
    await flushed;
    return copy?.key || key;
  }
  return {select, list, write, archive, read:() => saved, flush:() => flushed, current:() => key};
}
`;
export const linesSource=guarded=>`import {convert, compareField} from '@netba/ui/dist/data/values.js';
import {submission} from '@netba/ui/dist/data/document.js';
import {openJournal} from './journal.js';
${guarded?"import {user} from './session.js';":''}

const el = id => document.getElementById(id);
const kind = el('add').dataset.kind;
const scope = ${guarded?'user.get().id ?? user.get().name':"'local'"};
const key = JSON.stringify(['orders', location.pathname, scope, kind]);
let book, ticket, checking = false, retrying = false, blocked = false;
const draft = get => ({kind, supplier:get('supplier') || '', lines:get('lines')});
function controls() {
  const locked = !!ticket?.pendingId;
  const busy = blocked || checking || ticket?.busy;
  el('fields').disabled = busy || locked;
  el('submit').disabled = busy || ticket?.conflicted;
  el('blank').disabled = el('drafts').disabled = busy;
  el('submit').textContent = ticket?.busy ? '正在提交…' : locked ? '重试原单' : '确认过账';
  const data = book?.read();
  el('receipt').hidden = !locked || el('submit').hidden || !!data?.archived;
  if (el('review')) el('review').hidden = !data?.conflict;
  if (data?.conflict && el('review')) {
    el('compare').textContent = data.difference || '请先查询回执。编号可能被其他账号使用，请向业务方核实。';
    for (const id of ['archive','copy']) el(id).disabled = busy || !!data.archived || !el('checked').checked;
    el('checked').disabled = busy || !!data.archived;
  }
  el('receipt').disabled = busy;
  if (!blocked) el('pending').textContent = data?.archived ? '已归档 · ' + data.requestId :
    !locked ? '' : ticket.conflicted ? '单据冲突，保留原单，请核对回执 · ' + ticket.pendingId :
    ticket.busy ? '正在过账，请勿重复提交' : '结果待确认，请查询或按原请求重试 · ' + ticket.pendingId;
}
function problem(error) {
  blocked = true;
  el('pending').textContent = '单据存储异常，已暂停操作 · ' + error.message;
  controls();
}
function choices(docs) {
  const menu = el('drafts');
  const options = docs.map(({key,record,time}) => new Option(
    (record.archived ? '已归档' : record.conflict ? '冲突' : record.requestId ? '待确认' : '草稿') + ' · ' + new Date(time).toLocaleString() +
    ' · ' + (record.requestId || record.draft.lines?.[0]?.name || '未命名'), key));
  if (!docs.some(d => d.key === book.current())) options.unshift(new Option('新单据',book.current()));
  menu.replaceChildren(...options);
  menu.value = book.current();
}
async function persist() {
  try {
    await book.flush();
    // Keep the picker current without rereading other drafts on each keystroke.
    const saved = book.read();
    const current = book.current();
    const recent = [...el('drafts').options].filter(o => o.value !== current);
    choices(saved ? [{key:current,record:saved,time:Date.now()}] : []);
    el('drafts').append(...recent);
  } catch (error) { problem(error); throw error; }
}
function editable() {
  if (!ticket || ticket.pendingId || el('fields').disabled) throw new Error('请先核对未确认单据');
}
function valid() {
  const invalid = el('lines').querySelector(':invalid');
  if (invalid) {
    invalid.reportValidity();
    throw new Error('请检查明细行');
  }
}
export async function restore({get, set, signal}) {
  async function select(id) {
    if (id !== undefined && (checking || blocked || ticket?.busy)) return;
    checking = true;
    controls();
    try {
      if (el('checked')) el('checked').checked = false;
      choices(await book.select(id));
      ticket = submission({...book, id:() => crypto.randomUUID()});
      const saved = ticket.restore();
      if (saved && (saved.kind !== kind || !Array.isArray(saved.lines))) throw new Error('单据草稿损坏，请先核对');
      set('lines', saved?.lines || []);
      set('supplier', saved?.supplier || '');
      set('requestId', ticket.pendingId || '');
      set('snapshot', ticket.pendingId ? saved : null);
    } catch (error) { problem(error); }
    finally { checking = false; controls(); }
  }
  try {
    if (scope == null || scope === '') throw new Error('无法识别账号');
    book = await openJournal(key, signal);
    const legacy = sessionStorage.getItem(key);
    if (legacy) {
      const record = JSON.parse(legacy);
      const docs = await book.select('');
      if (!docs.some(d => JSON.stringify(d.record) === legacy)) {
        book.write(record);
        await book.flush();
      }
      sessionStorage.removeItem(key);
    }
    await select();
  } catch (error) { problem(error); return; }
  function store() {
    if (!ticket.pendingId && !el('fields').disabled) {
      ticket.edit(draft(get));
      persist().catch(problem);
    }
  }
  el('lines').addEventListener('nb:change', store, {signal});
  el('supplier')?.addEventListener('change', store, {signal});
  el('drafts').addEventListener('change', event => select(event.target.value), {signal});
  el('checked')?.addEventListener('change', controls, {signal});
  for (const id of ['archive','copy']) el(id)?.addEventListener('click', async () => {
    if (blocked || checking || !el('checked').checked || el(id).disabled) return;
    checking = true;
    controls();
    try {
      const key = await book.archive(id === 'copy');
      checking = false;
      await select(key);
    } catch (error) { problem(error); }
  }, {signal});
  el('blank').addEventListener('click', () => select(''), {signal});
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); }, {signal});
  window.addEventListener('focus', () => book.list().then(choices, problem), {signal});
}
export async function addLine({event, get, set}) {
  editable();
  valid();
  const id = convert(get('product'), {name:'product', kind:'integer', required:true});
  const qty = convert(event.target.querySelector('#qty').value, {name:'qty', kind:'integer', required:true, min:1});
  const stock = get('stock').find(item => item.id === id);
  if (!stock) throw new Error('请选择商品');
  const lines = get('lines').slice();
  const index = lines.findIndex(item => item.id === id);
  const count = qty + (lines[index]?.qty || 0);
  if (!Number.isSafeInteger(count)) throw new Error('数量超出范围');
  const price = convert(stock.price, {name:'price', kind:'decimal', min:0, required:true});
  const row = {id, name:stock.name, qty:count, price};
  if (index < 0) lines.push(row);
  else lines[index] = row;
  ticket.edit({...draft(get), lines});
  set('lines', lines);
  persist().catch(problem);
}
export async function clear({set}) {
  editable();
  ticket.edit(null);
  set('lines', []);
  await persist();
}
export async function prepare({get,set}) {
  if (checking || ticket.busy || el('submit').hidden || el('submit').disabled) throw new Error('无法提交');
  valid();
  if (!get('lines').length) throw new Error('请先加入商品');
  if (kind === 'purchase' && !get('supplier')) throw new Error('请选择供应商');
  retrying = !!ticket.pendingId;
  const {draft:payload, requestId} = ticket.start(draft(get));
  controls();
  await persist();
  set('snapshot', payload);
  set('requestId', requestId);
  ${guarded?"set('account', String(scope));":''}
}
export async function failed({get, error, result}) {
  if (ticket?.busy && !blocked) {
    const rejected = error?.kind === 'business' || error?.status === 422 || (!retrying && [400,403].includes(error?.status));
    try {
      ticket.finish(get('requestId'), error?.status === 409 ? 'conflict' : rejected ? 'rejected' : 'unknown');
      await persist();
    }
    finally { controls(); }
  }
  checking = false;
  controls();
  return result;
}
export async function confirmed({get,set}) {
  try {
    if (!ticket.finish(get('requestId'), 'confirmed')) throw new Error('回执与待确认单据不符');
    await persist();
    set('lines', []);
    set('snapshot', null);
    set('requestId', '');
  } finally { checking = false; controls(); }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('inventory-change');
    channel.postMessage('posted');
    channel.close();
  }
}
export function query() {
  if (!ticket.pendingId || ticket.busy || checking) throw new Error('暂时无法查询');
  if (el('checked')) el('checked').checked = false;
  checking = true;
  controls();
}
function differences(row, draft) {
  const value = row?.business || row;
  if (!value || !Array.isArray(value.lines)) return '回执内容不完整，请人工核查';
  const lines = ['字段 · 原单 → 服务端'];
  function compare(label, a, b, price = false) {
    if (a === b || (price && a != null && b != null && compareField('decimal')(a,b) === 0)) return;
    lines.push(label + ' · ' + (a ?? '缺失') + ' → ' + (b ?? '缺失'));
  }
  compare('类型',draft.kind,value.kind);
  compare('供应商',String(draft.supplier ?? ''),String(value.supplier ?? ''));
  for (let i=0; i<Math.max(value.lines.length,draft.lines.length); i++) {
    for (const [field,label] of [['id','商品'],['qty','数量'],['price','单价']]) {
      compare('第 ' + (i+1) + ' 行 ' + label,draft.lines[i]?.[field],value.lines[i]?.[field],field==='price');
    }
  }
  return lines.join('\\n');
}
function matches(row, draft) {
  const value = row.business || row;
  const compare = compareField('decimal');
  return value.kind === draft.kind && String(value.supplier ?? '') === String(draft.supplier ?? '') &&
    Array.isArray(value.lines) && value.lines.length === draft.lines.length &&
    value.lines.every((line,i) => {
      const item = draft.lines[i];
      return line?.id === item.id && line.qty === item.qty && ['number','string'].includes(typeof line.price) &&
        compare(line.price, item.price) === 0;
    });
}
export async function reconcile(context) {
  const rows = context.result?.filter(row => row.requestId === ticket.pendingId);
  if (!rows?.length) throw new Error('未查到确认回执，请稍后查询或重试原单');
  if (rows.length !== 1 || !matches(rows[0], book.read().draft)) {
    const difference = rows.length === 1 ? differences(rows[0],book.read().draft) : '同一编号存在多条回执';
    ticket.finish(ticket.pendingId, 'conflict');
    book.write({...book.read(), conflict:true, difference});
    await persist();
    throw new Error('回执与原单内容冲突');
  }
  await confirmed(context);
}
`;
