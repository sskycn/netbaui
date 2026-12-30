// Read-only reference fragments. Existing pages from 0.13.0 may be
// upgraded only when every generated line still matches the old emitter.
export const transform=`
function transform(s, data) {
  let value = read(data, s.path);
  if (Array.isArray(value)) {
    if (s.filter) {
      const match = String(resolve(s.filterValue) ?? '').toLowerCase();
      value = value.filter(item => String(read(item, s.filter) ?? '').toLowerCase().includes(match));
    }
    if (s.sort) value = [...value].sort((a, b) =>
      String(read(a, s.sort)).localeCompare(String(read(b, s.sort)), undefined, {numeric:true}) * (s.desc ? -1 : 1));
    if (s.size) {
      const start = Math.max(0, (Number(resolve(s.page)) || 1) - 1) * s.size;
      value = value.slice(start, start + s.size);
    }
    if (s.select) value = value.map(item => read(item, s.select));
  }
  if (s.compute === 'count') return value?.length ?? 0;
  if (s.compute === 'sum') return Array.isArray(value) ? value.reduce((n, v) => n + Number(v), 0) : 0;
  if (s.compute === 'not') return !value;
  return value;
}
`;
export const transport=String.raw`
async function send(s, {query, body}, signal, adapter) {
  const path = s.url.replace(/\{([\w-]+)\}/g, (_, key) => {
    const id = query[key];
    if (id == null || ['', '.', '..'].includes(String(id))) throw new Error('Missing parameter: ' + key);
    delete query[key];
    return encodeURIComponent(id);
  });
  if (adapter) return adapter({operation:s.name, method:s.method, path, query, headers:s.headers, body, signal});
  const url = new URL(path, location.origin);
  for (const [key, v] of Object.entries(query)) if (v != null) url.searchParams.set(key, v);
  const headers = new Headers(s.headers);
  if (body != null) headers.set('Content-Type','application/json');
  const response = await fetch(url, {method:s.method, headers, body:body == null ? undefined : JSON.stringify(body), signal});
  if (!response.ok) throw new Error(s.name + ' · HTTP ' + response.status);
  return response.status === 204 ? null : response.json();
}
`;
export const resources=debug=>`
const resources = new Map();
const loaders = new Map();
const ignore = () => {};
function publish(name, value, next) {
  const changed = status.get(name) !== next;
  status.set(name, next);
  if (!states.get(name).set(value) && changed) redraw(name);
}
async function load(name, refresh, event) {
  return loaders.get(name)(refresh, event);
}
function connect(s, resource, owned) {
  const name = s.name;
  resources.set(name, resource);
  status.set(name, resource.get().status);
  loaders.set(name, (refresh, event) => {
    const map = values => Object.fromEntries(Object.entries(values || {}).map(([key, v]) => [key, resolve(v, event)]));
    const query = map(s.params);
    const body = s.method === 'GET' || !s.body ? undefined : map(s.body);
    if (s.method && s.method !== 'GET') {
      if (resource.get().status === 'loading') return Promise.reject(new DOMException('Already submitting', 'AbortError'));
    } else if (refresh) resource.clear();
    ${debug?'trace("请求", name, {method:s.method, path:s.url, query});':''}
    return resource.read(owned ? JSON.stringify({query, body}) : query.key).then(data => {
      const value = read(data, s.path);
      if (s.path && value === undefined) throw new Error('Missing field: ' + s.path);
      return value;
    });
  });
  const update = snapshot => {
    const error = snapshot.status === 'error';
    const value = snapshot.status === 'ready' ? read(snapshot.data, s.path) : undefined;
    const missing = snapshot.status === 'ready' && s.path && value === undefined;
    publish(name, value, missing ? 'error' : snapshot.status);
    if (error || missing) message(error ? snapshot.error?.message || 'Request failed' : 'Missing field: ' + s.path, name);
    else if (snapshot.status === 'ready') {
      const out = document.querySelector('output[data-feedback]');
      if (out?.dataset.feedback === name) out.textContent = '';
    }
    ${debug?'trace(error || missing ? "错误" : "响应", name, error ? snapshot.error.message : {status:status.get(name), data:snapshot.data});':''}
  };
  resource.subscribe(update, {signal});
  if (!owned) update(resource.get());
  if (owned) cleanups.push(() => resource.destroy());
}
`;
export const render=debug=>`
const views = new Map();
function redraw(name) {
  for (const draw of views.get(name) || []) draw();
}
function view(name, draw) {
  if (!views.has(name)) views.set(name, []);
  views.get(name).push(draw);
  watch(name, draw);
}
function bind(b, update) {
  const el = element(b.target);
  const owner = pageData.sources.find(s => s.name === b.source)?.owner;
  if (owner && !element(owner).contains(el)) throw new Error('Binding outside component');
  if (b.kind === 'value' && ['file','password'].includes(el.type)) throw new Error('Unsupported control');
  function draw() {
    let value = read(get(b.source), b.path);
    if (b.dictionary && Object.hasOwn(b.dictionary, value)) value = b.dictionary[value];
    if (b.lookup) {
      const records = get(b.lookup);
      value = Array.isArray(records) ? read(records.find(r => read(r, b.key) === value), b.label) : '';
    }
    update(el, value, status.get(b.source) || 'ready', b);
    ${debug?'trace("绑定", b.target, {source:b.source, path:b.path, kind:b.kind});':''}
  }
  view(b.source, draw);
  if (b.lookup) watch(b.lookup, draw);
  draw();
}
`;
export const repeatedFields=`
const repeats = new Map();
function fillRows(el, data, binding) {
  if (!repeats.has(el)) {
    const host = document.createElement('div');
    el.append(host);
    const form = createForm(el);
    const fields = binding.key.split(',').map(k => ({name:k.trim(), label:k.trim()}));
    const rows = createRepeat(host, {form, fields});
    repeats.set(el, rows);
    cleanups.push(() => { rows.destroy(); form.destroy(); host.remove(); });
  }
  repeats.get(el).load(Array.isArray(data) ? data : []);
}
`;
export const options=`
function options(el, data, binding) {
  const selected = el.value;
  const choices = Array.isArray(data) ? data.map(item => new Option(read(item, binding.label), read(item, binding.key))) : [];
  el.replaceChildren(new Option('请选择', ''), ...choices);
  if (choices.some(option => option.value === selected)) el.value = selected;
}
`;
export const table=`
const tables = new Map();
function table(el, data, binding) {
  const rows = Array.isArray(data) ? data : [];
  if (!tables.has(el)) {
    const columns = binding.key.split(',').map(field => ({field:field.trim(), sortable:true}));
    const controller = createTable(el, {columns, data:rows, search:true, pagination:true});
    tables.set(el, controller);
    cleanups.push(() => controller.destroy());
  } else tables.get(el).setData(rows);
}
`;
