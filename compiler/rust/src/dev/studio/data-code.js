// Only referenced helpers are emitted. Debug expressions are inserted
// exclusively in the temporary preview module.
export const derive=(sort,stats)=>`
function transform(s, data) {
  let value = read(data, s.path);
  if (Array.isArray(value)) {
    if (s.filter) {
      const wanted = resolve(s.filterValue);
      const match = String(wanted ?? '').toLowerCase();
      value = value.filter(item => s.equal ? String(read(item, s.filter)) === String(wanted)
        : String(read(item, s.filter) ?? '').toLowerCase().includes(match));
    }
    ${sort?`if (s.sort || s.order?.length) {
      const order = s.sort ? [{field:s.sort,type:s.sortType,desc:s.desc,nulls:s.nulls}, ...(s.order || [])] : s.order;
      const fields = schema.get(s.from);
      value = sortRows(value, order.map(rule => ({...rule, type:rule.type || fields?.find(f => f.name === rule.field)?.kind})), read);
    }`:''}
    if (s.size && !s.beforePage) {
      const start = Math.max(0, Math.floor(Number(resolve(s.page)) || 1) - 1) * s.size;
      value = value.slice(start, start + s.size);
    }
    if (s.select) value = value.map(item => read(item, s.select));
  }
  if (s.compute === 'count') return value?.length ?? 0;
  ${stats?`if (['sum','average','min','max'].includes(s.compute)) {
    return aggregate(Array.isArray(value) ? value : [], s.compute, s);
  }`:''}
  return s.compute === 'not' ? !value : value;
}
`;

export const request=(typed,defaultRequest)=>String.raw`
${defaultRequest?'const requestHttp = createRequest(fetch, location.origin);':''}
async function send(s, {query, body}, signal, adapter${defaultRequest?' = requestHttp':''}) {
  ${typed?'convertParameters(s.fields, query, body);':''}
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
`;

export const scheduling=debug=>`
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
      ${debug?'trace("计算错误", s.name, error.message);':''}
    }
  };
  schema.set(s.name, schema.get(s.from));
  run();
  return task(run);
}
`;

export const remote=(debug,conditional,paged)=>`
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
  ${debug?'let started, expires = 0;':''}
  const extract = data => {
    if (data == null) return null;
    const value = read(data, s.path);
    if (s.path && value === undefined) throw Object.assign(new Error('Missing field: ' + s.path), {kind:'mapping'});
    return value;
  };
  loaders.set(name, async (refresh, event, owner) => {
    clearTimeout(timer);
    const map = values => Object.fromEntries(Object.entries(values || {}).map(([key, v]) => [key, resolve(v, event)]));
    const query = map(s.params);${conditional?`
    if (s.waitFor && (query[s.waitFor] == null || query[s.waitFor] === "")) {
      resource.clear();
      return;
    }`:''}
    const body = s.method === 'GET' || !s.body ? undefined : map(s.body);
    const key = owned ? JSON.stringify({query, body}) : query.key;
    if (write && resource.get().status === 'loading') throw new DOMException('Already submitting', 'AbortError');
    if (!write && refresh)${paged?` { if (!s.position || resource.get().status !== 'loading' || resource.get().key !== key) resource.clear(); }`:' resource.clear();'}
    ${debug?`const last = resource.get();
    const hit = !write && Object.is(last.key, key);
    trace(hit && last.status === 'loading' ? '合并请求' : hit && last.status === 'ready' && performance.now() < expires ? '缓存命中' : '请求', name, {method:s.method, path:s.url, query, body});`:''}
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
      try { value = extract(snapshot.data);${paged?`
        if (s.position) {
          const actual = read(snapshot.data, s.actual || s.position);
          if (s.pageTotal) set(s.pageTotal, snapshot.data?.total);
          if (actual != null) {
            if (!Number.isSafeInteger(actual) || actual < s.first) throw new Error('Invalid page position');
            syncing = true;
            try { set(s.params[s.position].slice(1), actual); } finally { syncing = false; }
          }
        }
      `:''} } catch (e) { error = e; }
    }
    publish(name, value, error ? 'error' : snapshot.status);
    if (error) message(error.message || 'Request failed', name);
    else if (snapshot.status === 'ready') {
      const out = document.querySelector('output[data-feedback]');
      if (out?.dataset.feedback === name) out.textContent = '';
    }
    ${debug?`const now = performance.now();
    if (snapshot.status === 'loading') started = now;
    if (snapshot.status === 'ready') expires = now + (s.maxAge || 0);
    trace(error ? '错误' : snapshot.status === 'idle' ? '取消或失效' : '响应', name,
      {ms:Math.round(now - (started || now)), status:status.get(name), kind:error?.kind, error:error?.message, data:snapshot.data});`:''}
  };
  resource.subscribe(update, {signal});
  if (!owned) update(resource.get());
  cleanups.push(() => { clearTimeout(timer); if (owned) resource.destroy(); });
  ${paged?'let syncing = false;\n  const reload =':'return'} task(() => {
    const run = () => load(name).catch(ignore);
    if (s.debounce) {
      clearTimeout(timer);
      if (owned && resource.get().status === 'loading') resource.clear();
      timer = setTimeout(run, s.debounce);
    } else run();
  }, 1);${paged?`
  return () => { if (!syncing) reload(); };`:''}
}
`;
export const bindCode=(debug,format)=>`
function bind(b, update) {
  const el = element(b.target);
  const owner = pageData.sources.find(s => s.name === b.source)?.owner;
  if (owner && !element(owner).contains(el)) throw new Error('Binding outside component');
  ${debug?'let count = 0;':''}
  function draw() {${debug?'\n    const started = performance.now();':''}
    let value = read(get(b.source), b.path);
    if (b.dictionary && Object.hasOwn(b.dictionary, value)) value = b.dictionary[value];
    if (b.lookup) {
      const records = get(b.lookup);
      value = Array.isArray(records) ? read(records.find(r => read(r, b.key) === value), b.label) : '';
    }
    ${format?'if (b.format || b.fallback != null) value = formatted(value, b);':''}
    update(el, value, status.get(b.source) || 'ready', b);
    ${debug?'trace("绑定", b.target, {source:b.source, path:b.path, kind:b.kind, count:++count, ms:Math.round((performance.now()-started)*100)/100, value});':''}
  }
  const render = task(draw, 2);
  view(b.source, render);
  if (b.lookup) watch(b.lookup, render);
  draw();
}
`;
export const controls=`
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
`;
export const choices=twoWay=>`
function options(el, data, binding) {
  const selected = new Set(Array.from(el.selectedOptions, option => option.value));
  const choices = Array.isArray(data) ? data.map(item => new Option(read(item, binding.label), read(item, binding.key))) : [];
  el.replaceChildren(...(el.multiple ? [] : [new Option('请选择', '')]), ...choices);
  for (const option of choices) if (selected.has(option.value)) option.selected = true;
  ${twoWay?'writers.get(el)?.();':''}
}
`;
export const rows=`
const repeats = new Map();
function fillRows(el, data, binding) {
  if (!repeats.has(el)) {
    const host = document.createElement('div');
    el.append(host);
    const form = createForm(el);
    const fields = binding.key.split(',').map(k => {
      const name = k.trim();
      const f = schema.get(binding.source)?.find(item => item.name === name);
      return {name, label:f?.label || name, type:['number','integer'].includes(f?.kind) ? 'number' : f?.kind === 'boolean' ? 'checkbox' : 'text', required:f?.required, min:f?.min, max:f?.max};
    });
    const rows = createRepeat(host, {form, fields});
    const item = { rows };
    if (binding.writeBack) host.addEventListener('input', () => {
      const current = get(binding.source);
      item.last = rows.getValues().map((v, i) => ({...current?.[i], ...v}));
      set(binding.source, item.last);
    }, {signal});
    repeats.set(el, item);
    cleanups.push(() => { rows.destroy(); form.destroy(); host.remove(); });
  }
  const item = repeats.get(el);
  if (!item.last || item.last !== data) item.rows.load(Array.isArray(data) ? data : []);
}
`;
export const columns=(typed,master,record,titles)=>`
const tables = new Map();
function table(el, data, binding) {
  const rows = Array.isArray(data) ? data : [];
  if (!tables.has(el)) {
    const columns = binding.key.split(',').map(key => {
      const field = key.trim();
      const f = schema.get(binding.source)?.find(item => item.name === field);
      return {field, title:${titles?'binding.titles?.[field] || ':''}f?.label || field, sortable:true, value:row => read(row,field)${typed?', compare:f ? compareField(f.kind) : undefined':''}};
    });
    const controller = createTable(el, {columns, data:rows, search:binding.search !== false, pagination:binding.pagination !== false, labels:binding.labels${master?', rowKey:binding.rowKey, selection:binding.selection ? "single" : "none"':''}});
    ${master?'if (binding.selection) el.addEventListener("nb:selectionchange", () => set(binding.selection, '+(record?'(binding.record ? controller.getSelectedRows()[0] : controller.getSelectedRows()[0]?.[binding.rowKey]) ?? null':'controller.getSelectedRows()[0]?.[binding.rowKey] ?? null')+'), {signal});':''}
    tables.set(el, controller);
    cleanups.push(() => controller.destroy());
  } else tables.get(el).setData(rows);
}
`;
export const forms=dynamic=>`
const forms = new WeakSet();
function mapForm(el, value, binding) {
  if (!forms.has(el)) {
    ${dynamic?`if (binding.fieldsFrom) {
      const fields = schema.get(binding.fieldsFrom)?.filter(f => f.place === 'body') || [];
      if (!fields.length || el.querySelector('input,select,textarea')) throw new Error('Expected empty form and writable schema');
      const form = createDataForm(el, {fields:fields.map(controlField)});
      cleanups.push(() => form.destroy());
    }`:''}
    if (binding.writeBack) document.addEventListener('input', event => {
      if (event.target.form === el && !event.isComposing) set(binding.source, recordOf(el));
    }, {signal});
    forms.add(el);
  }
  fillForm(el, value);
}
`;

// Only generate the hierarchy adapter for pages that bind a tree table.
// The standard Table owns native cells, row lifecycle and teardown.
export const hierarchy=`
function hierarchy(el, binding) {
  const opened = new Set();
  let roots = [], tree = new Map();
  const columns = binding.key.split(',').map(key => {
    const field = key.trim();
    return {field, title:schema.get(binding.source)?.find(f => f.name === field)?.label || field, value:row => read(row, field)};
  });
  columns[0].render = (value, row, cleanup) => {
    const id = row[binding.rowKey];
    const node = tree.get(id);
    const label = document.createElement(node.children.length ? "button" : "span");
    label.style.marginInlineStart = Math.min(24, node.depth) * 1.25 + "em";
    label.textContent = String(value ?? id);
    if (node.children.length) {
      label.type = "button";
      label.className = "nb-button nb-button-sm";
      label.dataset.branch = String(node.index);
      label.setAttribute("aria-expanded", String(opened.has(id)));
      label.prepend(opened.has(id) ? "− " : "+ ");
      const toggle = () => {
        if (!opened.delete(id)) opened.add(id);
        draw();
        el.querySelector('[data-branch="' + node.index + '"]')?.focus();
      };
      label.addEventListener("click", toggle);
      cleanup(() => label.removeEventListener("click", toggle));
    }
    return label;
  };
  const controller = createTable(el, {columns, data:[], search:false, pagination:false});
  cleanups.push(() => controller.destroy());
  function draw() {
    const rows = [], stack = roots.slice().reverse();
    while (stack.length) {
      const node = stack.pop();
      rows.push(node.row);
      if (opened.has(node.id)) {
        for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
      }
    }
    controller.setData(rows);
  }
  return records => {
    const next = new Map(), top = [];
    for (const row of Array.isArray(records) ? records : []) {
      const id = row?.[binding.rowKey];
      if (typeof id !== "string" && !Number.isSafeInteger(id) || id === "" || next.has(id)) throw new Error("Missing or duplicate row key");
      next.set(id, {id, row, index:next.size, children:[], depth:0});
    }
    for (const node of next.values()) {
      const key = node.row[binding.parentKey];
      if (key == null || key === "") top.push(node);
      else if (next.has(key)) next.get(key).children.push(node);
      else throw new Error("Missing parent: " + key);
    }
    const queue = top.slice();
    for (let i = 0; i < queue.length; i++) for (const child of queue[i].children) {
      child.depth = queue[i].depth + 1;
      queue.push(child);
    }
    if (queue.length !== next.size) throw new Error("Cyclic parent reference");
    for (const id of opened) if (!next.has(id)) opened.delete(id);
    tree = next;
    roots = top;
    draw();
  };
}
`;
