import {node,labelled,choose,post} from './controls.js';
import {debuggerCode,emit,parseModule,secret,validate,tableLabels} from './data-source.js';
import {catalogFile,catalogSource,readCatalog,impact,schema} from './catalog.js';
import {decodeResponse} from './response.js';
import {convertParameters,calculate} from './values.js';
import {splice,escape} from './ranges.js';

const samples=new Map(),mocks=new Map();
const testEnv=new Map(),scenes=new Map();
const types={'':'自动识别',number:'数值',decimal:'精确十进制',string:'字符串',date:'日期',boolean:'布尔值',natural:'自然排序'};
const sourceKinds={state:'页面变量',json:'静态 JSON',api:'API 请求',derived:'计算 / 转换',route:'动态路由',query:'查询参数',path:'路径参数',rendered:'页面初始 JSON',shared:'应用 State',resource:'项目 Resource'};
const bindingKinds={text:'文本',meter:'数值指示器',value:'表单双向值',form:'表单回填',repeat:'重复表单行',src:'图片',href:'链接',show:'条件显示',attr:'属性',style:'样式',list:'循环 / 菜单',options:'选择项',table:'数据表格',treeTable:'树形表格',details:'可编辑明细表',loading:'加载中',empty:'空数据',error:'错误',retry:'重试按钮'};
import {eventForm} from './flow.js';
const methods=Object.fromEntries(['GET','POST','PUT','PATCH','DELETE'].map(v=>[v,v]));
import {btn,group,input,select,json,parse,clean} from './data-ui.js';
function redacted(data){
  return JSON.stringify(data,(key,value)=>secret.test(key)?'***':value,2);
}
function fields(box,value,pick){
  let count=0;
  function visit(target,v,path,depth){
    if(count++>150 || depth>8)return;
    if(path)target.append(btn(path,()=>pick(path)));
    if(v && typeof v==='object'){
      const nested=depth?group(Array.isArray(v)?'数组 · '+v.length:'对象'):target;
      if(depth)target.append(nested);
      nested.open=depth<3;
      for(const [k,item] of Object.entries(v).slice(0,Array.isArray(v)?1:64)){
        if(/^[\w-]+$/.test(k) && !secret.test(k))visit(nested,item,path?path+'.'+k:k,depth+1);
      }
    }
  }
  visit(box,value,'',0);
}
function modelExample(f){
  if(f.kind==='object' && f.fields)return Object.fromEntries(f.fields.map(child=>[child.name,modelExample(child)]));
  if(f.kind==='array' && f.items)return [modelExample(f.items)];
  return f.kind;
}
function dataPath(entry){return entry+'.data.js';}
const srcFor=entry=>'./'+dataPath(entry).split('/').pop();
const moduleTag=(model,entry)=>model.nodes.find(n=>n.tag==='script' && n.attrs.src?.value===srcFor(entry) && n.attrs.type?.value==='module');
const sampleKey=(entry,name)=>entry+'\n'+name;
// Instrument only the standard adapter import in the temporary build. A
// project with a different entry contract keeps its own request handling.
export async function previewEdits(tab,tree,tabs,edits,project,signal){
  const debug={origin:location.origin,mocks:new Map()};
  const page=Object.values(project.pages || {}).find(p=>tab.entry===tree.pages+'/'+p.slug+'/index.html');
  const entries=[dataPath(tab.entry)];
  if(page)entries.push('scripts/'+page.slug+'.js');
  for(const entry of entries){
    if(!tabs.has(entry) && !tree.files.some(f=>f.entry===entry))continue;
    const file=tabs.get(entry) || await post('work/read',{entry},signal);
    let text;
    if(entry===entries[0]){
      const {model,prefix,suffix}=parseModule(file.text);
      for(const s of model.sources){
        const key=sampleKey(entry,s.name);
        if(mocks.has(key))debug.mocks.set(s.name,mocks.get(key));
      }
      text=prefix+emit(model,debug)+suffix;
    }else{
      const first="import { request } from './api.js';";
      if(!file.text.startsWith(first) || file.text.includes('studioAdapter'))continue;
      text=`import { request as studioAdapter } from './api.js';
async function request(options) {
  ${debuggerCode(debug)}
  const {operation,method,path,query} = options;
  trace('接口请求', operation, {method,path,query});
  try {
    const result = await studioAdapter(options);
    trace('接口响应', operation, result);
    return result;
  } catch (error) {
    trace('接口错误', operation, error.message);
    throw error;
  }
}
`+file.text.slice(first.length);
    }
    const existing=edits.find(e=>e.entry===entry);
    if(existing)existing.text=text;else edits.push({entry,digest:file.digest,text});
  }
}
function shape(data,depth=0,budget={remaining:150}){
  if(depth>8 || data==null || typeof data!=='object')return null;
  if(Array.isArray(data))return data.length?[shape(data[0],depth+1,budget)]:[];
  const out=Object.create(null);
  for(const k of Object.keys(data)){
    if(--budget.remaining<0)break;
    if(!secret.test(k))out[k]=shape(data[k],depth+1,budget);
  }
  return out;
}
function remember(cache,key,value){
  if(!cache.has(key) && cache.size>=32)cache.delete(cache.keys().next().value);
  cache.set(key,value);
}
async function readResponse(response,mode){
  if(!response.body)return decodeResponse(response,mode);
  const reader=response.body.getReader(),parts=[];
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if((size+=value.byteLength)>1048576){
      await reader.cancel();
      throw new Error('响应超过 1 MiB');
    }
    parts.push(value);
  }
  const data=await decodeResponse(new Response(new Blob(parts),{headers:response.headers,status:response.status}),mode);
  return data instanceof Blob?{bytes:data.size,type:data.type}:data;
}
export async function editData({tab,doc,n,tree,tabs,project,ask,commit,initial,relative}){
  if(tab.managed || doc.blocked || doc.root==null || n?.invalid || n?.locked)throw new Error('请选择可编辑的静态页面或元素');
  const projectKey=tree.key;
  const entry=dataPath(tab.entry),before=tab.text;
  if(!/^[\w.-]+$/.test(entry.split('/').pop()))throw new Error('请使用简单的页面文件名');
  const previous=tabs.get(entry);
  const file=previous || (tree.files.some(f=>f.entry===entry)?await post('work/read',{entry}):null);
  const original=file?.text;
  const {model,prefix,suffix,nl}=parseModule(original);
  const {sources,bindings,events}=model;
  const previousCatalog=tabs.get(catalogFile);
  const shared=previousCatalog || (tree.files.some(f=>f.entry===catalogFile)?await post('work/read',{entry:catalogFile}):null);
  const sharedBefore=shared?.text;
  let catalog,issue,modified=false;
  try{catalog=readCatalog(sharedBefore);}catch(e){issue=e.message;}
  const linked=moduleTag(doc,tab.entry);
  const boot=tab.entry+'.boot.js';
  const guarded=file && doc.nodes.some(n=>n.tag==='script' && n.attrs.src?.value==='./'+boot.split('/').pop()) && tree.files.some(f=>f.entry===boot) &&
    (tabs.get(boot) || await post('work/read',{entry:boot})).text.includes("import('"+srcFor(tab.entry)+"')");

  if(file?.managed || !!(linked || guarded)!==!!file && (!file || bindings.length || events.length || prefix || suffix))throw new Error('同名模块与页面引用不一致，请先检查源码');
  if(!linked && doc.nodes.some(node=>node.tag==='script' && [srcFor(tab.entry),srcFor(tab.entry).slice(2)].includes(node.attrs.src?.value)))throw new Error('页面已有自定义模块引用，请在源码模式编辑');
  let target=n?.attrs.id?.value;
  if(n && !target){
    if(n.attrs.id)throw new Error('请为该元素设置有效的 ID');
    let i=1;
    while(doc.ids.includes('view-'+i))i++;
    target='view-'+i;
  }
  if(target && doc.ids.filter(id=>id===target).length>1)throw new Error('请先解决重复 ID');
  const view=node('div','data-center'),side=node('div','data-index'),editor=node('div','data-settings');
  const error=node('p','error');
  error.setAttribute('role','alert');
  view.append(side,editor);
  let save,request,selected;
  function attempt(fn){
    error.textContent='';
    try{return fn();}catch(e){error.textContent=e.message;}
  }
  function list(){
    side.replaceChildren();
    for(const [label,items,title] of [
      ['数据源',sources,s=>s.name],['绑定',bindings,b=>b.target+' · '+bindingKinds[b.kind]],['事件',events,e=>e.target+' · '+e.on]
    ]){
      side.append(node('h3','',label));
      for(const item of items){
        const b=btn(title(item),()=>open(items,item));
        b.classList.toggle('active',item===selected);
        side.append(b);
      }
      const add=btn('+ '+label,()=>open(items));
      add.disabled=items!==sources && !target && !doc.ids.length;
      side.append(add);
    }
    const link=node('a','','OpenAPI / CRUD ↗');
    link.href='/';link.target='_blank';link.rel='noopener';
    side.append(link);
  }
  const choices=()=>Object.fromEntries(sources.map(s=>[s.name,s.name]));
  function open(items,item){
    request?.abort();
    error.textContent='';
    editor.replaceChildren();
    selected=item;
    list();
    const dest=items!==sources && !item && !target?select(editor,'目标元素',Object.fromEntries(doc.ids.filter(id=>doc.ids.indexOf(id)===doc.ids.lastIndexOf(id)).map(id=>[id,id]))):null;
    const subject=item || {target:target || dest?.value};
    if(items!==sources){
      const heading=node('h3','');
      const title=items===bindings?'数据绑定':'事件与动作';
      const update=()=>{heading.textContent=subject.target?subject.target+' · '+title:title;};
      if(dest)dest.onchange=()=>{subject.target=dest.value;update();};
      update();
      editor.append(heading);
    }
    const read=items===sources?sourceForm(item || {}):items===bindings?bindingForm(subject):eventForm(editor,subject,sources,events,choices);
    save=()=>{
      const value=read();
      const key=items===sources?'sources':items===events?'events':'bindings';
      const proposed={...model,[key]:item?items.map(v=>v===item?value:v):[...items,value]};
      validate(proposed);
      if(items===bindings){
        const el=n && value.target===target?n:doc.nodes.find(el=>el.attrs?.id?.value===value.target);
        const tags={meter:['meter','progress'],options:['select'],table:['table'],treeTable:['table'],details:['table'],repeat:['form'],form:['form'],src:['img','source'],href:['a','area'],value:['input','textarea','select']};
        if(!el || el.locked || tags[value.kind] && !tags[value.kind].includes(el.tag))throw new Error('元素不支持此绑定，请核对目标与类型');
        if(value.fieldsFrom && doc.nodes.some(item=>item.start>el.start && item.end<el.end && ['input','select','textarea'].includes(item.tag)))throw new Error('动态表单需要无输入控件的表单');
        if(value.kind==='text' && !el.text)throw new Error('请在纯文本元素上绑定，避免覆盖嵌套内容');
        if(value.kind==='value' && ['file','password'].includes(el.attrs.type?.value?.toLowerCase()))throw new Error('此控件不能双向绑定');
      }
      if(item)items[items.indexOf(item)]=value;
      else items.push(value);
      selected=value;
      return value;
    };
    const line=node('div','row');
    line.append(btn('保留并继续',()=>attempt(()=>open(items,save()))));
    if(item)line.append(btn('移除此项',()=>{
      items.splice(items.indexOf(item),1);
      selected=null;
      save=null;
      request?.abort();
      editor.replaceChildren(node('p','','确认后同步移除配置。'));
      list();
    }));
    editor.append(line);
  }

  function sourceForm(s){
    const top=node('div','');
    editor.append(top);
    const name=input(top,'数据源名称',s.name,'例如 products');
    const kind=select(top,'数据类型',sourceKinds,s.type || 'state',draw);
    const box=node('div','');
    editor.append(box);
    let read;
    function draw(){
      request?.abort();
      box.replaceChildren();
      const type=kind.value;
      if(type==='json' || type==='state'){
        const value=json(box,'默认值',s.value,'"Hello" 或 JSON 数组');
        const owner=type==='state'?input(box,'组件作用域',s.owner,'元素 ID，留空为页面'):null;
        read=()=>({value:parse(value) ?? null,owner:owner?.value});
      }else if(type==='derived'){
        const from=select(box,'依赖数据源',choices(),s.from);
        const path=input(box,'字段路径',s.path,'items');
        const compute=select(box,'计算方式',{raw:'原值',count:'计数',sum:'求和',average:'平均值',min:'最小值',max:'最大值',not:'取反'},s.compute);
        const totals=group('统计与精度');
        const range=select(totals,'统计范围',{page:'当前页',all:'分页前 · 已读取全部行'},s.beforePage?'all':'page');
        const precision=input(totals,'小数位数',s.precision,'自动','number');
        precision.min=0;precision.max=30;
        const rounding=select(totals,'舍入方式',{half:'四舍五入',even:'中点取偶',truncate:'截断'},s.rounding);
        const exact=select(totals,'返回值',{number:'数值',decimal:'精确金额字符串'},s.exact?'decimal':'number');
        const invalid=select(totals,'异常数值',{skip:'跳过',error:'报告错误'},s.invalid);
        totals.append(node('p','hint','跳过空值。计数统计行数，包括空行。远程分页时全量统计需由服务端提供。'));
        box.append(totals);
        const math=group('表达式 · 金额与条件');
        math.open=!!s.expression;
        const functions={multiply:'× 乘',add:'+ 加',subtract:'− 减',divide:'÷ 除',percent:'百分比',round:'舍入',less:'< 小于',equal:'= 等于',coalesce:'空值替代',trim:'去除首尾空白',concat:'拼接文字',date:'日期部分'};
        const expression=select(math,'运算',{'':'不计算',...functions},s.expression);
        math.append(node('p','hint','左值取上一步结果。除法和百分比默认保留 2 位，舍入方式沿用统计设置。'));
        const operand=input(math,'右值',s.operand,'例如 0.85 或 $order.discount');
        const pick=select(math,'引用变量',{'':'手动输入',...choices()},'',id=>{if(id){operand.value='$'+id;preview();}pick.value='';});
        const example=node('output','hint');
        const pipeline=new Set();
        const more=btn('追加运算',()=>{term({});preview();});
        math.append(more,example);
        function term(op){
          const line=node('div','step-line');
          const fn=select(line,'追加函数',functions,op.expression);
          const value=input(line,'追加右值',op.operand,'例如 100 或 $source.value');
          const digits=input(line,'步骤精度',op.precision,'继承','number');
          const rule=select(line,'步骤舍入',{'':'继承',half:'四舍五入',even:'中点取偶',truncate:'截断'},op.rounding);
          const read=()=>({expression:fn.value,operand:value.value,...clean({precision:digits.value===''?undefined:+digits.value,rounding:rule.value})});
          line.oninput=preview;
          line.append(btn('移除运算',()=>{pipeline.delete(read);line.remove();preview();}));
          math.insertBefore(line,more);
          pipeline.add(read);
        }
        for(const op of s.pipeline || [])term(op);
        function preview(){
          const sample=(key,p)=>{
            const value=sources.find(v=>v.name===key)?.value ?? samples.get(sampleKey(entry,key));
            return p?p.split('.').reduce((row,k)=>row?.[k],value):value;
          };
          if(!expression.value){example.textContent='将上方计算结果作为左值';return;}
          const intermediate=[];
          let a=sample(from.value,path.value),step=0;
          try{
            for(const op of [{expression:expression.value,operand:operand.value},...[...pipeline].map(fn=>fn())]){
              step++;
              const [id,...keys]=(op.operand || '').slice(1).split('.');
              const b=op.operand?.startsWith('$')?sample(id,keys.join('.')):op.operand;
              if(compute.value!=='raw' || a===undefined || b===undefined && !['trim','round','date'].includes(op.expression)){
                example.textContent='运行时计算 · 在数据调试中查看';return;
              }
              a=calculate(op.expression,a,b,op.precision ?? (precision.value===''?undefined:+precision.value),op.rounding || rounding.value);
              intermediate.push(String(a));
            }
            const type=typeof a==='boolean'?'布尔': ['trim','date','concat'].includes([...pipeline].at(-1)?.().expression || expression.value)?'文本':'十进制';
            example.textContent='预览 · '+a+' · '+type+(step>1?' · '+intermediate.join(' → '):'');
          }catch(err){example.textContent='第 '+step+' 步 · '+err.message;}
        }
        for(const el of [from,path,compute,expression,operand,precision,rounding])el.addEventListener('input',preview);
        preview();
        box.append(math);
        const groupBox=group('过滤、排序、分页和投影');
        const filter=input(groupBox,'过滤字段',s.filter,'name');
        const filterValue=input(groupBox,'包含',s.filterValue,'$search');
        const equal=select(groupBox,'过滤方式',{like:'包含',equal:'精确匹配'},s.equal?'equal':'like');
        const sort=input(groupBox,'排序字段',s.sort);
        const direction=select(groupBox,'排序方向',{asc:'升序',desc:'降序'},s.desc?'desc':'asc');
        const sortType=select(groupBox,'排序类型',types,s.sortType);
        const nulls=select(groupBox,'空值顺序',{last:'空值最后',first:'空值最前'},s.nulls);
        const order=[];
        function thenBy(rule={}){
          const line=node('div','step-line');
          const field=input(line,'次排序字段',rule.field);
          const type=select(line,'次排序类型',types,rule.type);
          const dir=select(line,'次排序方向',{asc:'升序',desc:'降序'},rule.desc?'desc':'asc');
          const empty=select(line,'次排序空值',{last:'空值最后',first:'空值最前'},rule.nulls);
          const read=()=>clean({field:field.value,type:type.value,desc:dir.value==='desc',nulls:empty.value});
          order.push(read);
          line.append(btn('移除',()=>{order.splice(order.indexOf(read),1);line.remove();}));
          groupBox.insertBefore(line,add);
        }
        const add=btn('添加次排序',()=>thenBy());
        groupBox.append(add);
        for(const rule of s.order || [])thenBy(rule);
        const size=input(groupBox,'每页数量',s.size,'不分页','number');
        const page=input(groupBox,'页码',s.page,'$page');
        const project=input(groupBox,'提取列',s.select,'price');
        box.append(groupBox);
        read=()=>({from:from.value,path:path.value,compute:compute.value,expression:expression.value,pipeline:expression.value && pipeline.size?[...pipeline].map(fn=>fn()):undefined,operand:expression.value?operand.value:undefined,filter:filter.value,filterValue:filterValue.value,
          equal:equal.value==='equal' || undefined,sort:sort.value,desc:direction.value==='desc',sortType:sortType.value,nulls:sort.value?nulls.value:undefined,
          order:order.length?order.map(fn=>fn()):undefined,size:+size.value || undefined,page:page.value,select:project.value,
          beforePage:range.value==='all' || undefined,precision:precision.value===''?undefined:+precision.value,
          rounding:rounding.value==='half'?undefined:rounding.value,exact:exact.value==='decimal' || undefined,invalid:invalid.value==='error'?'error':undefined});
      }else if(type==='route'){
        read=routeForm(box,s);
      }else if(type==='query' || type==='path'){
        const key=input(box,type==='query'?'查询参数名':'路径段位置',type==='query'?s.key:s.index,type==='query'?'默认为变量名':'0 起，-1 表示末段');
        const value=input(box,'默认值',s.value);
        read=()=>({key:type==='query'?key.value:undefined,index:type==='path'?Number(key.value || -1):undefined,value:value.value});
      }else if(type==='rendered'){
        const key=input(box,'初始数据元素 ID',s.key,'页面中的 JSON 文本元素');
        box.append(node('p','','读取静态页面、SSG 或 SSR 输出的 JSON 文本。只使用可公开的数据。'));
        read=()=>({key:key.value.trim()});
      }else if(type==='api')read=apiForm(box,s,name);
      else{
        const module=input(box,'项目模块',s.module,'../scripts/products.ts');
        const exported=input(box,'命名导出',s.exported,'products');
        const key=type==='resource'?input(box,'读取参数',s.params?.key,'$query'):null;
        read=()=>({module:module.value,exported:exported.value,params:key?{key:key.value}:undefined});
      }
    }
    draw();
    return ()=>clean({name:name.value.trim(),type:kind.value,fields:kind.value===s.type && s.type!=='api'?s.fields:undefined,...read()});
  }
  function routeForm(box,s){
    box.append(node('p','hint','静态主机可用 #/stock/:id。路径路由需要服务器映射。用 name、params.id 和菜单链接绑定视图；未匹配时 name 为 notFound。'));
    const rows=[];
    const add=btn('新增路由',()=>route());
    box.append(add);
    function route(item={}){
      const line=group(item.path || '新路由');
      line.open=!item.path;
      const name=input(line,'路由名',item.name,'stock');
      const path=input(line,'路径模板',item.path,'#/stock/:id');
      const title=input(line,'页面标题',item.title);
      const description=input(line,'Meta 描述',item.description);
      const params=[];
      function param(f={}){
        const row=node('div','step-line');
        const key=input(row,'参数名',f.name);
        const kind=select(row,'参数类型',{string:'字符串',integer:'整数',number:'数值',boolean:'布尔值',date:'日期'},f.kind);
        const value=input(row,'参数默认值',f.value);
        const read=()=>clean({name:key.value,kind:kind.value,value:value.value});
        params.push(read);
        row.append(btn('移除',()=>{params.splice(params.indexOf(read),1);row.remove();}));
        line.append(row);
      }
      const read=()=>clean({name:name.value,path:path.value,title:title.value,description:description.value,params:params.map(fn=>fn())});
      rows.push(read);
      line.append(btn('添加路径或查询参数',()=>param()),btn('移除路由',()=>{rows.splice(rows.indexOf(read),1);line.remove();}));
      for(const f of item.params || [])param(f);
      box.insertBefore(line,add);
    }
    for(const r of s.routes || [{}])route(r);
    return ()=>({routes:rows.map(fn=>fn())});
  }
  function apiForm(box,s,name){
    let contract=s.contract;
    const existing=catalog?.items[contract];
    if(contract && existing)s={...s,...existing};
    let columns=s.fields?.slice(),category=s.group;
    const hub=group('项目接口与公共参数');
    box.append(hub);
    const spec=group('导入 / 同步 OpenAPI 或 Swagger');
    const file=input(spec,'接口文档','','','file');
    const address=input(spec,'文档 URL','','https://…');
    const imports=node('div','');
    const methodsBox=node('div','row');
    const method=select(methodsBox,'请求方法',methods,s.method);
    const url=input(box,'接口路径',s.url,'/api/products/{id}');
    const path=input(box,'提取响应',s.path,'data.items');
    box.prepend(spec,methodsBox);
    const timing=select(box,'请求时机',{auto:'GET 自动读取',manual:'仅由事件触发'},s.manual?'manual':'auto');
    const maxAge=input(box,'GET 缓存毫秒',s.maxAge || 0,'0','number');
    const params=json(box,'路径和查询',s.params,'{"q":"$search","id":"$id"}');
    const body=json(box,'JSON 请求体',s.body,'{"name":"$name"}');
    const extra=group('公开 Headers 与生产请求适配器');
    const mode=select(extra,'响应类型',{auto:'按 Content-Type',json:'JSON',text:'文本',binary:'二进制 Blob'},s.responseType);
    const successPath=input(extra,'业务状态路径',s.successPath,'code');
    const successValue=json(extra,'成功标志',s.successValue,'0 或 true');
    const paging=group('服务端分页与筛选');
    const position=input(paging,'分页参数',s.position,'例如 offset，映射到页面变量');
    const origin=select(paging,'起始页码',{0:'0 · 偏移量或零起始',1:'1 · 页码'},s.first ?? 0);
    const pageTotal=input(paging,'总记录数变量',s.pageTotal,'接收响应 total 的页面变量');
    const actual=input(paging,'实际位置路径',s.actual,'同名响应字段');
    paging.append(node('p','hint','其他查询参数或每页数量变更时回到起始页。服务端返回越界修正后的位置及对应数据。'));
    box.append(paging);
    const waitFor=input(extra,'等待非空参数',s.waitFor,'GET 查询参数名，例如 id');
    const debounce=input(extra,'读取防抖毫秒',s.debounce || 0,'0','number');
    const fieldsBox=group('参数映射与字段模型');
    const mapping=node('div','');
    const mappingFields=()=> {
      mapping.replaceChildren();
      for(const f of columns || []){
        const caption=f.name+' · '+f.kind+(f.required?' *':'');
        const line=group((f.label || f.name)+' · '+f.place+' · '+f.kind);
        mapping.append(line);
        if(f.items || f.fields)line.append(node('pre','hint',redacted(modelExample(f))));
        select(line,f.name+' 类型',{...fieldTypes,[f.kind]:fieldTypes[f.kind] || f.kind},f.kind,kind=>{
          columns=columns.map(item=>item===f?{...f,kind}:item);
          mappingFields();
        });
        line.append(btn('移除字段',()=>{columns=columns.filter(item=>item!==f);mappingFields();}));
        if(!['query','body','path'].includes(f.place))continue;
        const control=f.place==='body'?body:params;
        const current=attempt(()=>parse(control)?.[f.name]);
        const choices={'':'手动或未设置'};
        for(const o of sources)if(o.name!==name.value){
          const ref='$'+o.name;
          choices[ref]=o.name;
          if(o.value && typeof o.value==='object' && !Array.isArray(o.value) && Object.hasOwn(o.value,f.name))choices[ref+'.'+f.name]=o.name+'.'+f.name;
        }
        select(line,caption,choices,Object.hasOwn(choices,current)?current:'',ref=>attempt(()=>{
          const obj=parse(control) || {};
          if(ref)obj[f.name]=ref;else delete obj[f.name];
          control.value=JSON.stringify(obj,null,2);
        }));
      }
    };
    const fieldTypes={string:'文本',integer:'整数',number:'数值',decimal:'精确十进制',boolean:'布尔值',date:'日期',array:'数组',object:'对象'};
    const addModel=group('补充字段');
    const place=select(addModel,'字段位置',{output:'响应',query:'查询',path:'路径',body:'请求体'});
    const prop=input(addModel,'字段名','','price');
    const label=input(addModel,'字段标题');
    const kind=select(addModel,'字段类型',fieldTypes);
    const required=select(addModel,'是否必填',{off:'可选',on:'必填'});
    addModel.append(btn('加入字段',()=>attempt(()=>{
      const field=clean({name:prop.value.trim(),label:label.value.trim(),kind:kind.value,place:place.value,required:required.value==='on' || undefined});
      const fields=[...columns || [],field];
      validate({sources:[{type:'state',name:'record',fields}],bindings:[],events:[]});
      columns=fields;
      prop.value=label.value='';
      mappingFields();
    })));
    fieldsBox.append(mapping,addModel);
    mappingFields();
    box.append(fieldsBox);
    const headers=json(extra,'公开标头',s.headers,'{"Accept":"application/json"}');
    const module=input(extra,'请求模块',s.module,'../scripts/api.js');
    const exported=input(extra,'请求函数',s.exported || 'request');
    extra.append(node('p','','生产认证由项目适配器提供，勿填写凭据。以 $ 开头的值引用变量。'));
    box.append(extra);
    function load(groups,warnings=[]){
      imports.replaceChildren();
      if(!groups.length){imports.append(node('p','','没有可用接口'));return;}
      function pick(){
        const g=groups[+groupName.value];
        op.replaceChildren(...g.operations.map((item,i)=>new Option(item.method+' '+item.path,String(i))));
        detail();
      }
      function detail(){
        const g=groups[+groupName.value],o=g.operations[+op.value];
        diff.textContent=[s.url?'原接口 '+s.method+' '+s.url:'',o.label+' · '+o.id,'参数 '+o.fields.map(f=>f.name).join('、'),'列表 '+g.columns.map(f=>f.name).join('、'),...warnings.slice(0,3)].filter(Boolean).join('\n');
      }
      const groupName=select(imports,'接口分组',Object.fromEntries(groups.map((g,i)=>[i,g.title])),undefined,pick);
      const op=select(imports,'接口',{},'',detail),diff=node('p','hint');
      imports.append(diff,btn('使用接口映射',()=>{
        const g=groups[+groupName.value],o=g.operations[+op.value];
        if(!name.value)name.value=o.id.replace(/[^\w-]/g,'_');
        method.value=o.method;
        url.value=(g.base?.startsWith('/')?g.base:'')+o.path;
        path.value=o.kind==='list'?g.rows:o.result || '';
        const example=Object.fromEntries((o.kind==='list'?g.columns:o.fields.filter(f=>f.place==='output')).map(f=>[f.name,f.fields || f.items?modelExample(f):f.label]));
        columns=schema(g,o);
        category=g.title;
        groupField.value=category;
        remember(samples,sampleKey(entry,name.value),shape(o.kind==='list'?[example]:example));
        for(const [el,place] of [[params,'query'],[body,'body']]){
          if(el.value.trim())continue;
          const fields=o.fields.filter(f=>f.place===place && f.required && !f.writeOnly);
          const keys=fields.map(f=>f.name);
          if(place==='query')for(const match of o.path.matchAll(/\{([\w-]+)\}/g))keys.push(match[1]);
          if(keys.length)el.value=JSON.stringify(Object.fromEntries(keys.map(k=>[k,'$'+k])));
        }
        mappingFields();
        spec.open=false;
      }));
      pick();
    }
    spec.append(btn('解析接口文档',async()=>{
      try{
        const data=await post('models',file.files[0] || {url:address.value});
        load(data.groups,data.warnings);
      }catch(e){error.textContent=e.message;}
    }),imports);
    if(Object.keys(project.pages || {}).length)load(Object.values(project.pages));
    const definition=()=>clean({group:groupField.value,url:url.value.trim(),method:method.value,path:path.value.trim(),
      responseType:mode.value==='auto'?undefined:mode.value,fields:columns?.length?columns:undefined,headers:parse(headers),
      successPath:successPath.value,successValue:successPath.value?parse(successValue):undefined});
    const groupField=input(hub,'业务分组',category,'商品');
    const keyField=input(hub,'共享接口名',contract || name.value,'例如 listProducts');
    const defaults=json(hub,'公共查询参数',catalog?.defaults.params);
    const sharedHeaders=json(hub,'公共请求标头',catalog?.defaults.headers);
    const report=node('p','hint'),choices=node('div','row');
    for(const [key,api] of Object.entries(catalog?.items || {})){
      choices.append(btn((api.group || '项目')+' · '+key,()=>{
        contract=key;
        keyField.value=key;
        groupField.value=api.group || '';
        if(!name.value)name.value=key;
        method.value=api.method;
        url.value=api.url;
        path.value=api.path || '';
        headers.value=api.headers?JSON.stringify(api.headers):'';
        mode.value=api.responseType || 'auto';
        successPath.value=api.successPath || '';
        successValue.value=JSON.stringify(api.successValue) || '';
        columns=api.fields?.slice();
        mappingFields();
        report.textContent='引用 '+catalogFile+' · '+key;
      }));
    }
    hub.prepend(choices);
    if(issue)hub.append(node('p','hint',issue));
    else hub.append(btn('检查影响范围',async()=>{
      try{
        const key=keyField.value.trim();
        const drafts=Object.fromEntries([...tabs.values()].filter(t=>t.digest===null || t.text!==t.base).map(t=>[t.entry,t.text]));
        const hits=await post('work/impact',{key,drafts});
        const owners=Object.entries(hits).map(([file,h])=>[file,...h.targets.map(t=>'#'+t),...h.fields,h.uncertain?'动态引用，需核对':''].filter(Boolean).join(' · '));
        report.textContent=[...impact(catalog.items[key],definition()),'静态引用 · '+(owners.join('\n') || '无')].join('\n');
      }catch(e){error.textContent=e.message;}
    }),btn('保留项目接口',()=>attempt(()=>{
      const key=keyField.value.trim(),item=definition();
      if(!key)throw new Error('请填写共享接口名');
      if(catalog.items[key] && catalog.items[key].method!==item.method)throw new Error('请求方法改变，请另建接口并显式迁移页面');
      const next={...catalog,defaults:clean({params:parse(defaults),headers:parse(sharedHeaders)}),items:{...catalog.items,[key]:item}};
      catalogSource(next);
      catalog=next;
      contract=key;
      modified=true;
      report.textContent='已加入本次审阅 · '+catalogFile+' · '+key;
    })),btn('转为页面接口',()=>{contract=null;report.textContent='保留本页副本';}));
    hub.append(report);
    function sameDefinition(a,b){
      return Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]));
    }
    const read=(test=false)=>{
      const current=definition();
      if(contract && !test && (!catalog?.items[contract] || !sameDefinition(current,catalog.items[contract])))
        throw new Error('共享定义已更改，请先保留项目接口或转为页面接口');
      const link=contract && !test?{contract,catalog:relative(entry,catalogFile),method:method.value}:current;
      return clean({...link,manual:timing.value==='manual',position:position.value.trim(),first:position.value.trim()?+origin.value:undefined,actual:position.value.trim() && actual.value.trim(),pageTotal:position.value.trim() && pageTotal.value.trim(),waitFor:waitFor.value.trim(),params:parse(params),body:parse(body),maxAge:+maxAge.value,debounce:+debounce.value || undefined,module:module.value,exported:module.value?exported.value:''});
    };
    const test=group('接口测试与 Mock · 仅本窗口');
    const env=input(test,'环境名称','本地');
    const base=input(test,'测试环境',testEnv.get('本地'),'https://api.example.com');
    env.onchange=()=>{base.value=testEnv.get(env.value) || '';};
    test.append(btn('记住测试地址',()=>attempt(()=>remember(testEnv,env.value,new URL(base.value).origin))));
    const vars=json(test,'测试变量',undefined,'{"id":1}');
    const auth=select(test,'测试认证',{none:'不使用',bearer:'Bearer',header:'自定义标头'});
    const key=input(test,'标头名称','','X-API-Key');
    const token=input(test,'临时凭据','','仅用于本次测试','password');
    const scene=input(test,'Mock 场景','默认');
    const mock=json(test,'模拟响应',mocks.get(sampleKey(entry,name.value)));
    scene.onchange=()=>{mock.value=JSON.stringify(scenes.get(sampleKey(entry,name.value)+'\n'+scene.value),null,2) || '';};
    const result=node('pre','hint'),tree=node('div','field-tree');
    const profiles=group('本机环境与合成样例');
    const prefix='netba.api.'+projectKey+'.';
    const sceneKey=()=>prefix+sampleKey(entry,name.value)+'\n'+profile.value+'\n'+scene.value;
    const profile=select(profiles,'本机环境',{development:'开发',test:'测试',staging:'预发布',production:'生产'},'development',()=>attempt(loadProfile));
    function loadProfile(){
      env.value=profile.value;
      base.value=localStorage.getItem(prefix+profile.value) || '';
      mock.value=localStorage.getItem(sceneKey()) || '';
      result.textContent='已载入本机配置，请核对地址';
    }
    profiles.append(node('p','hint','只保存公开源地址和自编样例到本机浏览器。不要保存真实业务数据、凭据或个人信息。'),
      btn('保存到本机',()=>attempt(()=>{
        const host=new URL(base.value);
        if(!['http:','https:'].includes(host.protocol) || host.origin!==base.value.replace(/\/$/,''))throw Error('请使用不含路径或凭据的源地址');
        if(mock.value.trim()){
          const data=parse(mock);
          if(mock.value.length>65536 || redacted(data)!==JSON.stringify(data,null,2) || /bearer\s|-----BEGIN/i.test(mock.value))throw Error('拒绝保存含敏感字段或过大的样例');
          localStorage.setItem(sceneKey(),JSON.stringify(data,null,2));
        }
        localStorage.setItem(prefix+profile.value,host.origin);
        result.textContent='已保存在本机浏览器';
      })),btn('载入本机配置',()=>attempt(loadProfile)),btn('清除本机场景',()=>attempt(()=>{
        localStorage.removeItem(sceneKey());
        localStorage.removeItem(prefix+profile.value);
        result.textContent='已移除当前地址与场景';
      })));
    test.append(profiles);
    const show=(data,title)=>{
      result.textContent=title+'\n'+redacted(data).slice(0,4096);
      tree.replaceChildren();
      fields(tree,data,v=>{path.value=v;});
      let sample=data;
      if(path.value)for(const k of path.value.split('.'))sample=sample?.[k];
      remember(samples,sampleKey(entry,name.value),shape(sample ?? data));
    };
    test.append(btn('使用模拟响应',()=>attempt(()=>{
      const data=parse(mock),k=sampleKey(entry,name.value);
      if(data===undefined){mocks.delete(k);return;}
      if(new TextEncoder().encode(mock.value).length>262144)throw new Error('模拟响应最多 256 KiB');
      remember(scenes,k+'\n'+scene.value,data);
      remember(mocks,k,data);show(data,'仅数据调试使用');
    })),btn('发送测试请求',async()=>{
      request?.abort();
      const controller=request=new AbortController();
      try{
        const api=read(true),values=parse(vars) || {};
        const resolve=v=>typeof v==='string' && v.startsWith('$')?v.slice(1).split('.').reduce((obj,k)=>obj!=null && Object.hasOwn(obj,k)?obj[k]:undefined,values):v;
        const map=obj=>Object.fromEntries(Object.entries(obj || {}).map(([k,v])=>[k,resolve(v)]));
        const query=map({...contract && catalog?.defaults.params,...api.params});
        const body=api.method!=='GET' && api.body?map(api.body):undefined;
        convertParameters(api.fields,query,body);
        const host=new URL(base.value);
        if(!['http:','https:'].includes(host.protocol) || host.username || host.password || host.origin===location.origin || !/^\/(?!\/)/.test(api.url))throw new Error('请输入独立的测试环境与相对接口路径');
        const u=new URL(api.url.replace(/\{([\w-]+)\}/g,(_,k)=>{
          if(query[k]==null)throw new Error('缺少参数 '+k);
          const id=query[k];delete query[k];return encodeURIComponent(id);
        }),host);
        if(u.origin!==host.origin)throw new Error('非法地址');
        for(const [k,v] of Object.entries(query))if(v!=null)for(const x of Array.isArray(v)?v:[v])u.searchParams.append(k,x);
        if(api.method!=='GET' && !confirm('向 '+u.origin+u.pathname+' 发送真实的 '+api.method+' 请求？'))return;
        remember(testEnv,env.value,host.origin);
        const h=new Headers({...contract && catalog?.defaults.headers,...api.headers});
        if(auth.value==='bearer')h.set('Authorization','Bearer '+token.value);
        if(auth.value==='header')h.set(key.value,token.value);
        if(body)h.set('Content-Type','application/json');
        token.value='';
        const r=await fetch(u,{signal:controller.signal,method:api.method,headers:h,body:JSON.stringify(body),credentials:'omit',redirect:'error'});
        const data=await readResponse(r,api.responseType);
        if(!controller.signal.aborted)show(data,'HTTP '+r.status);
      }catch(e){if(!controller.signal.aborted)result.textContent='测试失败 · '+e.message;}
    }),btn('取消请求',()=>request?.abort()),result,tree);
    box.append(test);
    return read;
  }
  function bindingForm(b){
    const source=select(editor,'绑定数据源',choices(),b.source,draw);
    const type=select(editor,'绑定方式',bindingKinds,b.kind,draw);
    const path=input(editor,'绑定路径',b.path,'留空表示整个值');
    const types=node('div',''),tree=node('div','field-tree');
    editor.append(types,tree);
    let key,label,selection,record,captions,locale,rowKey,parentKey,equals,fieldsFrom,search,pagination,fixed,columns;
    const extra=group('字典映射与关联查询');
    const dictionary=json(extra,'字典映射',b.dictionary,'{"1":"上架","0":"下架"}');
    const lookup=select(extra,'关联数据源',{'':'无',...choices()},b.lookup,draw);
    const display=group('显示格式与默认值');
    const format=select(display,'显示格式',{'':'原值',amount:'金额',date:'日期 · UTC'},b.format);
    const precision=input(display,'金额小数位',b.precision ?? 2,'2','number');
    precision.min=0;precision.max=30;
    const fallback=input(display,'空值显示',b.fallback);
    const writeBack=select(display,'表单编辑',{off:'单向回填',on:'回写可编辑状态'},b.writeBack?'on':'off');
    editor.append(extra,display);
    function draw(){
      tree.replaceChildren();
      types.replaceChildren();
      const s=sources.find(item=>item.name===source.value);
      let origin=s;
      const visited=new Set();
      while(origin?.type==='derived' && !origin.select && !origin.fields && !visited.has(origin)){
        visited.add(origin);
        origin=sources.find(item=>item.name===origin.from);
      }
      const schema=origin?.fields || catalog?.items[origin?.contract]?.fields;
      const cols=schema?.filter(f=>f.place==='output' || f.place==='column');
      const data=s?.value ?? samples.get(sampleKey(entry,source.value)) ?? (cols?.length?Object.fromEntries(cols.map(f=>[f.name,modelExample(f)])):null);
      const preview=node('p','hint');
      path.oninput=()=>{
        let value=data;
        if(path.value)for(const key of path.value.split('.'))value=value?.[key];
        preview.textContent=data==null?'运行时取值':value===undefined?'示例中未找到此路径':(Array.isArray(value)?'数组':typeof value)+' · '+redacted(value).slice(0,128);
      };
      display.hidden=!['text','attr','repeat','form','details'].includes(type.value);
      writeBack.parentElement.hidden=!['form','repeat'].includes(type.value);
      fieldsFrom=type.value==='form'?select(types,'生成表单字段',{'':'保留现有控件',...Object.fromEntries(sources.filter(s=>s.type==='api').map(s=>[s.name,s.name]))},b.fieldsFrom):null;
      if(data!=null){
        tree.append(node('h3','','选择字段'));
        fields(tree,data,p=>{
          if(key && ['table','treeTable','repeat'].includes(type.value)){
            const name=p.replace(/^0\./,'');
            key.value=[...new Set([...key.value.split(',').filter(Boolean),name])].join(',');
            key.dispatchEvent(new Event('input'));
          }else path.value=p;
          path.oninput();
        });
        tree.append(preview);
        path.oninput();
      }
      selection=type.value==='table'?select(types,'主表选中行写入',{'':'无',...Object.fromEntries(sources.filter(s=>['state','shared','query'].includes(s.type)).map(s=>[s.name,s.name]))},b.selection):null;
      record=selection?select(types,'选中内容',{key:'行键',record:'完整记录'},b.record?'record':'key'):null;
      rowKey=selection || type.value==='treeTable'?input(types,'主表行键',b.rowKey || 'id'):null;
      parentKey=type.value==='treeTable'?input(types,'父级行键',b.parentKey || 'parentId'):null;
      if(selection){
        const tools=group('表格内置工具');
        const modes={on:'启用',off:'关闭'};
        search=select(tools,'表内搜索',modes,b.search===false?'off':'on');
        pagination=select(tools,'表内分页',modes,b.pagination===false?'off':'on');
        const languages={default:'使用组件默认文案',zh:'简体中文'};
        const chinese=b.labels && Object.keys(tableLabels).every(k=>b.labels[k]===tableLabels[k]) &&
          Object.keys(b.labels).length===Object.keys(tableLabels).length;
        if(b.labels && !chinese)languages.keep='保留现有文案';
        locale=select(tools,'表格文案',languages,chinese?'zh':b.labels?'keep':'default');
        types.append(tools);
      }
      equals=type.value==='show'?input(types,'等于时显示',b.equals,'留空使用真值'):null;
      const collection=['list','options'].includes(type.value);
      fixed=type.value==='details'?select(types,'明细录入',{off:'表内新增和编辑',on:'外部选取，仅编辑数量'},b.fixed?'on':'off'):null;
      const caption=({details:'名称、数量、单价字段',attr:'属性名称',style:'样式属性',table:'列字段',treeTable:'列字段',repeat:'重复字段',list:'链接字段',options:'值字段'})[type.value];
      key=caption || lookup.value?input(types,caption || '关联键',b.key,['table','repeat'].includes(type.value)?'id,name,price':'id'):null;
      if(selection){
        const heading=group('自定义列标题');
        types.append(heading);
        const titles=new Map();
        key.oninput=()=>{
          heading.querySelectorAll('label').forEach(el=>el.remove());
          for(const name of new Set(key.value.split(',').map(k=>k.trim()).filter(Boolean))){
            if(titles.has(name))heading.append(titles.get(name).parentElement);
            else{
              const hint=cols?.find(f=>f.name===name)?.label || name;
              titles.set(name,input(heading,'列标题 · '+name,Object.hasOwn(b.titles || {},name)?b.titles[name]:'',hint));
            }
          }
        };
        key.oninput();
        captions=()=>{
          const result=Object.fromEntries([...titles].filter(([,v])=>heading.contains(v) && v.value.trim()).map(([k,v])=>[k,v.value.trim()]));
          return Object.keys(result).length?result:undefined;
        };
      }
      if(fixed && !key.value)key.value='name,qty,price';
      if(fixed)columns=columnForm(types,b,choices());
      label=collection || lookup.value?input(types,'显示字段',b.label,'name'):null;
    }
    draw();
    return ()=>clean({source:source.value,target:b.target,kind:type.value,path:path.value.trim(),key:key?.value,label:label?.value,dictionary:parse(dictionary),lookup:lookup.value,
      ...(['text','attr'].includes(type.value)?{format:format.value,fallback:fallback.value,precision:format.value==='amount'?+precision.value:undefined}:{}),
      ...(fixed?{fixed:fixed.value==='on',precision:+precision.value,label:b.label,...columns()}:{}),
      ...(selection?{search:search.value==='off'?false:undefined,pagination:pagination.value==='off'?false:undefined,titles:captions(),labels:locale.value==='keep'?b.labels:locale.value==='zh'?tableLabels:undefined}:{}),
      selection:selection?.value,record:selection?.value && record.value==='record' || undefined,rowKey:selection?.value || parentKey?rowKey.value:undefined,parentKey:parentKey?.value,equals:equals?.value,
      fieldsFrom:fieldsFrom?.value,writeBack:['repeat','form'].includes(type.value) && writeBack.value==='on' || undefined});
  }
  const matching=items=>items.find(item=>item.target===target);
  if(initial?.source && sources.some(s=>s.name===initial.source))open(sources,sources.find(s=>s.name===initial.source));
  else if(events[initial?.event])open(events,events[initial.event]);
  else if(initial==='event')open(events,matching(events));
  else if(target && sources.length)open(bindings,matching(bindings));
  else open(sources,sources[0]);
  const answer=ask('数据与交互 · '+tab.entry,[view,error],'应用至源码',[],true);
  const form=view.closest('form');
  if(!form)return;
  const done=form.onsubmit;
  form.onsubmit=e=>{
    e.preventDefault();
    attempt(()=>{
      if(save)save();else validate(model);
      if(!sources.length && !bindings.length && !events.length && !file)throw new Error('请先配置数据源');
      done(e);
    });
  };
  const ok=await answer;
  request?.abort();
  form.onsubmit=null;
  view.remove();
  if(!ok)return;
  if(tab.text!==before || tabs.get(entry)!==previous || previous && previous.text!==original)throw new Error('源码已经改变，请重新配置');
  const changes=[];
  if(n && !n.attrs.id && [...bindings,...events].some(b=>b.target===target))changes.push({start:n.at,end:n.at,value:' id="'+target+'"'});
  const newline=before.includes('\r\n')?'\r\n':'\n';
  const detach=!bindings.length && !events.length && !prefix && !suffix;
  if(linked && detach){
    const tag=new TextDecoder().decode(new TextEncoder().encode(before).subarray(linked.start,linked.end));
    if(tag==='<script type="module" src="'+escape(srcFor(tab.entry))+'"></script>')changes.push({start:linked.start,end:linked.end,value:''});
  }
  if(!linked && !guarded && !detach)changes.push({start:doc.root,end:doc.root,value:newline+'<script type="module" src="'+escape(srcFor(tab.entry))+'"></script>'+newline});
  const text=prefix+emit(model).replaceAll('\n',nl || newline)+suffix;
  if(modified && (tabs.get(catalogFile)!==previousCatalog || previousCatalog && previousCatalog.text!==sharedBefore))throw new Error('共享接口已更改，请重新审阅');
  const changed=modified?catalog.prefix+catalogSource(catalog).replaceAll('\n',catalog.nl)+catalog.suffix:null;
  commit({entry,file,html:splice(before,changes),text,shared:modified && changed!==sharedBefore?{entry:catalogFile,file:shared,text:changed}:null});
}

function columnForm(parent,b,choices){
  const initial=b.columns || [];
  const box=group('自定义明细列与汇总');
  box.append(node('p','hint','留空沿用三列。计算列按顺序引用前面的字段。每张子表绑定一个数组变量。'));
  const entries=new Set();
  const incremental=select(box,'行变更通知',{off:'立即同步完整数组',on:'行增量 · 提交时取快照'},b.incremental?'on':'off');
  const unique=input(box,'组合唯一键',b.uniqueBy?.map(group=>group.join(',')).join(';'),'商品,批次');
  const addButton=btn('添加明细列',()=>add({}));
  function add(c){
    const row=group(c.label || c.name || '新列');
    row.open=!c.name;
    const field=input(row,'列字段名',c.name);
    const title=input(row,'列标题',c.label);
    const kind=select(row,'列类型',{string:'文本 / 选项',decimal:'精确金额',integer:'整数',date:'日期',boolean:'勾选',number:'数值'},c.kind);
    const options=input(row,'可选值',c.options?.join(','),'文本值，逗号分隔');
    const op=select(row,'计算方式',{'':'录入',copy:'跟随字段',lookup:'关联回填',multiply:'乘',add:'加',subtract:'减',divide:'除',percent:'百分比'},c.op);
    const left=input(row,'来源字段',c.left),right=input(row,'第二字段',c.right);
    const lookup=group('关联选择');
    lookup.open=!!c.source;
    const source=select(lookup,'选项数据源',{'':'未关联',...choices},c.source);
    const optionKey=input(lookup,'选项键',c.optionKey,'id'),optionLabel=input(lookup,'选项文案',c.optionLabel,'name');
    lookup.append(node('p','hint','可在后面的列选择关联回填，以此列为来源，第二字段填写接口属性名。'));
    row.append(lookup);
    const snapshot=input(row,'快照差异字段',c.snapshot,'关联回填 · 如 priceChange');
    const atMost=input(row,'不超过字段',c.atMost);
    const min=input(row,'最小值',c.min),max=input(row,'最大值',c.max);
    const precision=input(row,'计算精度',c.precision,'沿用表格','number');
    const rounding=select(row,'计算舍入',{half:'四舍五入',even:'中点取偶',truncate:'截断'},c.rounding);
    const flags=Object.entries({required:'必填',unique:'跨行唯一',total:'合计',readonly:'只读'}).map(([k,v])=>
      [k,select(row,v,{off:'否',on:'是'},c[k]?'on':'off')]);
    const read=()=>clean({...c,name:field.value.trim(),label:title.value.trim(),kind:kind.value,op:op.value,
      options:options.value?options.value.split(',').map(s=>s.trim()).filter(Boolean):undefined,
      left:left.value.trim(),right:right.value.trim(),snapshot:snapshot.value.trim(),source:source.value,optionKey:optionKey.value,optionLabel:optionLabel.value,atMost:atMost.value.trim(),min:min.value,max:max.value,precision:precision.value===''?undefined:Number(precision.value),
      rounding:rounding.value==='half'?undefined:rounding.value,
      ...Object.fromEntries(flags.map(([key,el])=>[key,el.value==='on' || undefined]))});
    entries.add(read);
    row.append(btn('移除明细列',()=>{entries.delete(read);row.remove();}));
    box.insertBefore(row,addButton);
  }
  box.append(addButton);
  initial.forEach(add);
  parent.append(box);
  return ()=>({columns:entries.size?Array.from(entries,read=>read()):undefined,
    incremental:incremental.value==='on' || undefined,
    uniqueBy:unique.value.trim()?unique.value.split(';').map(key=>key.split(',').map(s=>s.trim())):undefined});
}
