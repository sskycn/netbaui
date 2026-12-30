import {node,labelled,choose,post} from './controls.js';
import {debuggerCode,emit,parseModule,secret,validate} from './data-source.js';
import {splice,escape} from './ranges.js';

const samples=new Map(),mocks=new Map();
const testEnv=new Map();
const sourceKinds={state:'页面变量',json:'静态 JSON',api:'API 请求',derived:'计算 / 转换',query:'查询参数',path:'路径参数',rendered:'页面初始 JSON',shared:'应用 State',resource:'项目 Resource'};
const bindingKinds={text:'文本',value:'表单双向值',form:'表单回填',repeat:'重复表单行',src:'图片',href:'链接',show:'条件显示',attr:'属性',style:'样式',list:'循环 / 菜单',options:'选择项',table:'数据表格',loading:'加载中',empty:'空数据',error:'错误',retry:'重试按钮'};
const actionKinds={set:'设置变量',request:'调用接口',refresh:'刷新数据',cancel:'取消请求',validate:'表单校验',open:'打开弹窗',close:'关闭弹窗',message:'消息提示',navigate:'跳转页面',call:'JS / TS 函数'};
const methods=Object.fromEntries(['GET','POST','PUT','PATCH','DELETE'].map(v=>[v,v]));
const btn=(title,run)=>{
  const el=node('button','',title);
  el.type='button';
  el.onclick=run;
  return el;
};
function group(label){
  const d=node('details','');
  d.append(node('summary','',label));
  return d;
}
function input(parent,label,value='',placeholder='',type='text'){
  const el=node(type==='json'?'textarea':'input','');
  if(type!=='json')el.type=type;
  el.value=value;
  el.placeholder=placeholder;
  el.autocomplete='off';
  el.setAttribute('aria-label',label);
  parent.append(labelled(label,el));
  return el;
}
function select(parent,label,items,v,callback=()=>{}){
  const el=choose(label,items,v ?? Object.keys(items)[0],callback);
  parent.append(labelled(label,el));
  return el;
}
function json(parent,label,v,hint='{}'){
  return input(parent,label,v===undefined?'':JSON.stringify(v,null,2),hint,'json');
}
const parse=el=>el.value.trim()?JSON.parse(el.value):undefined;
const clean=object=>Object.fromEntries(Object.entries(object).filter(([,v])=>v!==undefined && v!==''));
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
function dataPath(entry){return entry+'.data.js';}
const srcFor=entry=>'./'+dataPath(entry).split('/').pop();
const moduleTag=(model,entry)=>model.nodes.find(n=>n.tag==='script' && n.attrs.src?.value===srcFor(entry) && n.attrs.type?.value==='module');
const sampleKey=(entry,name)=>entry+'\n'+name;
// Instrument only the standard adapter import in the temporary build. A
// project with a different entry contract keeps its own request handling.
export async function previewEdits(tab,tree,tabs,edits,project){
  const debug={origin:location.origin,mocks:new Map()};
  const page=Object.values(project.pages || {}).find(p=>tab.entry===tree.pages+'/'+p.slug+'/index.html');
  const entries=[dataPath(tab.entry)];
  if(page)entries.push('scripts/'+page.slug+'.js');
  for(const entry of entries){
    if(!tabs.has(entry) && !tree.files.some(f=>f.entry===entry))continue;
    const file=tabs.get(entry) || await post('work/read',{entry});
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
async function readResponse(response){
  if(!response.body)return null;
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let size=0,text='';
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if((size+=value.byteLength)>1048576){
      await reader.cancel();
      throw new Error('响应超过 1 MiB');
    }
    text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();
  return text?JSON.parse(text):null;
}
export async function editData({tab,doc,n,tree,tabs,project,ask,commit,initial}){
  if(tab.managed || doc.blocked || doc.root==null || n?.invalid || n?.locked)throw new Error('请选择可编辑的静态页面或元素');
  const entry=dataPath(tab.entry),before=tab.text;
  if(!/^[\w.-]+$/.test(entry.split('/').pop()))throw new Error('请使用简单的页面文件名');
  const previous=tabs.get(entry);
  const file=previous || (tree.files.some(f=>f.entry===entry)?await post('work/read',{entry}):null);
  const original=file?.text;
  const {model,prefix,suffix,nl}=parseModule(original);
  const {sources,bindings,events}=model;
  const linked=moduleTag(doc,tab.entry);
  if(file?.managed || !!linked!==!!file && (!file || bindings.length || events.length || prefix || suffix))throw new Error('同名模块与页面引用不一致，请先检查源码');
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
      add.disabled=items!==sources && !target;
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
    const read=items===sources?sourceForm(item || {}):items===bindings?bindingForm(item || {target}):eventForm(item || {target});
    save=()=>{
      const value=read();
      const key=items===sources?'sources':items===events?'events':'bindings';
      const proposed={...model,[key]:item?items.map(v=>v===item?value:v):[...items,value]};
      validate(proposed);
      if(items===bindings){
        const el=value.target===target?n:doc.nodes.find(el=>el.attrs.id?.value===value.target);
        const tags={options:['select'],table:['table'],repeat:['form'],form:['form'],src:['img','source'],href:['a','area'],value:['input','textarea','select']};
        if(!el || el.locked || tags[value.kind] && !tags[value.kind].includes(el.tag))throw new Error('元素不支持此绑定，请核对目标与类型');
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
        const compute=select(box,'计算方式',{raw:'原值',count:'计数',sum:'求和',not:'取反'},s.compute);
        const groupBox=group('过滤、排序、分页和投影');
        const filter=input(groupBox,'过滤字段',s.filter,'name');
        const filterValue=input(groupBox,'包含',s.filterValue,'$search');
        const sort=input(groupBox,'排序字段',s.sort);
        const direction=select(groupBox,'排序方向',{asc:'升序',desc:'降序'},s.desc?'desc':'asc');
        const size=input(groupBox,'每页数量',s.size,'不分页','number');
        const page=input(groupBox,'页码',s.page,'$page');
        const project=input(groupBox,'提取列',s.select,'price');
        box.append(groupBox);
        read=()=>({from:from.value,path:path.value,compute:compute.value,filter:filter.value,filterValue:filterValue.value,sort:sort.value,desc:direction.value==='desc',size:+size.value || undefined,page:page.value,select:project.value});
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
    return ()=>clean({name:name.value.trim(),type:kind.value,...read()});
  }
  function apiForm(box,s,name){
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
        const example=Object.fromEntries((o.kind==='list'?g.columns:o.fields.filter(f=>f.place==='output')).map(f=>[f.name,f.label]));
        remember(samples,sampleKey(entry,name.value),shape(o.kind==='list'?[example]:example));
        for(const [el,place] of [[params,'query'],[body,'body']]){
          if(el.value.trim())continue;
          const fields=o.fields.filter(f=>f.place===place && f.required && !f.writeOnly);
          const keys=fields.map(f=>f.name);
          if(place==='query')for(const match of o.path.matchAll(/\{([\w-]+)\}/g))keys.push(match[1]);
          if(keys.length)el.value=JSON.stringify(Object.fromEntries(keys.map(k=>[k,'$'+k])));
        }
        spec.open=false;
      }));
      pick();
    }
    spec.append(btn('解析接口文档',async()=>{
      try{
        const data=await post('document',file.files[0] || {url:address.value});
        load(data.groups,data.warnings);
      }catch(e){error.textContent=e.message;}
    }),imports);
    if(Object.keys(project.pages || {}).length)load(Object.values(project.pages));
    const read=()=>clean({url:url.value.trim(),method:method.value,path:path.value.trim(),manual:timing.value==='manual',params:parse(params),headers:parse(headers),body:parse(body),maxAge:+maxAge.value,module:module.value,exported:module.value?exported.value:''});
    const test=group('接口测试与 Mock · 仅本窗口');
    const base=input(test,'测试环境',testEnv.get('base'),'https://api.example.com');
    const vars=json(test,'测试变量',undefined,'{"id":1}');
    const auth=select(test,'测试认证',{none:'不使用',bearer:'Bearer',header:'自定义标头'});
    const key=input(test,'标头名称','','X-API-Key');
    const token=input(test,'临时凭据','','仅用于本次测试','password');
    const mock=json(test,'模拟响应',mocks.get(sampleKey(entry,name.value)));
    const result=node('pre','hint'),tree=node('div','field-tree');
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
      remember(mocks,k,data);show(data,'仅数据调试使用');
    })),btn('发送测试请求',async()=>{
      request?.abort();
      const controller=request=new AbortController();
      try{
        const api=read(),values=parse(vars) || {};
        const map=obj=>Object.fromEntries(Object.entries(obj || {}).map(([k,v])=>[k,typeof v==='string' && v.startsWith('$')?values[v.slice(1)]:v]));
        const query=map(api.params);
        const host=new URL(base.value);
        if(!['http:','https:'].includes(host.protocol) || host.username || host.password || host.origin===location.origin || !/^\/(?!\/)/.test(api.url))throw new Error('请输入独立的测试环境与相对接口路径');
        const u=new URL(api.url.replace(/\{([\w-]+)\}/g,(_,k)=>{
          if(query[k]==null)throw new Error('缺少参数 '+k);
          const id=query[k];delete query[k];return encodeURIComponent(id);
        }),host);
        if(u.origin!==host.origin)throw new Error('非法地址');
        for(const [k,v] of Object.entries(query))if(v!=null)u.searchParams.set(k,v);
        if(api.method!=='GET' && !confirm('向 '+u.origin+u.pathname+' 发送真实的 '+api.method+' 请求？'))return;
        testEnv.set('base',host.origin);
        const h=new Headers(api.headers);
        if(auth.value==='bearer')h.set('Authorization','Bearer '+token.value);
        if(auth.value==='header')h.set(key.value,token.value);
        if(api.body)h.set('Content-Type','application/json');
        token.value='';
        const r=await fetch(u,{signal:controller.signal,method:api.method,headers:h,body:api.method!=='GET' && api.body?JSON.stringify(map(api.body)):undefined,credentials:'omit',redirect:'error'});
        const data=await readResponse(r);
        if(!controller.signal.aborted)show(data,'HTTP '+r.status);
      }catch(e){if(!controller.signal.aborted)result.textContent='测试失败 · '+e.message;}
    }),btn('取消请求',()=>request?.abort()),result,tree);
    box.append(test);
    return read;
  }
  function bindingForm(b){
    editor.append(node('h3','',b.target+' · 数据绑定'));
    const source=select(editor,'绑定数据源',choices(),b.source,draw);
    const type=select(editor,'绑定方式',bindingKinds,b.kind,draw);
    const path=input(editor,'绑定路径',b.path,'留空表示整个值');
    const types=node('div',''),tree=node('div','field-tree');
    editor.append(types,tree);
    let key,label;
    const extra=group('字典映射与关联查询');
    const dictionary=json(extra,'字典映射',b.dictionary,'{"1":"上架","0":"下架"}');
    const lookup=select(extra,'关联数据源',{'':'无',...choices()},b.lookup,draw);
    editor.append(extra);
    function draw(){
      tree.replaceChildren();
      types.replaceChildren();
      const s=sources.find(item=>item.name===source.value);
      const data=s?.value ?? samples.get(sampleKey(entry,source.value));
      if(data!=null){
        tree.append(node('h3','','选择字段'));
        fields(tree,data,p=>{path.value=p;});
      }
      const collection=['list','options'].includes(type.value);
      const caption=({attr:'属性名称',style:'样式属性',table:'列字段',repeat:'重复字段',list:'链接字段',options:'值字段'})[type.value];
      key=caption || lookup.value?input(types,caption || '关联键',b.key,['table','repeat'].includes(type.value)?'id,name,price':'id'):null;
      label=collection || lookup.value?input(types,'显示字段',b.label,'name'):null;
    }
    draw();
    return ()=>clean({source:source.value,target:b.target,kind:type.value,path:path.value.trim(),key:key?.value,label:label?.value,dictionary:parse(dictionary),lookup:lookup.value});
  }
  function eventForm(e){
    editor.append(node('h3','',e.target+' · 事件与动作'));
    const on=select(editor,'触发事件',{click:'点击',input:'输入',change:'选择 / 修改',submit:'提交',load:'页面加载','nb:change':'组件变更'},e.on);
    const when=select(editor,'执行条件',{'':'始终执行',...choices()},e.when);
    editor.append(node('p','','按顺序等待每个动作。可输入 $input、$变量名、$result 或 $result.字段。'));
    const groups={};
    for(const [groupKey,title] of [['steps','执行'],['success','成功'],['failure','失败']]){
      const holder=group(title),steps=groups[groupKey]=[];
      function add(a={}){
        const line=node('div','step-line');
        const kind=select(line,'动作',actionKinds,a.kind,draw);
        const data=node('div','');
        let target,arg;
        function draw(){
          data.replaceChildren();
          const type=kind.value;
          const source=['request','refresh','cancel','set'].includes(type);
          target=source?select(data,'目标数据源',choices(),a.target):['message','navigate'].includes(type)?null:input(data,type==='call'?'模块路径':'元素 ID',a.target || (type==='call'?'':e.target));
          arg=['message','navigate','call','set'].includes(type)?input(data,type==='call'?'导出函数':'动作值',a.value,type==='navigate'?'./detail.html?id={id}':'$input'):null;
        }
        draw();
        const read=()=>clean({kind:kind.value,target:target?.value,value:arg?.value});
        steps.push(read);
        line.append(data,btn('移除',()=>{steps.splice(steps.indexOf(read),1);line.remove();}));
        holder.insertBefore(line,append);
      }
      const append=btn('添加'+title+'动作',()=>add());
      holder.append(append);
      for(const a of e[groupKey] || (groupKey==='steps'?[{}]:[]))add(a);
      holder.open=!!steps.length;
      editor.append(holder);
    }
    return ()=>clean({target:e.target,on:on.value,when:when.value,...Object.fromEntries(Object.entries(groups).map(([k,steps])=>[k,steps.map(read=>read())]))});
  }

  const matching=items=>items.find(item=>item.target===target);
  if(initial==='event')open(events,matching(events));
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
  if(!linked && !detach)changes.push({start:doc.root,end:doc.root,value:newline+'<script type="module" src="'+escape(srcFor(tab.entry))+'"></script>'+newline});
  const text=prefix+emit(model).replaceAll('\n',nl || newline)+suffix;
  commit({entry,file,html:splice(before,changes),text});
}
