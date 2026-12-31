// Page data
// Controller 4
import { createState } from '@netba/ui/state';
import { createResource } from '@netba/ui/resource';
import { createTable } from '@netba/ui/table';
import { detailRows } from '@netba/ui/dist/data/details.js';
import { scheduler, actionRunner } from '@netba/ui/dist/data/schedule.js';
import { createRequest } from '@netba/ui/dist/data/response.js';
import { groupOf, readGroup, writeGroup } from '@netba/ui/dist/form/binding.js';
const pageData = {
  "sources": [
    {
      "name": "doc",
      "type": "state",
      "value": {}
    },
    {
      "name": "rows",
      "type": "state",
      "value": []
    },
    {
      "name": "person",
      "type": "state"
    },
    {
      "name": "note",
      "type": "state"
    },
    {
      "name": "selected",
      "type": "state"
    },
    {
      "name": "mode",
      "type": "state"
    },
    {
      "name": "search",
      "type": "state"
    },
    {
      "name": "offset",
      "type": "state",
      "value": 0
    },
    {
      "name": "limit",
      "type": "state",
      "value": "50"
    },
    {
      "name": "state",
      "type": "state"
    },
    {
      "name": "catalog",
      "type": "api",
      "url": "/api/catalog",
      "method": "GET",
      "manual": false,
      "params": {},
      "body": {},
      "maxAge": 0
    },
    {
      "name": "people",
      "type": "api",
      "url": "/api/people",
      "method": "GET",
      "manual": false,
      "params": {},
      "body": {},
      "maxAge": 0
    },
    {
      "name": "list",
      "type": "api",
      "url": "/api/applications",
      "method": "GET",
      "manual": false,
      "position": "offset",
      "first": 0,
      "params": {
        "q": "$search",
        "status": "$state",
        "limit": "$limit",
        "offset": "$offset"
      },
      "body": {},
      "maxAge": 0
    },
    {
      "name": "fresh",
      "type": "api",
      "url": "/api/start",
      "method": "GET",
      "manual": true,
      "params": {},
      "body": {},
      "maxAge": 0
    },
    {
      "name": "load",
      "type": "api",
      "url": "/api/detail",
      "method": "GET",
      "manual": true,
      "params": {
        "id": "$selected"
      },
      "body": {},
      "maxAge": 0
    },
    {
      "name": "write",
      "type": "api",
      "url": "/api/applications",
      "method": "POST",
      "manual": true,
      "params": {},
      "body": {
        "id": "$doc.id",
        "version": "$doc.version",
        "mode": "$mode",
        "approver": "$person",
        "lines": "$rows"
      },
      "maxAge": 0
    },
    {
      "name": "decide",
      "type": "api",
      "url": "/api/applications",
      "method": "POST",
      "manual": true,
      "params": {},
      "body": {
        "id": "$doc.id",
        "version": "$doc.version",
        "mode": "$mode",
        "note": "$note"
      },
      "maxAge": 0
    }
  ],
  "bindings": [
    {
      "source": "rows",
      "target": "lines",
      "kind": "details",
      "key": "name,qty,price",
      "fixed": false,
      "precision": 2,
      "columns": [
        {
          "name": "product",
          "label": "商品",
          "kind": "string",
          "source": "catalog",
          "required": true,
          "unique": true
        },
        {
          "name": "qty",
          "label": "数量",
          "kind": "integer",
          "min": "1",
          "max": "999999",
          "required": true
        },
        {
          "name": "price",
          "label": "单价",
          "kind": "decimal",
          "op": "lookup",
          "left": "product",
          "right": "price",
          "snapshot": "priceChange",
          "required": true
        },
        {
          "name": "amount",
          "label": "金额",
          "kind": "decimal",
          "op": "multiply",
          "left": "qty",
          "right": "price",
          "precision": 2,
          "required": true,
          "total": true
        }
      ],
      "incremental": true
    },
    {
      "source": "people",
      "target": "person",
      "kind": "options",
      "key": "name",
      "label": "name"
    },
    {
      "source": "person",
      "target": "person",
      "kind": "value"
    },
    {
      "source": "note",
      "target": "note",
      "kind": "value"
    },
    {
      "source": "search",
      "target": "query",
      "kind": "value"
    },
    {
      "source": "offset",
      "target": "offset",
      "kind": "value"
    },
    {
      "source": "limit",
      "target": "limit",
      "kind": "value"
    },
    {
      "source": "state",
      "target": "state",
      "kind": "value"
    },
    {
      "source": "doc",
      "target": "owner",
      "kind": "text",
      "path": "owner"
    },
    {
      "source": "doc",
      "target": "status",
      "kind": "text",
      "path": "status"
    },
    {
      "source": "doc",
      "target": "assigned",
      "kind": "text",
      "path": "approver"
    },
    {
      "source": "doc",
      "target": "feedback",
      "kind": "text",
      "path": "note"
    },
    {
      "source": "doc",
      "target": "amount",
      "kind": "text",
      "path": "total"
    },
    {
      "source": "doc",
      "target": "edit",
      "kind": "show",
      "path": "canEdit"
    },
    {
      "source": "doc",
      "target": "review",
      "kind": "show",
      "path": "canEdit",
      "equals": "false"
    },
    {
      "source": "doc",
      "target": "decision",
      "kind": "show",
      "path": "canDecide"
    },
    {
      "source": "doc",
      "target": "history",
      "kind": "table",
      "path": "history",
      "key": "version,actor,action,note",
      "search": false,
      "pagination": false,
      "titles": {
        "version": "版本",
        "actor": "处理人",
        "action": "动作",
        "note": "意见"
      },
      "labels": {
        "empty": "暂无记录",
        "pageSize": "每页条数",
        "previous": "上一页",
        "next": "下一页",
        "page": "第",
        "total": "共",
        "records": "条记录",
        "select": "选择",
        "selected": "条已选",
        "clearSelection": "取消选择",
        "search": "搜索",
        "noResults": "没有匹配记录"
      }
    },
    {
      "source": "doc",
      "target": "items",
      "kind": "table",
      "path": "lines",
      "key": "name,qty,price,amount",
      "search": false,
      "pagination": false,
      "titles": {
        "name": "商品",
        "qty": "数量",
        "price": "单价",
        "amount": "金额"
      },
      "labels": {
        "empty": "暂无记录",
        "pageSize": "每页条数",
        "previous": "上一页",
        "next": "下一页",
        "page": "第",
        "total": "共",
        "records": "条记录",
        "select": "选择",
        "selected": "条已选",
        "clearSelection": "取消选择",
        "search": "搜索",
        "noResults": "没有匹配记录"
      }
    },
    {
      "source": "list",
      "target": "requests",
      "kind": "table",
      "path": "items",
      "key": "owner,approver,status,total,id",
      "search": false,
      "pagination": false,
      "titles": {
        "owner": "申请人",
        "approver": "审批人",
        "status": "状态",
        "total": "金额",
        "id": "申请编号"
      },
      "labels": {
        "empty": "暂无记录",
        "pageSize": "每页条数",
        "previous": "上一页",
        "next": "下一页",
        "page": "第",
        "total": "共",
        "records": "条记录",
        "select": "选择",
        "selected": "条已选",
        "clearSelection": "取消选择",
        "search": "搜索",
        "noResults": "没有匹配记录"
      },
      "selection": "selected",
      "rowKey": "id"
    },
    {
      "source": "list",
      "target": "count",
      "kind": "text",
      "path": "count"
    },
    {
      "source": "list",
      "target": "sum",
      "kind": "text",
      "path": "total"
    },
    {
      "source": "catalog",
      "target": "session-error",
      "kind": "error"
    },
    {
      "source": "write",
      "target": "update-error",
      "kind": "error"
    },
    {
      "source": "decide",
      "target": "decision-error",
      "kind": "error"
    },
    {
      "source": "load",
      "target": "open-error",
      "kind": "error"
    }
  ],
  "events": [
    {
      "target": "prices",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "refresh",
          "target": "catalog"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "desk",
      "on": "load",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "refresh",
          "target": "fresh"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "new",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "refresh",
          "target": "fresh"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "open",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "refresh",
          "target": "catalog"
        },
        {
          "kind": "refresh",
          "target": "load"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "draft",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "set",
          "target": "mode",
          "value": "draft"
        },
        {
          "kind": "request",
          "target": "write"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        },
        {
          "kind": "refresh",
          "target": "list"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "submit",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "set",
          "target": "mode",
          "value": "submit"
        },
        {
          "kind": "request",
          "target": "write"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        },
        {
          "kind": "refresh",
          "target": "list"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "approve",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "set",
          "target": "mode",
          "value": "approve"
        },
        {
          "kind": "request",
          "target": "decide"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        },
        {
          "kind": "refresh",
          "target": "list"
        }
      ],
      "success": [],
      "failure": []
    },
    {
      "target": "reject",
      "on": "click",
      "policy": "ignore",
      "lock": "desk",
      "steps": [
        {
          "kind": "set",
          "target": "mode",
          "value": "reject"
        },
        {
          "kind": "request",
          "target": "decide"
        },
        {
          "kind": "set",
          "target": "doc",
          "value": "$result"
        },
        {
          "kind": "set",
          "target": "rows",
          "value": "$result.lines"
        },
        {
          "kind": "set",
          "target": "person",
          "value": "$result.approver"
        },
        {
          "kind": "set",
          "target": "note",
          "value": "$result.note"
        },
        {
          "kind": "refresh",
          "target": "list"
        }
      ],
      "success": [],
      "failure": []
    }
  ]
};

const lifetime = new AbortController();
const {signal} = lifetime;
const states = new Map();
const status = new Map();
const cleanups = [];
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  lifetime.abort();
  for (const cleanup of cleanups) cleanup();
  states.clear();
}, {signal});

function element(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error('Element missing: ' + id);
  return el;
}
function listen(id, type, fn) {
  element(id).addEventListener(type, fn, {signal});
}
function read(value, path) {
  if (!path) return value;
  for (const key of path.split('.')) {
    if (value == null || !Object.hasOwn(value, key)) return;
    value = value[key];
  }
  return value;
}
function state(name, value) {
  const item = createState(value);
  states.set(name, item);
  cleanups.push(() => item.destroy());
}
function get(name) { return states.get(name).get(); }
function set(name, value) { if (!signal.aborted) states.get(name).set(value); }
function watch(name, fn) { states.get(name).subscribe(fn, {signal}); }
function input(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.type === 'number') return el.value === '' ? null : el.valueAsNumber;
  return el.value;
}
function resolve(value, event, result) {
  if (typeof value !== 'string' || !value.startsWith('$')) return value;
  if (value === '$input') return input(event.target);
  const [id, ...path] = value.slice(1).split('.');
  return read(id === 'result' ? result : get(id), path.join('.'));
}
function message(text, name = '') {
  let out = document.querySelector('output[data-feedback]');
  if (!out) {
    out = document.createElement('output');
    out.setAttribute('data-feedback', '');
    out.className = 'nb-alert';
    document.body.append(out);
  }
  out.dataset.feedback = name;
  out.textContent = String(text ?? '');
}

const {task, flush} = scheduler(signal);
const views = new Map();
const schema = new Map();
function view(name, draw) {
  if (!views.has(name)) views.set(name, []);
  views.get(name).push(draw);
  watch(name, draw);
}
function redraw(name) {
  for (const draw of views.get(name) || []) draw();
}
function publish(name, value, next) {
  const changed = status.get(name) !== next;
  status.set(name, next);
  if (!states.get(name).set(value) && changed) redraw(name);
}
function compute(s, fn) {
  const run = () => {
    try { fn(); }
    catch (error) {
      status.set(s.name, 'error');
      set(s.name, undefined);
      redraw(s.name);
      message(error.message, s.name);

    }
  };
  schema.set(s.name, schema.get(s.from));
  run();
  return task(run);
}

const requestHttp = createRequest(fetch, location.origin);
async function send(s, {query, body}, signal, adapter = requestHttp) {

  const path = s.url.replace(/\{([\w-]+)\}/g, (_, key) => {
    const id = query[key];
    if (id == null || ['', '.', '..'].includes(String(id))) throw new Error('Missing parameter: ' + key);
    delete query[key];
    return encodeURIComponent(id);
  });
  const result = await adapter({operation:s.name, method:s.method, path, query, headers:s.headers, body, signal, responseType:s.responseType});
  if (s.successPath && read(result, s.successPath) !== s.successValue) {
    throw Object.assign(new Error(result?.message || s.name + ' · Business error'), {kind:'business', fields:result?.errors});
  }
  return result;
}

const resources = new Map();
const loaders = new Map();
const ignore = () => {};
async function load(name, refresh, event, owner) {
  flush();
  owner?.throwIfAborted();
  return loaders.get(name)(refresh, event, owner);
}
function connect(s, resource, owned) {
  const name = s.name;
  const write = s.method && s.method !== 'GET';
  resources.set(name, resource);
  schema.set(name, s.fields);
  status.set(name, resource.get().status);
  let timer;

  const extract = data => {
    if (data == null) return null;
    const value = read(data, s.path);
    if (s.path && value === undefined) throw Object.assign(new Error('Missing field: ' + s.path), {kind:'mapping'});
    return value;
  };
  loaders.set(name, async (refresh, event, owner) => {
    clearTimeout(timer);
    const map = values => Object.fromEntries(Object.entries(values || {}).map(([key, v]) => [key, resolve(v, event)]));
    const query = map(s.params);
    const body = s.method === 'GET' || !s.body ? undefined : map(s.body);
    const key = owned ? JSON.stringify({query, body}) : query.key;
    if (write && resource.get().status === 'loading') throw new DOMException('Already submitting', 'AbortError');
    if (!write && refresh) { if (!s.position || resource.get().status !== 'loading' || resource.get().key !== key) resource.clear(); }

    const pending = resource.read(key);
    const cancel = () => {
      const current = resource.get();
      if (owned && !write && current.status === 'loading' && current.key === key) resource.clear();
    };
    owner?.addEventListener('abort', cancel, {once:true});
    try {
      const data = await pending;
      owner?.throwIfAborted();
      return extract(data);
    } finally {
      owner?.removeEventListener('abort', cancel);
    }
  });
  const update = snapshot => {
    let value, error = snapshot.error;
    if (snapshot.status === 'ready') {
      try { value = extract(snapshot.data);
        if (s.position) {
          const actual = read(snapshot.data, s.actual || s.position);
          if (s.pageTotal) set(s.pageTotal, snapshot.data?.total);
          if (actual != null) {
            if (!Number.isSafeInteger(actual) || actual < s.first) throw new Error('Invalid page position');
            syncing = true;
            try { set(s.params[s.position].slice(1), actual); } finally { syncing = false; }
          }
        }
       } catch (e) { error = e; }
    }
    publish(name, value, error ? 'error' : snapshot.status);
    if (error) message(error.message || 'Request failed', name);
    else if (snapshot.status === 'ready') {
      const out = document.querySelector('output[data-feedback]');
      if (out?.dataset.feedback === name) out.textContent = '';
    }

  };
  resource.subscribe(update, {signal});
  if (!owned) update(resource.get());
  cleanups.push(() => { clearTimeout(timer); if (owned) resource.destroy(); });
  let syncing = false;
  const reload = task(() => {
    const run = () => load(name).catch(ignore);
    if (s.debounce) {
      clearTimeout(timer);
      if (owned && resource.get().status === 'loading') resource.clear();
      timer = setTimeout(run, s.debounce);
    } else run();
  }, 1);
  return () => { if (!syncing) reload(); };
}

function bind(b, update) {
  const el = element(b.target);
  const owner = pageData.sources.find(s => s.name === b.source)?.owner;
  if (owner && !element(owner).contains(el)) throw new Error('Binding outside component');

  function draw() {
    let value = read(get(b.source), b.path);
    if (b.dictionary && Object.hasOwn(b.dictionary, value)) value = b.dictionary[value];
    if (b.lookup) {
      const records = get(b.lookup);
      value = Array.isArray(records) ? read(records.find(r => read(r, b.key) === value), b.label) : '';
    }

    update(el, value, status.get(b.source) || 'ready', b);

  }
  const render = task(draw, 2);
  view(b.source, render);
  if (b.lookup) watch(b.lookup, render);
  draw();
}

const writers = new Map();
function control(el, value, b) {
  const group = groupOf(el);
  writeGroup(group, value);
  if (writers.has(el)) return;
  const edit = event => {
    if (event.isComposing || event.target.matches(':disabled')) return;
    const next = readGroup(groupOf(el));
    if (next !== undefined) set(b.source, next);
  };
  for (const node of group) {
    writers.set(node, () => writeGroup(groupOf(el), get(b.source)));
    node.addEventListener('input', edit, {signal});
    node.addEventListener('change', edit, {signal});
  }
}

const hiddenDisplays = new WeakMap();
function visible(el, show) {
  el.hidden = !show;
  if (!show && !hiddenDisplays.has(el)) {
    hiddenDisplays.set(el, [el.style.display, el.style.getPropertyPriority('display')]);
    el.style.setProperty('display', 'none', 'important');
  } else if (show && hiddenDisplays.has(el)) {
    el.style.setProperty('display', ...hiddenDisplays.get(el));
    hiddenDisplays.delete(el);
  }
}

function options(el, data, binding) {
  const selected = new Set(Array.from(el.selectedOptions, option => option.value));
  const choices = Array.isArray(data) ? data.map(item => new Option(read(item, binding.label), read(item, binding.key))) : [];
  el.replaceChildren(...(el.multiple ? [] : [new Option('请选择', '')]), ...choices);
  for (const option of choices) if (selected.has(option.value)) option.selected = true;
  writers.get(el)?.();
}

const tables = new Map();
function table(el, data, binding) {
  const rows = Array.isArray(data) ? data : [];
  if (!tables.has(el)) {
    const columns = binding.key.split(',').map(key => {
      const field = key.trim();
      const f = schema.get(binding.source)?.find(item => item.name === field);
      return {field, title:binding.titles?.[field] || f?.label || field, sortable:true, value:row => read(row,field)};
    });
    const controller = createTable(el, {columns, data:rows, search:binding.search !== false, pagination:binding.pagination !== false, labels:binding.labels, rowKey:binding.rowKey, selection:binding.selection ? "single" : "none"});
    if (binding.selection) el.addEventListener("nb:selectionchange", () => set(binding.selection, controller.getSelectedRows()[0]?.[binding.rowKey] ?? null), {signal});
    tables.set(el, controller);
    cleanups.push(() => controller.destroy());
  } else tables.get(el).setData(rows);
}

function navigate(path) {
  const href = String(path).replace(/\{([\w-]+)\}/g, (_, key) => encodeURIComponent(get(key)));
  const url = new URL(href, location.href);
  if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) throw new Error('Local navigation only');
  location.assign(url);
}
state("doc", pageData.sources[0].value);
state("rows", pageData.sources[1].value);
state("person", pageData.sources[2].value);
state("note", pageData.sources[3].value);
state("selected", pageData.sources[4].value);
state("mode", pageData.sources[5].value);
state("search", pageData.sources[6].value);
state("offset", pageData.sources[7].value);
state("limit", pageData.sources[8].value);
state("state", pageData.sources[9].value);
state("catalog", pageData.sources[10].value);
const reload10 = connect(pageData.sources[10], createResource(async (key, {signal}) => send(pageData.sources[10], JSON.parse(key), signal), {maxAge: 0}), true);
state("people", pageData.sources[11].value);
const reload11 = connect(pageData.sources[11], createResource(async (key, {signal}) => send(pageData.sources[11], JSON.parse(key), signal), {maxAge: 0}), true);
state("list", pageData.sources[12].value);
const reload12 = connect(pageData.sources[12], createResource(async (key, {signal}) => send(pageData.sources[12], JSON.parse(key), signal), {maxAge: 0}), true);
state("fresh", pageData.sources[13].value);
const reload13 = connect(pageData.sources[13], createResource(async (key, {signal}) => send(pageData.sources[13], JSON.parse(key), signal), {maxAge: 0}), true);
state("load", pageData.sources[14].value);
const reload14 = connect(pageData.sources[14], createResource(async (key, {signal}) => send(pageData.sources[14], JSON.parse(key), signal), {maxAge: 0}), true);
state("write", pageData.sources[15].value);
const reload15 = connect(pageData.sources[15], createResource(async (key, {signal}) => send(pageData.sources[15], JSON.parse(key), signal), {maxAge: 0}), true);
state("decide", pageData.sources[16].value);
const reload16 = connect(pageData.sources[16], createResource(async (key, {signal}) => send(pageData.sources[16], JSON.parse(key), signal), {maxAge: 0}), true);
watch("search", () => set("offset", 0));
watch("state", () => set("offset", 0));
watch("limit", () => set("offset", 0));
watch("search", reload12);
watch("state", reload12);
watch("limit", reload12);
watch("offset", reload12);
const syncRows0 = detailRows(element("lines"), pageData.bindings[0], null, signal, get);
bind(pageData.bindings[0], (el, value) => syncRows0(value));
watch("catalog", task(syncRows0.options, 2));
bind(pageData.bindings[1], (el, value, status, b) => { options(el, value, b); });
bind(pageData.bindings[2], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[3], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[4], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[5], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[6], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[7], (el, value, status, b) => { control(el, value, b); });
bind(pageData.bindings[8], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[9], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[10], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[11], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[12], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[13], (el, value, status, b) => { visible(el, b.equals == null ? !!value : String(value) === b.equals); });
bind(pageData.bindings[14], (el, value, status, b) => { visible(el, b.equals == null ? !!value : String(value) === b.equals); });
bind(pageData.bindings[15], (el, value, status, b) => { visible(el, b.equals == null ? !!value : String(value) === b.equals); });
bind(pageData.bindings[16], (el, value, status, b) => { table(el, value, b); });
bind(pageData.bindings[17], (el, value, status, b) => { table(el, value, b); });
bind(pageData.bindings[18], (el, value, status, b) => { table(el, value, b); });
bind(pageData.bindings[19], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[20], (el, value, status, b) => { el.textContent = String(value ?? ""); });
bind(pageData.bindings[21], (el, value, status, b) => { visible(el, status === "error"); });
bind(pageData.bindings[22], (el, value, status, b) => { visible(el, status === "error"); });
bind(pageData.bindings[23], (el, value, status, b) => { visible(el, status === "error"); });
bind(pageData.bindings[24], (el, value, status, b) => { visible(el, status === "error"); });
const handle0 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    pending = "catalog"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("prices", "click", event => { handle0(event); });
const handle1 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    pending = "fresh"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[1].steps[1].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[1].steps[2].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[1].steps[3].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[1].steps[4].value, event, result)); if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
handle1();
const handle2 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    pending = "fresh"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[2].steps[1].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[2].steps[2].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[2].steps[3].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[2].steps[4].value, event, result)); if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("new", "click", event => { handle2(event); });
const handle3 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    pending = "catalog"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;
    pending = "load"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[3].steps[2].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[3].steps[3].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[3].steps[4].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[3].steps[5].value, event, result)); if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("open", "click", event => { handle3(event); });
const handle4 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    set("mode", resolve(pageData.events[4].steps[0].value, event, result)); if (signal.aborted) return;
    flush(); if (!syncRows0.reportValidity()) return; set("rows", syncRows0.snapshot()); pending = "write"; result = await load(pending, false, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[4].steps[2].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[4].steps[3].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[4].steps[4].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[4].steps[5].value, event, result)); if (signal.aborted) return;
    pending = "list"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("draft", "click", event => { handle4(event); });
const handle5 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    set("mode", resolve(pageData.events[5].steps[0].value, event, result)); if (signal.aborted) return;
    flush(); if (!syncRows0.reportValidity()) return; set("rows", syncRows0.snapshot()); pending = "write"; result = await load(pending, false, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[5].steps[2].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[5].steps[3].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[5].steps[4].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[5].steps[5].value, event, result)); if (signal.aborted) return;
    pending = "list"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("submit", "click", event => { handle5(event); });
const handle6 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    set("mode", resolve(pageData.events[6].steps[0].value, event, result)); if (signal.aborted) return;
    pending = "decide"; result = await load(pending, false, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[6].steps[2].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[6].steps[3].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[6].steps[4].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[6].steps[5].value, event, result)); if (signal.aborted) return;
    pending = "list"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("approve", "click", event => { handle6(event); });
const handle7 = actionRunner("ignore", async (event, inputValue, signal, executionId) => {
  const lock = element("desk"); if (lock.inert) return; lock.inert = true;
  let result, pending;
  try {
    set("mode", resolve(pageData.events[7].steps[0].value, event, result)); if (signal.aborted) return;
    pending = "decide"; result = await load(pending, false, event, signal); pending = undefined; if (signal.aborted) return;
    set("doc", resolve(pageData.events[7].steps[2].value, event, result)); if (signal.aborted) return;
    set("rows", resolve(pageData.events[7].steps[3].value, event, result)); if (signal.aborted) return;
    set("person", resolve(pageData.events[7].steps[4].value, event, result)); if (signal.aborted) return;
    set("note", resolve(pageData.events[7].steps[5].value, event, result)); if (signal.aborted) return;
    pending = "list"; result = await load(pending, true, event, signal); pending = undefined; if (signal.aborted) return;

  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    result = error?.message || String(error);
    message(result, pending);
  } finally { lock.inert = false;  }
}, signal, error => message(error.message));
listen("reject", "click", event => { handle7(event); });
load("catalog").catch(ignore);
load("people").catch(ignore);
load("list").catch(ignore);
// End page data
