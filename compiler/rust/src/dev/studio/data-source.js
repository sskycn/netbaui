import * as code from './data-code.js';
import * as v1 from './data-v1.js';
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
  return [...new Set([s.from,...[...Object.values(s.params || {}),...Object.values(s.body || {}),s.filterValue,s.page,s.operand].map(reference)].filter(Boolean))];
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
    check(['state','json','api','derived','query','path','resource','shared','rendered','route'].includes(s.type),'不支持的数据源');
    if(s.type==='rendered')check(s.key,'请指定页面中包含初始数据的元素 ID');
    if(s.size!=null)check(Number.isSafeInteger(s.size) && s.size>0,'每页数量应为正整数');
    if(s.type==='api' && !s.contract){
      for(const match of String(s.url).matchAll(/\{([\w-]+)\}/g))check(Object.hasOwn(s.params || {},match[1]),'缺少路径参数 · '+match[1]);
      check(!/[{}]/.test(String(s.url).replace(/\{[\w-]+\}/g,'')),'无效的路径参数');
      check(/^\/(?!\/)[\w./{}~-]*$/.test(s.url) && !s.url.split('/').includes('..'),'请使用相对接口路径，参数单独填写');
      check(['GET','POST','PUT','PATCH','DELETE'].includes(s.method),'请求方法无效');
      for(const k of Object.keys(s.headers || {}))check(/^(Accept|Accept-Language|X-Locale|X-Client-Version)$/i.test(k),'自定义认证或非公开标头请使用项目请求适配器');
    }
    if(s.type==='derived'){
      check(s.from,'请选择计算依赖');
      if(s.expression){
        check(['multiply','add','subtract','less','equal'].includes(s.expression),'不支持此表达式');
        const rhs=reference(s.operand);
        check(rhs?path.test(s.operand.slice(1)) && names.has(rhs):typeof s.operand==='string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s.operand),'请输入数值或选择变量');
        for(const [id,field] of [[s.from,s.path],[rhs,String(s.operand).split('.').slice(1).join('.')]]){
          const source=names.get(id);
          const type=source?.fields?.find(f=>f.name===field)?.kind;
          check(!type || ['integer','decimal','number'].includes(type),'表达式需要数值字段 · '+field);
        }
      }
      check(['raw','sum','average','min','max','count','not'].includes(s.compute ?? 'raw'),'无效计算方式');
      for(const rule of s.order || [])check(path.test(rule.field),'排序字段无效');
    }
    if(s.contract)check(name.test(s.contract) && !s.contract.includes('-') && /^(?:\.{1,2}\/)+scripts\/data-contracts\.ts$/.test(s.catalog),'无效的项目接口');
    if(s.waitFor)check(s.type==='api' && s.method==='GET' && name.test(s.waitFor) && own(s.waitFor) && Object.hasOwn(s.params || {},s.waitFor),'请选择需要等值的 GET 参数');
    if(s.debounce!=null)check(Number.isInteger(s.debounce) && s.debounce>=0 && s.debounce<=60000,'防抖时间超出范围');
    if(s.precision!=null)check(Number.isInteger(s.precision) && s.precision>=0 && s.precision<=30,'精度范围 0 到 30');
    if(s.type==='route'){
      const ids=new Set(),paths=new Set();
      for(const route of s.routes){
        const shape=route.path.replace(/:[\w-]+/g,':');
        check(name.test(route.name) && !ids.has(route.name) && !paths.has(shape) && /^#?\/(?:[\w.-]+|:[\w-]+)?(?:\/(?:[\w.-]+|:[\w-]+))*\/?$/.test(route.path),'路由名称或路径无效、重复');
        ids.add(route.name);paths.add(shape);
        for(const f of route.params || [])check(name.test(f.name) && own(f.name),'无效路由参数');
      }
    }
    if(s.type==='api' && s.contract)check(['GET','POST','PUT','PATCH','DELETE'].includes(s.method),'请求方法无效');
    if(s.maxAge!=null)check(Number.isFinite(s.maxAge) && s.maxAge>=0,'缓存时间无效');
    if(s.module)check(/^(?:\.{1,2}\/)+[\w/-]+\.(?:js|ts|mjs)$/.test(s.module) && /^[a-zA-Z_]\w*$/.test(s.exported) && own(s.exported),'指定本地 JS/TS 路径与命名导出');
    if(['shared','resource'].includes(s.type))check(s.module,'请指定项目模块');
    function validateFields(fields,depth=0){
      check(depth<16,"字段嵌套过深");
      const keys=new Set();
      for(const f of fields){
        if(f.items)validateFields([f.items],depth+1);
        if(f.fields)validateFields(f.fields,depth+1);
        const id=f.place+'.'+f.name;
        check(name.test(f.name) && own(f.name) && !secret.test(f.name) && !keys.has(id),'字段名称重复、无效或敏感 · '+f.name);
        keys.add(id);
      }
    }
    if(s.fields)validateFields(s.fields);
    if(s.successPath)check(Object.hasOwn(s,'successValue') && ['string','boolean','number'].includes(typeof s.successValue),'请填写业务成功标志');
    for(const key of [s.path,s.successPath,s.filter,s.sort,s.select])if(key)check(path.test(key),'字段路径无效');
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
    if(b.selection)check(b.kind==='table' && name.test(b.rowKey) && ['state','shared','query'].includes(names.get(b.selection)?.type) && b.selection!==b.source,'请选择用于主从联动的可写状态及行键');
    if(b.precision!=null)check(Number.isInteger(b.precision) && b.precision>=0 && b.precision<=30,'小数位数必须在 0 到 30 之间');
    if(b.fieldsFrom)check(b.kind==='form' && names.get(b.fieldsFrom)?.type==='api','动态表单需要请求字段模型');
    if(b.writeBack)check(['repeat','form'].includes(b.kind) && ['state','shared'].includes(s.type) && !b.path,'重复表单双向绑定需要数组状态');
    if(b.kind==='value')check(['state','shared','query'].includes(s.type) && !b.path,'双向绑定需要可写变量');
    if(b.kind==='details'){
      const fields=b.key?.split(',').map(k=>k.trim()) || [];
      check((s.type==='shared' || s.type==='state' && Array.isArray(s.value)) && !b.path && !b.lookup && !b.dictionary,'明细表需要可写数组');
      if(!b.columns)check(fields.length===3 && new Set(fields).size===3 && fields.every(k=>name.test(k) && own(k)),'请设置名称、数量、单价三个字段');
      else {
        const types=new Map(),numeric=t=>['integer','decimal','number'].includes(t);
        check(Array.isArray(b.columns) && b.columns.length && b.columns.length<=64,'请设置 1 至 64 列');
        for(const c of b.columns){
          check(c.name && name.test(c.name) && own(c.name) && !types.has(c.name),'明细字段重复或无效 · '+c.name);
          check(numeric(c.kind) || ['string','date','boolean'].includes(c.kind),'明细列类型无效');
          if(c.total)check(numeric(c.kind),'汇总列应为数值');
          if(c.precision!=null)check(Number.isInteger(c.precision) && c.precision>=0 && c.precision<=30,'请检查列精度');
          if(c.op)check(c.op==='copy'?types.get(c.left)===c.kind:['add','subtract','multiply'].includes(c.op) &&
            numeric(types.get(c.left)) && numeric(types.get(c.right)) && c.kind==='decimal','计算列请引用前面的兼容字段 · '+c.name);
          if(c.options)check(Array.isArray(c.options) && c.kind==='string' && c.options.every(v=>typeof v==='string'),'选项需要文本列');
          types.set(c.name,c.kind);
        }
        for(const c of b.columns)if(c.atMost)check(!c.op && !c.readonly && c.atMost!==c.name && types.get(c.atMost)===c.kind,'上限字段应为其他同类型列');
      }
    }
    if(b.kind==='treeTable')check([b.rowKey,b.parentKey].every(v=>v && name.test(v) && own(v)) && b.rowKey!==b.parentKey,'请选择不同的行键与父键');
    if(['table','treeTable','repeat'].includes(b.kind)){
      const keys=b.key?.split(',').map(k=>k.trim()) || [];
      check(keys.length && new Set(keys).size===keys.length && keys.every(k=>(b.kind==='repeat'?name:path).test(k) && k.split('.').every(own)),'请设置不重复的英文列名，用逗号分隔');
    }
    if(b.kind==='options')check(b.key && b.label,'选择项需要值和显示字段');
    if(b.kind==='retry')check((s.type==='api' && s.method==='GET') || s.type==='resource','仅可重试读取请求');
    if(b.kind==='value')check(!b.lookup && !b.dictionary,'双向绑定不支持单向映射');
    if(b.kind==='attr')check(/^(?:title|alt|placeholder|aria-[\w-]+|data-[\w-]+|disabled|checked|required)$/.test(b.key),'禁止绑定此属性');
    if(b.kind==='style')check(/^(?:color|background-color|font-size|width|height|opacity|display|visibility|--nb-[\w-]+)$/.test(b.key),'不支持此样式');
    if(b.lookup)check(names.has(b.lookup),'关联数据源不存在');
  }
  for(const e of events){
    check(['latest','ignore','queue','parallel'].includes(e.policy ?? 'parallel'),'并发策略无效');
    check(['click','input','change','submit','load','nb:change','nb:selectionchange'].includes(e.on),'不支持此事件');
    check(e.on==='load' || e.target,'请选择事件元素');
    if(e.when)check(names.has(e.when),'找不到条件变量');
    for(const field of ['steps','success','failure'])check(Array.isArray(e[field]) && e[field].length<=32,'每个分支最多 32 个动作');
    for(const a of [...e.steps,...e.success,...e.failure]){
      if(a.when)check(names.has(a.when),'找不到步骤条件 · '+a.when);
      if(a.kind==='parallel'){
        check(Array.isArray(a.targets) && a.targets.length>=2 && a.targets.length<=16 && new Set(a.targets).size===a.targets.length,'并行读取需要 2 至 16 个不同接口');
        for(const target of a.targets){
          const source=names.get(target);
          check(source?.type==='api' && source.method==='GET','并行读取仅允许 GET 接口');
        }
      }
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
  const previous=body.startsWith(start+'// Controller 2\n');
  const expected=generate(model,null,!previous && !body.startsWith(start+'// Controller 3\n'),previous);
  check(body.slice(0,a)+declaration(model).slice(marker.length)+body.slice(b+2)===expected,'绑定逻辑已手动修改，请在源码模式维护或先移出生成区');
  return {model,prefix:text.slice(0,from),suffix:text.slice(to+end.length+(nl.length-1)),nl};
}

export function emit(model,debug){return generate(model,debug,false);}
function generate(model,debug,legacy,previous=false){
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
  if(bindings.some(b=>['table','treeTable'].includes(b.kind)))imports.push("import { createTable } from '@netba/ui/table';");
  const kinds=new Set(bindings.map(b=>b.kind));
  const dynamic=bindings.some(b=>b.fieldsFrom);
  const typed=sources.some(s=>s.fields || s.contract);
  const sorted=sources.some(s=>s.sort || s.order?.length);
  const stats=sources.some(s=>['sum','average','min','max'].includes(s.compute));
  const format=bindings.some(b=>b.format || b.fallback!=null);
  const standard=sources.some(s=>s.type==='api' && !s.module);
  const controls=kinds.has('value') || events.some(e=>[...e.steps,...e.success,...e.failure].some(a=>a.value==='$input'));
  if(!legacy){
    const add=(mod,names)=>{
      const picked=names.filter(Boolean);
      if(picked.length)imports.push("import { "+picked.join(', ')+" } from '@netba/ui/dist/"+mod+".js';");
    };
    add('data/details',[kinds.has('details') && 'detailRows']);
    add('data/schedule',['scheduler',events.length && 'actionRunner']);
    add('data/values',[sorted && 'sortRows',stats && 'aggregate',typed && api && 'convertParameters',typed && kinds.has('table') && 'compareField',format && 'formatted',sources.some(s=>s.expression) && 'calculate']);
    add('data/response',[standard && 'createRequest']);
    if(dynamic)imports.push("import { createDataForm } from '@netba/ui/data-form';");
    add('form/binding',[dynamic && 'controlField',kinds.has('form') && 'recordOf',controls && 'groupOf',controls && 'readGroup',kinds.has('value') && 'writeGroup',kinds.has('form') && 'fillForm']);
    add('data/routes',[sources.some(s=>s.type==='route') && 'router']);
  }
  const trace=(kind,target,value)=>debug?'trace('+q(kind)+', '+target+', '+value+');':'';
  for(const s of order(sources)){
    const id=q(s.name),n=sources.indexOf(s),deps=dependencies(s);
    let ref='pageData.sources['+n+']';
    if(s.contract){
      const contract=use(s.catalog,'api_'+s.contract);
      const common=use(s.catalog,'defaults');
      init.push('const api'+n+' = {...'+ref+', ...'+contract+', params:{...'+common+'.params, ...'+ref+'.params}, headers:{...'+common+'.headers, ...'+contract+'.headers}};',
        'if (api'+n+'.method !== '+q(s.method)+') throw new Error("API method changed: " + '+id+');');
      ref='api'+n;
    }
    const hook=s.module && use(s.module,s.exported);
    const read='read'+n;
    if(s.type==='shared'){
      init.push('states.set('+id+', '+hook+');');
    }else{
      init.push('state('+id+', '+ref+'.value);');
    }
    if(!legacy && s.fields)init.push('schema.set('+id+', '+ref+'.fields);');
    if(s.type==='route')init.push('router('+ref+'.routes, route => set('+id+', route), signal);');
    if(s.type==='rendered')init.push('set('+id+', JSON.parse(element('+q(s.key)+').textContent));');
    if(['query','path'].includes(s.type)){
      const key=q(s.key || s.name);
      init.push('function '+read+'() { set('+id+', '+(s.type==='query'?'new URL(location.href).searchParams.get('+key+')':'location.pathname.split("/").filter(Boolean).map(decodeURIComponent).at('+s.index+')')+' ?? '+ref+'.value); }',read+'();','window.addEventListener("popstate", '+read+', {signal});');
      if(s.type==='query')observe.push('watch('+id+', value => { const url = new URL(location.href); if (value == null || value === "") url.searchParams.delete('+key+'); else url.searchParams.set('+key+', value); history.replaceState(history.state, "", url); });');
    }
    if(s.type==='derived'){
      let value='transform('+ref+', get('+q(s.from)+'))';
      if(s.expression){
        const right='resolve('+ref+'.operand)';
        value='((left, right) => left == null || right == null || left === "" || right === "" ? null : calculate('+ref+'.expression, left, right, '+ref+'.precision))('+value+', '+right+')';
      }
      const trackStatus=legacy?remote && bindings.some(isVisibility):true;
      const derive=trackStatus
        ? 'publish('+id+', '+value+', status.get('+q(s.from)+') || "ready");'
        : 'set('+id+', '+value+');';
      if(legacy)init.push('function '+read+'() { '+derive+' }',read+'();');
      else init.push('const '+read+' = compute('+ref+', () => { '+derive+' });');
      for(const dep of deps)observe.push((trackStatus && dep===s.from?'view':'watch')+'('+q(dep)+', '+read+');');
    }
    if(['api','resource'].includes(s.type)){
      const fixture=debug?.mocks?.get(s.name);
      const loader=fixture!==undefined?'async () => ('+q(fixture)+')':'async (key, {signal}) => send('+ref+', JSON.parse(key), signal'+(hook?', '+hook:'')+')';
      init.push((legacy?'':'const reload'+n+' = ')+'connect('+ref+', '+(s.type==='resource'?hook:'createResource('+loader+', {maxAge: '+(s.method==='GET' && s.maxAge || 0)+'})')+', '+(s.type==='api')+');');
      if(!s.manual && (!s.method || s.method==='GET')){
        auto.push('load('+id+').catch(ignore);');
        for(const dep of deps)observe.push(legacy?'watch('+q(dep)+', () => load('+id+').catch(ignore));':'watch('+q(dep)+', reload'+n+');');
      }
    }
    if(debug)observe.push('trace("依赖", '+id+', '+q(deps)+'); let prev'+n+' = get('+id+'); trace("状态", '+id+', prev'+n+'); watch('+id+', value => { trace("状态", '+id+', {before:prev'+n+', after:value}); prev'+n+' = value; });');
  }
  bindings.forEach((b,i)=>{
    const id=q(b.source),ref='pageData.bindings['+i+']',target=q(b.target);
    const kind=b.kind;
    if(kind==='treeTable'){
      run.push('const tree'+i+' = hierarchy(element('+target+'), '+ref+');',
        'bind('+ref+', (el, value) => { try { tree'+i+'(value); } catch (error) { tree'+i+'([]); message(error.message, '+id+'); '+trace('组件错误',target,'error.message')+' } });');
      return;
    }
    if(kind==='details'){
      run.push('const syncRows'+i+' = detailRows(element('+target+'), '+ref+', rows => set('+id+', rows), signal);',
        'bind('+ref+', (el, value) => syncRows'+i+'(value));');
      return;
    }
    const handler={
      text:'el.textContent = String(value ?? "");',
      meter:'if (Number.isFinite(Number(value))) el.value = Number(value); else el.removeAttribute("value");',
      href:'link(el, "href", value);',src:'link(el, "src", value);',
      show:legacy?'visible(el, !!value);':'visible(el, b.equals == null ? !!value : String(value) === b.equals);',attr:'if (value == null || value === false) el.removeAttribute(b.key); else el.setAttribute(b.key, String(value));',
      style:'if (!/url|var|[;{}\\\\]/i.test(String(value))) el.style.setProperty(b.key, String(value ?? ""));',
      value:legacy?'if (el.type === "checkbox") el.checked = !!value; else if (el.value !== String(value ?? "")) el.value = value ?? "";':'control(el, value, b);',
      repeat:'fillRows(el, value, b);',list:'repeat(el, value, b);',options:'options(el, value, b);',table:'table(el, value, b);',
      form:legacy?'for (const field of el.elements) if (value && field.name && Object.hasOwn(value, field.name) && !["file","password"].includes(field.type)) { if (field.type === "checkbox") field.checked = !!value[field.name]; else field.value = value[field.name] ?? ""; }':'mapForm(el, value, b);',
      loading:'visible(el, status === "loading");',empty:'visible(el, status === "ready" && (value == null || value === "" || Array.isArray(value) && !value.length));',
      error:'visible(el, status === "error");',retry:'visible(el, status === "error");'
    }[kind];
    check(typeof handler==='string','无法识别的绑定类型');
    run.push('bind('+ref+', (el, value, status, b) => { '+handler+' });');
    if(legacy && kind==='value')run.push('listen('+target+', "input", event => set('+id+', input(event.target)));');
    if(kind==='retry')run.push('listen('+target+', "click", () => load('+id+', true).catch(ignore));');
  });
  function step(a,ref){
    const target=q(a.target);
    const value=!legacy && a.value==='$input'?'inputValue':'resolve('+ref+'.value, event, result)';
    let body={
      set:'set('+target+', '+value+');',
      request:'pending = '+target+'; result = await load(pending, false, event); pending = undefined;',
      refresh:'pending = '+target+'; result = await load(pending, true, event); pending = undefined;',
      cancel:'resources.get('+target+').clear();',
      message:'message('+value+');',
      open:'element('+target+').showModal();',close:'element('+target+').close();',
      validate:'if (!element('+target+').reportValidity()) return;',
      navigate:'navigate('+value+');'
    }[a.kind];
    if(a.kind==='parallel'){
      // Wait for every sibling before taking a failure branch. Ordered results
      // and a shared signal keep retries independent of network timing.
      body = '{ const settled = await Promise.allSettled('+ref+'.targets.map(key => load(key, true, event, signal))); const failed = settled.find(r => r.status === "rejected"); if (failed) throw failed.reason; result = settled.map(r => r.value); }';
    }
    const action=a.kind==='call'?(legacy?'':'flush(); ')+'result = await '+use(a.target,a.value)+'({event, result, get, '+(a.error && ref.includes('.failure[')?'error, ':'')+(legacy?'set, signal':'set:(key,v) => { if (!signal.aborted) set(key,v); }, '+(a.lifetime?'signal:lifetime.signal':'signal')+', executionId')+'});':body;
    check(typeof action==='string','无法识别的动作');
    let command=action;
    if(!legacy){
      if(['request','refresh'].includes(a.kind))command='pending = '+target+'; result = await load(pending, '+(a.kind==='refresh')+', event, signal); pending = undefined;';
      if(!previous && a.kind==='request'){
        const forms=bindings.filter(b=>b.kind==='form' && b.fieldsFrom===a.target && b.writeBack);
        const inputs=Object.values(sources.find(s=>s.name===a.target)?.body || {}).map(reference);
        for(const b of bindings.filter(b=>b.kind==='details' && b.columns && inputs.includes(b.source))){
          command='{ const invalid = element('+q(b.target)+').querySelector(":invalid"); if (invalid) { invalid.reportValidity(); return; } } '+command;
        }
        for(const b of forms)command='if (!element('+q(b.target)+').reportValidity()) { element('+q(b.target)+').querySelector(":invalid")?.focus(); return; } '+command;
      }
      if(a.kind==='set' && typeof a.value==='string' && sources.find(s=>s.name===reference(a.value))?.type==='derived')command='flush(); '+command;
    }
    if(debug && a.kind==='validate')command='if (!element('+target+').reportValidity()) { trace("校验错误", '+target+', element('+target+').querySelector(":invalid")?.validationMessage); return; }';
    const actionCode=[trace('动作',q(a.kind),'{executionId, target:'+(target || '""')+'}'),command,'if (signal.aborted) return;'].filter(Boolean).join(' ');
    return a.when?'flush(); if ('+(a.unless?'!':'')+'get('+q(a.when)+')) { '+actionCode+' }':actionCode;
  }
  events.forEach((e,i)=>{
    const seq=k=>e[k].map((a,j)=>step(a,'pageData.events['+i+'].'+k+'['+j+']')).join('\n    ');
    if(!legacy){
      const handle='handle'+i;
      const hasInput=[...e.steps,...e.success,...e.failure].some(a=>a.value==='$input');
      const start='const '+handle+' = actionRunner('+q(e.policy || 'parallel')+', async (event, inputValue, signal, executionId) => {';
      run.push([start,
        debug?'  const started = performance.now();':'',
        trace('执行',q(e.target || 'load'),'executionId'),
        debug?'  signal.addEventListener("abort", () => trace("取消", '+q(e.target || 'load')+', {executionId, reason:signal.reason?.message}), {once:true});':'',
        '  let result, pending;',
        '  try {', '    '+seq('steps'), '    '+seq('success'), '  } catch (error) {',
        '    if (signal.aborted || error?.name === "AbortError") return;',
        '    result = error?.message || String(error);',
        trace('错误',q(e.target || 'load'),'{executionId, result, kind:error?.kind}'),
        '    '+(e.failure.length?seq('failure'):'message(result, pending);'),
        debug?'  } finally { trace("执行结束", '+q(e.target || 'load')+', {executionId, ms:Math.round((performance.now()-started)*10)/10, aborted:signal.aborted}); }':'  }','}, signal, error => message(error.message));',
        e.on==='load'?(e.when?'if (get('+q(e.when)+')) ':'')+handle+'();':
        'listen('+q(e.target)+', '+q(e.on)+', event => { '+(e.on==='submit'?'event.preventDefault(); ':'')+
          (e.when?'if (!get('+q(e.when)+')) return; ':'')+handle+'(event'+(hasInput?', readGroup(groupOf(event.target))':'')+'); });'
      ].filter(Boolean).join('\n'));
      return;
    }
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
  const selected=legacy?v1:{
    transform:code.derive(sorted,stats),transport:code.request(typed,standard),
    resources:code.remote,render:()=>code.bindCode(debug,format),
    repeatedFields:code.rows,options:code.choices(kinds.has('value')),table:code.columns(typed,bindings.some(b=>b.selection))
  };
  return start+(legacy?'':(dynamic || bindings.some(b=>b.columns)) && !previous?'// Controller 3\n':'// Controller 2\n')+imports.join('\n')+'\n'+declaration(model)+base+
    (debug?debuggerCode(debug):'')+
    (legacy?'':code.scheduling(debug))+
    (sources.some(s=>s.type==='derived')?selected.transform:'')+
    (api?selected.transport:'')+(remote?selected.resources(debug,sources.some(s=>s.waitFor)):'')+
    (bindings.length?selected.render(debug):legacy && remote?'function redraw() {}\n':'')+
    (!legacy && kinds.has('value')?code.controls:'')+
    (!legacy && kinds.has('form')?code.forms(dynamic):'')+
    (bindings.some(isVisibility)?visibility:'')+
    (kinds.has('href')||kinds.has('src')||kinds.has('list')?links:'')+
    (kinds.has('repeat')?selected.repeatedFields:'')+(kinds.has('list')?repeat:'')+(kinds.has('options')?selected.options:'')+(kinds.has('table')?selected.table:'')+
    (kinds.has('treeTable')?code.hierarchy:'')+(events.length?actions:'')+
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
