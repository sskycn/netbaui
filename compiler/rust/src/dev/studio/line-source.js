// Project-level hooks. The shared submission helper has no storage policy.
export const linesSource=guarded=>`import {convert} from '@netba/ui/dist/data/values.js';
import {submission} from '@netba/ui/dist/data/document.js';
${guarded?"import {user} from './session.js';":''}

const el = id => document.getElementById(id);
const kind = el('add').dataset.kind;
const scope = ${guarded?'user.get().id ?? user.get().name':"'local'"};
const key = JSON.stringify(['orders', location.pathname, scope, kind]);
const ticket = submission({
  read:() => JSON.parse(sessionStorage.getItem(key)),
  write:value => value ? sessionStorage.setItem(key, JSON.stringify(value)) : sessionStorage.removeItem(key),
  id:() => crypto.randomUUID()
});
let checking = false, retrying = false;
const draft = get => ({kind, supplier:get('supplier') || '', lines:get('lines')});
function controls() {
  const locked = !!ticket.pendingId;
  el('fields').disabled = locked;
  el('submit').disabled = ticket.busy || checking;
  el('submit').textContent = ticket.busy ? '正在提交…' : locked ? '重试原单' : '确认过账';
  el('receipt').hidden = !locked || el('submit').hidden;
  el('receipt').disabled = ticket.busy || checking;
  el('pending').textContent = !locked ? '' : ticket.busy ? '正在过账，请勿重复提交' : '结果待确认，请查询或按原请求重试 · ' + ticket.pendingId;
}
function editable() {
  if (ticket.pendingId || el('fields').disabled) throw new Error('请先核对未确认单据');
}
function valid() {
  const invalid = el('lines').querySelector(':invalid');
  if (invalid) {
    invalid.reportValidity();
    throw new Error('请检查明细行');
  }
}
export function restore({get, set, signal}) {
  el('fields').disabled = el('submit').disabled = true;
  const saved = ticket.restore();
  if (saved) {
    if (saved.kind !== kind || !Array.isArray(saved.lines)) throw new Error('单据草稿损坏，请先核对');
    set('lines', saved.lines);
    set('supplier', saved.supplier);
    set('requestId', ticket.pendingId || '');
  }
  controls();
  function store() {
    if (!ticket.pendingId) {
      try { ticket.edit(draft(get)); el('pending').textContent = ''; }
      catch { el('pending').textContent = '草稿保存失败，请检查浏览器存储'; }
    }
  }
  el('lines').addEventListener('nb:change', store, {signal});
  el('supplier')?.addEventListener('change', store, {signal});
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); }, {signal});
}
export function addLine({event, get, set}) {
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
}
export function clear({set}) {
  editable();
  ticket.edit(null);
  set('lines', []);
}
export function prepare({get,set}) {
  if (checking || ticket.busy || el('submit').hidden || el('submit').disabled) throw new Error('无法提交');
  valid();
  if (!get('lines').length) throw new Error('请先加入商品');
  if (kind === 'purchase' && !get('supplier')) throw new Error('请选择供应商');
  retrying = !!ticket.pendingId;
  const {draft:payload, requestId} = ticket.start(draft(get));
  controls();
  set('snapshot', payload);
  set('requestId', requestId);
}
export function failed({get, error, result}) {
  if (ticket.busy) {
    const rejected = error?.kind === 'business' || error?.status === 422 || (!retrying && [400,403].includes(error?.status));
    try { ticket.finish(get('requestId'), rejected ? 'rejected' : 'unknown'); }
    finally { controls(); }
  }
  checking = false;
  controls();
  return result;
}
export function confirmed({get,set}) {
  try {
    if (!ticket.finish(get('requestId'), 'confirmed')) throw new Error('回执与待确认单据不符');
    set('lines', []);
    set('snapshot', null);
    set('requestId', '');
  } finally { controls(); }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('inventory-change');
    channel.postMessage('posted');
    channel.close();
  }
}
export function query() {
  if (!ticket.pendingId || ticket.busy || checking) throw new Error('暂时无法查询');
  checking = true;
  controls();
}
export function reconcile(context) {
  checking = false;
  controls();
  const rows = context.result;
  const order = rows?.find(row => row.requestId === ticket.pendingId);
  if (!order) throw new Error('未查到确认回执，请稍后查询或重试原单');
  confirmed(context);
}
`;
