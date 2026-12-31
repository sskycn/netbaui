import * as code from './data-code.js';
import * as v1 from './data-v1.js';
// Only static JSON declarations are edited. Runtime code is selected at
// authoring time. Handwritten imports and hooks live outside the owned block.
const name=/^[A-Za-z_][\w-]{0,79}$/;
const path=/^[\w-]+(?:\.[\w-]+)*$/;
const own=v=>!['__proto__','prototype','constructor'].includes(v);
const start='// Page data\n',end='// End page data\n';
export const tableLabels={
  empty:'暂无记录',pageSize:'每页条数',previous:'上一页',next:'下一页',page:'第',total:'共',records:'条记录',
  select:'选择',selected:'条已选',clearSelection:'取消选择',search:'搜索',noResults:'没有匹配记录'
};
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
export function dependencies(s){
  return [...new Set([s.from,...[...Object.values(s.params || {}),...Object.values(s.body || {}),s.filterValue,s.page,s.operand,...(s.pipeline || []).map(op=>op.operand)].map(reference)].filter(Boolean))];
}
function validateObject(data){
  if(data && typeof data==='object')for(const [k,v] of Object.entries(data)){
    check(own(k) && !secret.test(k),'禁止写入敏感配置或保留字段 · '+k);
    validateObject(v);
  }
}
export function* walkSteps(events, event, counter={size:0}) {
  function* walk(steps, depth) {
    check(Array.isArray(steps) && steps.length<=32 && depth<=10,'每个分支最多 32 个动作，嵌套最多 10 层，请检查流程循环');
    for (const a of steps) {
      check(++counter.size<=1024,'展开的步骤过多，请检查公共流程或循环引用');
      yield a;
      if (a.kind==='if') {
        check(a.tests?.length && a.tests.length<=16,'请至少设置一个条件');
        yield* walk(a.then,depth+1);
        yield* walk(a.otherwise,depth+1);
      }
      if (a.kind==='switch') {
        check(a.cases?.length && a.cases.length<=32 && a.value,'请设置匹配值与分支');
        const labels=a.cases.map(c=>c.value);
        check(new Set(labels).size===labels.length && labels.every(v=>typeof v==='string'),'分支值必须是不同的文本');
        for(const c of a.cases)yield* walk(c.steps,depth+1);
        yield* walk(a.otherwise,depth+1);
      }
      if(a.kind==='reuse'){
        const owner=events.find(e=>a.target && e.flow===a.target);
        check(owner,'找不到公共步骤 · '+a.target);
        yield* walk(owner.steps,depth+1);
      }
    }
  }
  for(const list of [event.steps,event.success,event.failure,event.finally || []])yield* walk(list,0);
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
    if(s.position){
      const field=s.params?.[s.position];
      check(s.method==='GET' && [0,1].includes(s.first) && name.test(s.position) && own(s.position) &&
        (!s.actual || path.test(s.actual)) && field==='$'+reference(field) && ['state','query'].includes(names.get(reference(field))?.type) &&
        (!s.pageTotal || names.get(s.pageTotal)?.type==='state' && !dependencies(s).includes(s.pageTotal)),
        '分页需要 GET 接口、起始页码以及绑定到页面变量的分页参数');
    }
    if(s.type==='api' && !s.contract){
      for(const match of String(s.url).matchAll(/\{([\w-]+)\}/g))check(Object.hasOwn(s.params || {},match[1]),'缺少路径参数 · '+match[1]);
      check(!/[{}]/.test(String(s.url).replace(/\{[\w-]+\}/g,'')),'无效的路径参数');
      check(/^\/(?!\/)[\w./{}~-]*$/.test(s.url) && !s.url.split('/').includes('..'),'请使用相对接口路径，参数单独填写');
      check(['GET','POST','PUT','PATCH','DELETE'].includes(s.method),'请求方法无效');
      for(const k of Object.keys(s.headers || {}))check(/^(Accept|Accept-Language|X-Locale|X-Client-Version)$/i.test(k),'自定义认证或非公开标头请使用项目请求适配器');
    }
    if(s.type==='derived'){
      check(s.from,'请选择计算依赖');
      check(!s.pipeline || s.expression && Array.isArray(s.pipeline) && s.pipeline.length<=16,'请先选择主表达式，最多追加 16 步');
      for(const op of s.expression?[s,...s.pipeline || []]:[]){
        check(['multiply','add','subtract','divide','percent','round','trim','date','concat','coalesce','less','equal'].includes(op.expression),'不支持此表达式');
        if(op.precision!=null)check(Number.isInteger(op.precision) && op.precision>=0 && op.precision<=30,'步骤精度范围 0 到 30');
        if(op.rounding)check(['half','truncate','even'].includes(op.rounding),'步骤舍入方式无效');
        const rhs=reference(op.operand);
        if(rhs)check(path.test(op.operand.slice(1)) && names.has(rhs),'找不到表达式变量 · '+rhs);
        if(['trim','date','coalesce','concat'].includes(op.expression))continue;
        check(op.expression==='round' || rhs || typeof op.operand==='string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(op.operand),'请输入数值或选择变量');
        if(['divide','percent'].includes(op.expression) && !rhs)check(!/^[+-]?[0.]+(?:e[+-]?\d+)?$/i.test(op.operand),'除数不能为零');
        for(const [id,field] of [[op===s?s.from:null,s.path],[rhs,String(op.operand).split('.').slice(1).join('.')]]){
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
    if(b.record)check(b.selection && names.get(b.selection)?.type!=='query','完整记录请写入页面变量或共享状态');
    if(b.selection)check(b.kind==='table' && name.test(b.rowKey) && ['state','shared','query'].includes(names.get(b.selection)?.type) && b.selection!==b.source,'请选择用于主从联动的可写状态及行键');
    if(b.precision!=null)check(Number.isInteger(b.precision) && b.precision>=0 && b.precision<=30,'小数位数必须在 0 到 30 之间');
    if(b.fieldsFrom)check(b.kind==='form' && names.get(b.fieldsFrom)?.type==='api','动态表单需要请求字段模型');
    if(b.writeBack)check(['repeat','form'].includes(b.kind) && ['state','shared'].includes(s.type) && !b.path,'重复表单双向绑定需要数组状态');
    if(b.kind==='value')check(['state','shared','query'].includes(s.type) && !b.path,'双向绑定需要可写变量');
    if(b.kind==='details'){
      const fields=b.key?.split(',').map(k=>k.trim()) || [];
      check((s.type==='shared' || s.type==='state' && Array.isArray(s.value)) && !b.path && !b.lookup && !b.dictionary,'明细表需要可写数组');
      if(b.incremental)check(s.type==='state' && bindings.every(other=>other===b || other.source!==s.name && other.lookup!==s.name) &&
        sources.every(other=>!dependencies({...other,body:null}).includes(s.name)),'仅供提交的独立页面数组可使用行增量通知');
      if(b.uniqueBy)check(b.columns && Array.isArray(b.uniqueBy) && b.uniqueBy.every(g=>Array.isArray(g) && g.length>1 &&
        new Set(g).size===g.length && g.every(k=>b.columns.some(c=>c.name===k))),'组合唯一键需要多个不同的明细字段');
      if(!b.columns)check(fields.length===3 && new Set(fields).size===3 && fields.every(k=>name.test(k) && own(k)),'请设置名称、数量、单价三个字段');
      else {
        const types=new Map(),numeric=t=>['integer','decimal','number'].includes(t);
        check(Array.isArray(b.columns) && b.columns.length && b.columns.length<=64,'请设置 1 至 64 列');
        for(const c of b.columns){
          check(c.name && name.test(c.name) && own(c.name) && !types.has(c.name),'明细字段重复或无效 · '+c.name);
          check(numeric(c.kind) || ['string','date','boolean'].includes(c.kind),'明细列类型无效');
          if(c.total)check(numeric(c.kind),'汇总列应为数值');
          if(c.source)check(!dependencies(names.get(c.source) || {}).includes(b.source),'关联选项和明细表不能互相依赖');
          if(c.rounding)check(['half','even','truncate'].includes(c.rounding),'无效的舍入方式');
          if(c.precision!=null)check(Number.isInteger(c.precision) && c.precision>=0 && c.precision<=30,'请检查列精度');
          if(c.source)check(!c.op && !c.options && names.has(c.source) && c.source!==b.source && [c.optionKey,c.optionLabel].every(v=>!v || name.test(v) && own(v)),'关联选项配置无效');
          if(c.snapshot)check(c.op==='lookup' && name.test(c.snapshot) && own(c.snapshot) && !b.columns.some(col=>col.name===c.snapshot || col!==c && col.snapshot===c.snapshot),'快照差异字段应独立且唯一');
          if(c.op==='lookup')check(types.has(c.left) && b.columns.some(col=>col.name===c.left && col.source) && c.right && name.test(c.right) && own(c.right),'请先配置关联选项列及回填字段');
          else if(c.op)check(c.op==='copy'?types.get(c.left)===c.kind:['add','subtract','multiply','divide','percent'].includes(c.op) &&
            numeric(types.get(c.left)) && numeric(types.get(c.right)) && c.kind==='decimal','计算列请引用前面的兼容字段 · '+c.name);
          if(c.options)check(Array.isArray(c.options) && c.kind==='string' && c.options.every(v=>typeof v==='string'),'选项需要文本列');
          types.set(c.name,c.kind);
        }
        for(const c of b.columns)if(c.atMost)check(c.atMost!==c.name && types.get(c.atMost)===c.kind,'上限字段应为其他同类型列');
      }
    }
    if(b.kind==='treeTable')check([b.rowKey,b.parentKey].every(v=>v && name.test(v) && own(v)) && b.rowKey!==b.parentKey,'请选择不同的行键与父键');
    if(['table','treeTable','repeat'].includes(b.kind)){
      const keys=b.key?.split(',').map(k=>k.trim()) || [];
      if(b.titles)check(b.kind==='table' && typeof b.titles==='object' && !Array.isArray(b.titles) &&
        Object.entries(b.titles).every(([k,v])=>keys.includes(k) && typeof v==='string' && v.trim()),'请核对列字段和显示标题');
      check(keys.length && new Set(keys).size===keys.length && keys.every(k=>(b.kind==='repeat'?name:path).test(k) && k.split('.').every(own)),'请设置不重复的英文列名，用逗号分隔');
    }
    if(b.kind==='options')check(b.key && b.label,'选择项需要值和显示字段');
    if(b.kind==='retry')check((s.type==='api' && s.method==='GET') || s.type==='resource','仅可重试读取请求');
    if(b.kind==='value')check(!b.lookup && !b.dictionary,'双向绑定不支持单向映射');
    if(b.kind==='attr')check(/^(?:title|alt|placeholder|aria-[\w-]+|data-[\w-]+|disabled|checked|required)$/.test(b.key),'禁止绑定此属性');
    if(b.kind==='style')check(/^(?:color|background-color|font-size|width|height|opacity|display|visibility|--nb-[\w-]+)$/.test(b.key),'不支持此样式');
    if(b.lookup)check(names.has(b.lookup),'关联数据源不存在');
  }
  const flows=new Set(),counter={size:0},edges=new Map();
  for(const e of events){
    const key=e.target+'#'+e.on;
    if(!edges.has(key))edges.set(key,[]);
    for(const a of walkSteps(events,e,counter)){
      if(a.kind==='notify')edges.get(key).push(a.target+'#'+a.event);
    }
  }
  const visited=new Set(),active=new Set();
  function visit(key){
    if(visited.has(key))return;
    check(!active.has(key),'组件通知循环 · '+key);
    active.add(key);
    for(const next of edges.get(key) || [])visit(next);
    active.delete(key);
    visited.add(key);
  }
  for(const key of edges.keys())visit(key);
  for(const e of events){
    if(e.flow){
      check(name.test(e.flow) && !flows.has(e.flow),'公共步骤名称重复或无效');
      flows.add(e.flow);
    }
    check(['latest','ignore','queue','parallel'].includes(e.policy ?? 'parallel'),'并发策略无效');
    check(['click','input','change','submit','load','nb:change','nb:selectionchange'].includes(e.on) || /^nb:[a-z][a-z0-9-]{0,50}$/.test(e.on),'不支持此事件');
    check(e.on==='load' || e.target,'请选择事件元素');
    if(e.when)check(names.has(e.when),'找不到条件变量');
    for(const a of walkSteps(events,e)){
      if(a.kind==='notify')check(a.target && /^nb:[a-z][a-z0-9-]{0,50}$/.test(a.event),'请填写元素 ID 和 nb: 开头的事件名');
      if(a.kind==='if')for(const test of a.tests){
        check(['truthy','empty','equal','different','less','greater'].includes(test.op) && reference(test.value),'请选择变量和比较方式');
        for(const v of [test.value,test.right])if(reference(v))check(['input','result','event'].includes(reference(v)) || names.has(reference(v)),'找不到条件字段 · '+v);
      }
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
        if(key)check(['input','result','event'].includes(key) || names.has(key),'找不到动作变量 · '+key);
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
  const current=body.startsWith(start+'// Controller 4\n');
  const expected=generate(model,null,!previous && !current && !body.startsWith(start+'// Controller 3\n'),previous,current);
  const actual=body.slice(0,a)+declaration(model).slice(marker.length)+body.slice(b+2);
  check(actual===expected || actual===tidy(expected),'绑定逻辑已手动修改，请在源码模式维护或先移出生成区');
  return {model,prefix:text.slice(0,from),suffix:text.slice(to+end.length+(nl.length-1)),nl};
}

const tidy=source=>source.replace(/[ \t]+$/gm,'');
export function emit(model,debug){return tidy(generate(model,debug,false));}
function generate(model,debug,legacy,previous=false,current=true){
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
  const numericTest=events.some(e=>Array.from(walkSteps(events,e)).some(a=>a.tests?.some(t=>['less','greater'].includes(t.op))));
  const inputEvents=events.map(e=>Array.from(walkSteps(events,e)).some(a=>a.value==='$input' || a.tests?.some(t=>[t.value,t.right].includes('$input'))));
  const controls=kinds.has('value') || inputEvents.some(Boolean);
  if(!legacy){
    const add=(mod,names)=>{
      const picked=names.filter(Boolean);
      if(picked.length)imports.push("import { "+picked.join(', ')+" } from '@netba/ui/dist/"+mod+".js';");
    };
    add('data/details',[kinds.has('details') && 'detailRows']);
    add('data/schedule',['scheduler',events.length && 'actionRunner']);
    add('data/values',[sorted && 'sortRows',stats && 'aggregate',typed && api && 'convertParameters',typed && kinds.has('table') && 'compareField',format && 'formatted',(numericTest || sources.some(s=>s.expression)) && 'calculate']);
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
      if(current && s.expression){
        for(const [j,op] of [s,...s.pipeline || []].entries()){
          const term=j?ref+'.pipeline['+(j-1)+']':ref;
          const args=['left','right',(op.precision!=null?term:ref)+'.precision',(op.rounding?term:ref)+'.rounding'];
          const raw='calculate('+term+'.expression, '+args.join(', ')+')';
          const allow=['coalesce','concat','trim'].includes(op.expression);
          const single=['round','date'].includes(op.expression);
          const skip='left == null || left === ""'+(single?'':' || right == null || right === ""');
          const formula=allow?raw:skip+' ? null : '+raw;
          const body=debug?'{ const output = '+formula+'; trace("表达式", '+id+', {op:'+term+'.expression, left, right, output}); return output; }':formula;
          value='((left, right) => '+body+')('+value+', resolve('+term+'.operand))';
        }
      }else if(s.expression){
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
        if(s.position){
          const key=reference(s.params[s.position]);
          for(const dep of deps)if(dep!==key)observe.push('watch('+q(dep)+', () => set('+q(key)+', '+s.first+'));');
        }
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
      const options=new Set(b.columns?.map(c=>c.source).filter(Boolean));
      run.push('const syncRows'+i+' = detailRows(element('+target+'), '+ref+', '+(b.incremental?'null':'rows => set('+id+', rows)')+', signal'+(options.size?', get':'')+');',
        'bind('+ref+', (el, value) => syncRows'+i+'(value));');
      for(const source of options)run.push('watch('+q(source)+', task(syncRows'+i+'.options, 2));');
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
  function sequence(steps,path){
    return steps.map((item,i)=>step(item,path+'['+i+']')).join('\n    ');
  }
  function step(a,ref){
    const target=q(a.target);
    function operand(v,field){
      if(!legacy && v==='$input')return 'inputValue';
      if(current && /^\$event(?:\.|$)/.test(v) && !sources.some(s=>s.name==='event'))return 'read(event?.detail, '+q(v.split('.').slice(1).join('.'))+')';
      return 'resolve('+field+', event, result)';
    }
    const value=operand(a.value,ref+'.value');
    let body={
      stop:'return;',
      notify:'element('+target+').dispatchEvent(new CustomEvent('+q(a.event)+', {detail:'+value+'}));',
      set:'set('+target+', '+value+');',
      request:'pending = '+target+'; result = await load(pending, false, event); pending = undefined;',
      refresh:'pending = '+target+'; result = await load(pending, true, event); pending = undefined;',
      cancel:'resources.get('+target+').clear();',
      message:'message('+value+');',
      open:'element('+target+').showModal();',close:'element('+target+').close();',
      validate:'if (!element('+target+').reportValidity()) return;',
      navigate:'navigate('+value+');'
    }[a.kind];
    if(a.kind==='if'){
      const tests=a.tests.map((t,i)=>{
        const test=ref+'.tests['+i+']';
        const read=k=>operand(t[k],test+'.'+k);
        const first=read('value'),last=read('right');
        if(t.op==='truthy')return 'Boolean('+first+')';
        if(t.op==='empty')return '('+first+' == null || '+first+' === "" || Array.isArray('+first+') && !'+first+'.length)';
        if(t.op==='less' || t.op==='greater')return 'calculate("less", '+(t.op==='less'?first+', '+last:last+', '+first)+')';
        return 'String('+first+') '+(t.op==='equal'?'===':'!==')+' String('+last+')';
      });
      body='flush(); if ('+tests.join(a.any?' || ':' && ')+') { '+sequence(a.then,ref+'.then')+' } else { '+sequence(a.otherwise,ref+'.otherwise')+' }';
    }
    if(a.kind==='switch'){
      body='flush(); switch (String('+value+')) { '+a.cases.map((c,j)=>
        'case '+q(c.value)+': { '+sequence(c.steps,ref+'.cases['+j+'].steps')+' break; }').join(' ')+
        ' default: { '+sequence(a.otherwise,ref+'.otherwise')+' } }';
    }
    if(a.kind==='reuse'){
      const index=events.findIndex(e=>e.flow===a.target);
      body='{ '+(a.value!=null?'result = '+value+'; ':'')+sequence(events[index].steps,'pageData.events['+index+'].steps')+' }';
    }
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
      if(!previous && (a.kind==='request' || current && a.kind==='refresh')){
        const forms=bindings.filter(b=>b.kind==='form' && b.fieldsFrom===a.target && b.writeBack);
        const inputs=Object.values(sources.find(s=>s.name===a.target)?.body || {}).map(reference);
        for(const b of bindings.filter(b=>b.kind==='details' && (current || b.columns) && inputs.includes(b.source))){
          if(current){
            const sync='syncRows'+bindings.indexOf(b);
            command='flush(); if (!'+sync+'.reportValidity()) return; '+(b.incremental?'set('+q(b.source)+', '+sync+'.snapshot()); ':'')+command;
          }
          else command='{ const invalid = element('+q(b.target)+').querySelector(":invalid"); if (invalid) { invalid.reportValidity(); return; } } '+command;
        }
        for(const b of forms)command='if (!element('+q(b.target)+').reportValidity()) { element('+q(b.target)+').querySelector(":invalid")?.focus(); return; } '+command;
      }
      if(a.kind==='set' && typeof a.value==='string' && sources.find(s=>s.name===reference(a.value))?.type==='derived')command='flush(); '+command;
    }
    if(debug && a.kind==='validate')command='if (!element('+target+').reportValidity()) { trace("校验错误", '+target+', element('+target+').querySelector(":invalid")?.validationMessage); return; }';
    const actionCode=debug?
      '{ await pauseStep('+q(ref)+', signal); if (signal.aborted) return; const stepStart = performance.now(); '+
        'trace("动作", '+q(a.kind)+', {executionId, step:'+q(ref)+', target:'+(target || '""')+', input:result}); try { '+command+
        ' } finally { trace("步骤结果", '+q(a.kind)+', {executionId, step:'+q(ref)+', result, ms:performance.now()-stepStart}); } if (signal.aborted) return; }':
      command+' if (signal.aborted) return;';
    return a.when?'flush(); if ('+(a.unless?'!':'')+'get('+q(a.when)+')) { '+actionCode+' }':actionCode;
  }
  events.forEach((e,i)=>{
    const seq=k=>sequence(e[k] || [],'pageData.events['+i+'].'+k);
    if(!legacy){
      const handle='handle'+i;
      const hasInput=inputEvents[i];
      const start='const '+handle+' = actionRunner('+q(e.policy || 'parallel')+', async (event, inputValue, signal, executionId) => {';
      run.push([start,
        debug?'  const started = performance.now();':'',
        trace('执行',q(e.target || 'load'),'executionId'),
        debug?'  signal.addEventListener("abort", () => trace("取消", '+q(e.target || 'load')+', {executionId, reason:signal.reason?.message}), {once:true});':'',
        e.lock?'  const lock = element('+q(e.lock)+'); if (lock.inert) return; lock.inert = true;':'',
        '  let result, pending;',
        '  try {', '    '+seq('steps'), '    '+seq('success'), '  } catch (error) {',
        '    if (signal.aborted || error?.name === "AbortError") return;',
        '    result = error?.message || String(error);',
        trace('错误',q(e.target || 'load'),'{executionId, result, kind:error?.kind}'),
        '    '+(e.failure.length?seq('failure'):'message(result, pending);'),
        debug || e.finally?.length || e.lock?'  } finally { '+(e.lock?'lock.inert = false; ':'')+(e.finally?.length?'if (!signal.aborted) { '+seq('finally')+' } ':'')+
          trace('执行结束',q(e.target || 'load'),'{executionId, ms:Math.round((performance.now()-started)*10)/10, aborted:signal.aborted}')+' }':'  }','}, signal, error => message(error.message));',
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
    repeatedFields:code.rows,options:code.choices(kinds.has('value')),table:code.columns(typed,bindings.some(b=>b.selection),bindings.some(b=>b.record),bindings.some(b=>b.titles))
  };
  return start+(legacy?'':current?'// Controller 4\n':(dynamic || bindings.some(b=>b.columns)) && !previous?'// Controller 3\n':'// Controller 2\n')+imports.join('\n')+'\n'+declaration(model)+base+
    (debug?debuggerCode(debug)+(events.length?pauseCode(debug):''):'')+
    (legacy?'':code.scheduling(debug))+
    (sources.some(s=>s.type==='derived')?selected.transform:'')+
    (api?selected.transport:'')+(remote?selected.resources(debug,sources.some(s=>s.waitFor),sources.some(s=>s.position)):'')+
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
const pauseCode=({origin})=>`
let paused = false;
const waiting = new Set();
function pauseStep(step, owner) {
  if (!paused || owner.aborted) return;
  trace('暂停', step, {});
  return new Promise(resolve => {
    const next = () => { waiting.delete(next); owner.removeEventListener('abort', next); resolve(); };
    waiting.add(next);
    owner.addEventListener('abort', next, {once:true});
  });
}
window.addEventListener('message', e => {
  if (e.origin !== ${q(origin)} || e.source !== parent || e.data?.type !== 'step-control') return;
  if (e.data.action === 'next') waiting.values().next().value?.();
  else {
    paused = e.data.action === 'pause';
    if (!paused) for (const next of waiting) next();
  }
}, {signal});
`;
export const debuggerCode=({origin})=>`
function trace(kind, target, data) {
  let text;
  try { text = JSON.stringify(data, (k,v) => /password|secret|authorization|cookie|credential|token|api[-_]?key|private[-_]?key/i.test(k) ? '***' : v); }
  catch { text = '[complex value]'; }
  parent.postMessage({type:'page-data', kind, target, text:text?.slice(0,2048) ?? ''}, ${q(origin)});
}
`;
