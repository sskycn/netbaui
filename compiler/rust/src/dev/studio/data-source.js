// Only static JSON declarations are edited. Runtime code is selected at
// authoring time. Handwritten imports and hooks live outside the owned block.
const name=/^[A-Za-z_][\w-]{0,79}$/;
const path=/^[\w-]+(?:\.[\w-]+)*$/;
const own=v=>!['__proto__','prototype','constructor'].includes(v);
const start='// Page data\n',end='// End page data\n';
export const secret=/password|authorization|cookie|credential|secret|token|api[-_]?key|private[-_]?key/i;
const check=(ok,message)=>{if(!ok)throw new Error(message);};
const reference=value=>typeof value==='string' && value.startsWith('$')?value.slice(1).split('.')[0]:null;
export function order(sources){
  const result=[],seen=new Set(),active=new Set(),byName=new Map(sources.map(s=>[s.name,s]));
  check(sources.length===byName.size,'数据源名称重复');
  function visit(s){
    if(seen.has(s))return;
    check(!active.has(s),'数据源循环依赖 · '+s.name);
    active.add(s);
    for(const key of dependencies(s)){
      const item=byName.get(key);
      check(item,'找不到依赖 · '+key);
      check(!item.owner || item.owner===s.owner,'组件变量不能跨作用域引用');
      visit(item);
    }
    active.delete(s);
    seen.add(s);
    result.push(s);
  }
  sources.forEach(visit);
  return result;
}
function dependencies(s){
  return [...new Set([s.from,...[...Object.values(s.params || {}),...Object.values(s.body || {}),s.filterValue,s.page].map(reference)].filter(Boolean))];
}
function validateObject(data){
  if(data && typeof data==='object')for(const [k,v] of Object.entries(data)){
    check(own(k) && !secret.test(k),'禁止写入敏感配置或保留字段 · '+k);
    validateObject(v);
  }
}
export function validate(model){
  const {sources,bindings,events}=model;
  validateObject(model);
  const names=new Map(sources.map(s=>[s.name,s]));
  for(const s of order(sources)){
    for(const object of [s.params,s.body,s.headers])if(object!==undefined)check(object && typeof object==='object' && !Array.isArray(object),'参数、标头和请求体应是 JSON 对象');
    if(s.type==='path')check(Number.isSafeInteger(s.index),'请填写有效的路径段位置');
    check(typeof s.name==='string' && name.test(s.name) && own(s.name) && !['result','input'].includes(s.name),'请使用英文名称、数字和下划线');
    check(['state','json','api','derived','query','path','resource','shared','rendered'].includes(s.type),'不支持的数据源');
    if(s.type==='rendered')check(s.key,'请指定页面中包含初始数据的元素 ID');
    if(s.size!=null)check(Number.isSafeInteger(s.size) && s.size>0,'每页数量应为正整数');
    if(s.type==='api'){
      for(const match of String(s.url).matchAll(/\{([\w-]+)\}/g))check(Object.hasOwn(s.params || {},match[1]),'缺少路径参数 · '+match[1]);
      check(!/[{}]/.test(String(s.url).replace(/\{[\w-]+\}/g,'')),'无效的路径参数');
      check(/^\/(?!\/)[\w./{}~-]*$/.test(s.url) && !s.url.split('/').includes('..'),'请使用相对接口路径，参数单独填写');
      check(['GET','POST','PUT','PATCH','DELETE'].includes(s.method),'请求方法无效');
      for(const k of Object.keys(s.headers || {}))check(/^(Accept|Accept-Language|X-Locale|X-Client-Version)$/i.test(k),'自定义认证或非公开标头请使用项目请求适配器');
    }
    if(s.type==='derived')check(s.from,'请选择计算依赖');
    if(s.maxAge!=null)check(Number.isFinite(s.maxAge) && s.maxAge>=0,'缓存时间无效');
    if(s.module)check(/^(?:\.{1,2}\/)+[\w/-]+\.(?:js|ts|mjs)$/.test(s.module) && /^[a-zA-Z_]\w*$/.test(s.exported) && own(s.exported),'指定本地 JS/TS 路径与命名导出');
    if(['shared','resource'].includes(s.type))check(s.module,'请指定项目模块');
    for(const key of [s.path,s.filter,s.sort,s.select])if(key)check(path.test(key),'字段路径无效');
  }
  const visibility=new Set();
  for(const b of bindings){
    if(isVisibility(b) || b.kind==='style' && b.key==='display'){
      check(!visibility.has(b.target),'同一元素只能设置一种显示条件或 display 绑定');
      visibility.add(b.target);
    }
    const s=names.get(b.source);
    check(s && b.target,'请选择数据源和元素');
    check(!b.path || path.test(b.path),'绑定路径无效');
    if(b.kind==='value')check(['state','shared','query'].includes(s.type) && !b.path,'双向绑定需要可写变量');
    if(b.kind==='table' || b.kind==='repeat'){
      const keys=b.key?.split(',').map(k=>k.trim()) || [];
      check(keys.length && new Set(keys).size===keys.length && keys.every(k=>name.test(k) && own(k)),'请设置不重复的英文列名，用逗号分隔');
    }
    if(b.kind==='options')check(b.key && b.label,'选择项需要值和显示字段');
    if(b.kind==='retry')check((s.type==='api' && s.method==='GET') || s.type==='resource','仅可重试读取请求');
    if(b.kind==='value')check(!b.lookup && !b.dictionary,'双向绑定不支持单向映射');
    if(b.kind==='attr')check(/^(?:title|alt|placeholder|aria-[\w-]+|data-[\w-]+|disabled|checked|required)$/.test(b.key),'禁止绑定此属性');
    if(b.kind==='style')check(/^(?:color|background-color|font-size|width|height|opacity|display|visibility|--nb-[\w-]+)$/.test(b.key),'不支持此样式');
    if(b.lookup)check(names.has(b.lookup),'关联数据源不存在');
  }
  for(const e of events){
    check(['click','input','change','submit','load','nb:change'].includes(e.on),'不支持此事件');
    check(e.on==='load' || e.target,'请选择事件元素');
    if(e.when)check(names.has(e.when),'找不到条件变量');
    for(const field of ['steps','success','failure'])check(Array.isArray(e[field]) && e[field].length<=32,'每个分支最多 32 个动作');
    for(const a of [...e.steps,...e.success,...e.failure]){
      if(['open','close','validate'].includes(a.kind))check(a.target,'请填写目标元素 ID');
      if(a.kind!=='call'){
        const key=reference(a.value);
        if(key)check(['input','result'].includes(key) || names.has(key),'找不到动作变量 · '+key);
      }
      if(a.kind==='set' || a.kind==='message')check(Object.hasOwn(a,'value'),'请设置动作值');
      if(a.kind==='navigate')check(a.value,'请填写地址');
      if(a.kind==='set')check(['query','shared','state'].includes(names.get(a.target)?.type),'需要可写状态');
      if(['request','refresh','cancel'].includes(a.kind))check(['api','resource'].includes(names.get(a.target)?.type),'需要 API 或 Resource');
      if(a.kind==='call')check(/^(?:\.{1,2}\/)+[\w/-]+\.(?:js|ts|mjs)$/.test(a.target) && /^[a-zA-Z_]\w*$/.test(a.value),'需要本地模块和导出的函数名');
    }
  }
}
const isVisibility=b=>['show','loading','empty','error','retry'].includes(b.kind);
const q=JSON.stringify;
const declaration=model=>'const pageData = '+JSON.stringify(model,null,2)+';\n';
export function parseModule(text){
  if(text==null)return {model:{sources:[],bindings:[],events:[]},prefix:'',suffix:''};
  const nl=text.includes('\r\n')?'\r\n':'\n';
  const from=text.indexOf(start.trimEnd()+nl),to=text.indexOf(end.trimEnd()+nl,from);
  check(from>=0 && to>from && text.indexOf(start.trimEnd()+nl,from+1)<0 && text.indexOf(end.trimEnd()+nl,to+1)<0,'模块包含自定义逻辑，请在源码模式编辑');
  const body=text.slice(from,to+end.length+(nl.length-1)).replaceAll('\r\n','\n');
  const marker='const pageData = ',a=body.indexOf(marker)+marker.length,b=body.indexOf(';\n',a);
  const model=JSON.parse(body.slice(a,b));
  const expected=emit(model);
  check(body.slice(0,a)+declaration(model).slice(marker.length)+body.slice(b+2)===expected,'绑定逻辑已手动修改，请在源码模式维护或先移出生成区');
  return {model,prefix:text.slice(0,from),suffix:text.slice(to+end.length+(nl.length-1)),nl};
}

export function emit(model,debug){
  validate(model);
  const {sources,bindings,events}=model;
  const api=sources.some(s=>s.type==='api'), remote=api || sources.some(s=>s.type==='resource');
  const imports=[],init=[],observe=[],run=[],auto=[];
  const use=(mod,exported)=>{
    const symbol='hook'+imports.length;
    imports.push('import { '+exported+' as '+symbol+' } from '+q(mod)+';');
    return symbol;
  };
  if(sources.length)imports.push("import { createState } from '@netba/ui/state';");
  if(api)imports.push("import { createResource } from '@netba/ui/resource';");
  if(bindings.some(b=>b.kind==='repeat'))imports.push("import { createForm } from '@netba/ui/form';","import { createRepeat } from '@netba/ui/repeat';");
  if(bindings.some(b=>b.kind==='table'))imports.push("import { createTable } from '@netba/ui/table';");
  const trace=(kind,target,value)=>debug?'trace('+q(kind)+', '+target+', '+value+');':'';
  for(const s of order(sources)){
    const id=q(s.name),n=sources.indexOf(s),ref='pageData.sources['+n+']',deps=dependencies(s);
    const hook=s.module && use(s.module,s.exported);
    const read='read'+n;
    if(s.type==='shared'){
      init.push('states.set('+id+', '+hook+');');
    }else{
      init.push('state('+id+', '+ref+'.value);');
    }
    if(s.type==='rendered')init.push('set('+id+', JSON.parse(element('+q(s.key)+').textContent));');
    if(['query','path'].includes(s.type)){
      const key=q(s.key || s.name);
      init.push('function '+read+'() { set('+id+', '+(s.type==='query'?'new URL(location.href).searchParams.get('+key+')':'location.pathname.split("/").filter(Boolean).map(decodeURIComponent).at('+s.index+')')+' ?? '+ref+'.value); }',read+'();','window.addEventListener("popstate", '+read+', {signal});');
      if(s.type==='query')observe.push('watch('+id+', value => { const url = new URL(location.href); if (value == null || value === "") url.searchParams.delete('+key+'); else url.searchParams.set('+key+', value); history.replaceState(history.state, "", url); });');
    }
    if(s.type==='derived'){
      const value='transform('+ref+', get('+q(s.from)+'))';
      const trackStatus=remote && bindings.some(isVisibility);
      const derive=trackStatus
        ? 'publish('+id+', '+value+', status.get('+q(s.from)+') || "ready");'
        : 'set('+id+', '+value+');';
      init.push('function '+read+'() { '+derive+' }',read+'();');
      for(const dep of deps)observe.push((trackStatus && dep===s.from?'view':'watch')+'('+q(dep)+', '+read+');');
    }
    if(['api','resource'].includes(s.type)){
      const fixture=debug?.mocks?.get(s.name);
      const loader=fixture!==undefined?'async () => ('+q(fixture)+')':'async (key, {signal}) => send('+ref+', JSON.parse(key), signal'+(hook?', '+hook:'')+')';
      init.push('connect('+ref+', '+(s.type==='resource'?hook:'createResource('+loader+', {maxAge: '+(s.method==='GET' && s.maxAge || 0)+'})')+', '+(s.type==='api')+');');
      if(!s.manual && (!s.method || s.method==='GET')){
        auto.push('load('+id+').catch(ignore);');
        for(const dep of deps)observe.push('watch('+q(dep)+', () => load('+id+').catch(ignore));');
      }
    }
    if(debug)observe.push('watch('+id+', value => trace("状态", '+id+', value)); trace("状态", '+id+', get('+id+'));');
  }
  bindings.forEach((b,i)=>{
    const id=q(b.source),ref='pageData.bindings['+i+']',target=q(b.target);
    const kind=b.kind;
    const handler={
      text:'el.textContent = String(value ?? "");',
      href:'link(el, "href", value);',src:'link(el, "src", value);',
      show:'visible(el, !!value);',attr:'if (value == null || value === false) el.removeAttribute(b.key); else el.setAttribute(b.key, String(value));',
      style:'if (!/url|var|[;{}\\\\]/i.test(String(value))) el.style.setProperty(b.key, String(value ?? ""));',
      value:'if (el.type === "checkbox") el.checked = !!value; else if (el.value !== String(value ?? "")) el.value = value ?? "";',
      repeat:'fillRows(el, value, b);',list:'repeat(el, value, b);',options:'options(el, value, b);',table:'table(el, value, b);',
      form:'for (const field of el.elements) if (value && field.name && Object.hasOwn(value, field.name) && !["file","password"].includes(field.type)) { if (field.type === "checkbox") field.checked = !!value[field.name]; else field.value = value[field.name] ?? ""; }',
      loading:'visible(el, status === "loading");',empty:'visible(el, status === "ready" && (value == null || value === "" || Array.isArray(value) && !value.length));',
      error:'visible(el, status === "error");',retry:'visible(el, status === "error");'
    }[kind];
    check(typeof handler==='string','无法识别的绑定类型');
    run.push('bind('+ref+', (el, value, status, b) => { '+handler+' });');
    if(kind==='value')run.push('listen('+target+', "input", event => set('+id+', input(event.target)));');
    if(kind==='retry')run.push('listen('+target+', "click", () => load('+id+', true).catch(ignore));');
  });
  function step(a,ref){
    const target=q(a.target);
    const value='resolve('+ref+'.value, event, result)';
    const body={
      set:'set('+target+', '+value+');',
      request:'pending = '+target+'; result = await load(pending, false, event); pending = undefined;',
      refresh:'pending = '+target+'; result = await load(pending, true, event); pending = undefined;',
      cancel:'resources.get('+target+').clear();',
      message:'message('+value+');',
      open:'element('+target+').showModal();',close:'element('+target+').close();',
      validate:'if (!element('+target+').reportValidity()) return;',
      navigate:'navigate('+value+');'
    }[a.kind];
    const action=a.kind==='call'?'result = await '+use(a.target,a.value)+'({event, result, get, set, signal});':body;
    check(typeof action==='string','无法识别的动作');
    return [trace('动作',q(a.kind),target || '""'),action,'if (signal.aborted) return;'].filter(Boolean).join(' ');
  }
  events.forEach((e,i)=>{
    const seq=k=>e[k].map((a,j)=>step(a,'pageData.events['+i+'].'+k+'['+j+']')).join('\n    ');
    run.push((e.on==='load'?'async function ready'+i+'(event) {':'listen('+q(e.target)+', '+q(e.on)+', async event => {')+`
  ${e.on==='submit'?'event.preventDefault();':''}
  ${e.when?'if (!get('+q(e.when)+')) return;':''}
  let result, pending;
  try {
    ${seq('steps')}
    ${seq('success')}
  } catch (error) {
    if (signal.aborted || error?.name === 'AbortError') return;
    result = error?.message || String(error);
    ${trace('错误',q(e.target),'result')}
    ${e.failure.length?seq('failure'):'message(result, pending);'}
  }
${e.on==='load'?'}\nready'+i+'();':'});'}`);
  });
  const kinds=new Set(bindings.map(b=>b.kind));
  return start+imports.join('\n')+'\n'+declaration(model)+base+
    (debug?debuggerCode(debug):'')+
    (sources.some(s=>s.type==='derived')?transform:'')+
    (api?transport:'')+(remote?resources(debug):'')+
    (bindings.length?render(debug):remote?'function redraw() {}\n':'')+
    (bindings.some(isVisibility)?visibility:'')+
    (kinds.has('href')||kinds.has('src')||kinds.has('list')?links:'')+
    (kinds.has('repeat')?repeatedFields:'')+(kinds.has('list')?repeat:'')+(kinds.has('options')?options:'')+(kinds.has('table')?table:'')+
    (events.length?actions:'')+
    [...init,...observe,...run,...auto].join('\n')+'\n'+end;
}

const base=`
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
`;
const transform=`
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
const transport=String.raw`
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
const resources=debug=>`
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
const render=debug=>`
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
// Author CSS (including inline flex/grid) can override the UA hidden rule.
// Preserve the original value and priority across any number of redraws.
const visibility=`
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
`;
const links=`
function link(el, key, value) {
  let url;
  try { if (value) url = new URL(String(value), location.href); } catch {}
  if (url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) el.setAttribute(key, url.href);
  else el.removeAttribute(key);
}
`;
const repeatedFields=`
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
const repeat=`
function repeat(el, data, binding) {
  const fragment = document.createDocumentFragment();
  if (Array.isArray(data)) for (const item of data) {
    const row = document.createElement(['UL','OL'].includes(el.tagName) ? 'li' : 'div');
    const label = binding.key ? document.createElement('a') : row;
    label.textContent = String(read(item, binding.label) ?? '');
    if (label !== row) {
      link(label, 'href', read(item, binding.key));
      row.append(label);
    }
    fragment.append(row);
  }
  el.replaceChildren(fragment);
}
`;
const options=`
function options(el, data, binding) {
  const selected = el.value;
  const choices = Array.isArray(data) ? data.map(item => new Option(read(item, binding.label), read(item, binding.key))) : [];
  el.replaceChildren(new Option('请选择', ''), ...choices);
  if (choices.some(option => option.value === selected)) el.value = selected;
}
`;
const table=`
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
const actions=String.raw`
function navigate(path) {
  const href = String(path).replace(/\{([\w-]+)\}/g, (_, key) => encodeURIComponent(get(key)));
  const url = new URL(href, location.href);
  if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) throw new Error('Local navigation only');
  location.assign(url);
}
`;
export const debuggerCode=({origin})=>`
function trace(kind, target, data) {
  let text;
  try { text = JSON.stringify(data, (k,v) => /password|secret|authorization|cookie|credential|token|api[-_]?key|private[-_]?key/i.test(k) ? '***' : v); }
  catch { text = '[complex value]'; }
  parent.postMessage({type:'page-data', kind, target, text:text?.slice(0,2048) ?? ''}, ${q(origin)});
}
`;
