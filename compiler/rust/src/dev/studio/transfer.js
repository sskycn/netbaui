import {choose,labelled,node,post} from './controls.js';
import {dependencies,emit,order,parseModule} from './data-source.js';
import {encoder,decoder,escape} from './ranges.js';

// Visit references, never literals in API responses, dictionaries or state.
function references(bindings,events,key,id,path){
  const ref=v=>typeof v==='string'?v.replace(/^\$([\w-]+)/,(_,k)=>'$'+(['input','event','result'].includes(k)?k:key(k))):v;
  function steps(list){
    for(const a of list || []){
      if(a.when)a.when=key(a.when);
      if(a.kind==='call')a.target=path(a.target);
      else if(['request','refresh','cancel','set'].includes(a.kind))a.target=key(a.target);
      else if(['open','close','notify','validate'].includes(a.kind))a.target=id(a.target);
      if(a.targets)a.targets=a.targets.map(key);
      if(a.kind==='navigate' && typeof a.value==='string' && !a.value.startsWith('$')){
        a.value=a.value.replace(/\{([\w-]+)\}/g,(_,k)=>'{'+key(k)+'}');
      }
      if(a.value!=null)a.value=ref(a.value);
      for(const test of a.tests || []){
        test.value=ref(test.value);
        if(test.right)test.right=ref(test.right);
      }
      steps(a.then);steps(a.otherwise);
      for(const c of a.cases || [])steps(c.steps);
    }
  }
  for(const e of events){
    e.target=id(e.target);
    if(e.lock)e.lock=id(e.lock);
    if(e.when)e.when=key(e.when);
    for(const list of [e.steps,e.success,e.failure,e.finally])steps(list);
  }
  for(const b of bindings){
    b.target=id(b.target);
    for(const k of ['source','selection','lookup','fieldsFrom'])if(b[k])b[k]=key(b[k]);
    for(const c of b.columns || [])if(c.source)c.source=key(c.source);
  }
  return ref;
}

// Capture only the selected model and its transitive inputs. Keep executable
// code in normal modules and resolve their paths at insertion time.
export function componentData(text,part,from,relative){
  const {model}=parseModule(text);
  const {entry,classes,defaults,ids}=part;
  const inside=v=>ids.includes(v.target);
  const bindings=model.bindings.filter(inside),events=model.events.filter(inside);
  if(!bindings.length && !events.length)return;
  const needed=new Set();
  const id=k=>{
    if(!ids.includes(k))throw Error('组件依赖外部元素，请选择共同容器 · '+k);
    return k;
  };
  const path=p=>relative(entry,new URL(p,'https://project.invalid/'+from).pathname.slice(1));
  references(bindings,events,k=>{needed.add(k);return k;},id,path);
  const sorted=order(model.sources);
  for(const s of sorted.slice().reverse())if(needed.has(s.name)){
    if(s.pageTotal)needed.add(s.pageTotal);
    for(const k of dependencies(s))needed.add(k);
  }
  const sources=sorted.filter(s=>needed.has(s.name));
  for(const s of sources){
    if(s.owner)id(s.owner);
    for(const field of ['module','catalog'])if(s[field])s[field]=path(s[field]);
  }
  const local={sources,bindings,events};
  emit(local);
  return {version:1,ids,classes,defaults,model:local};
}

export async function transfer({from,fragment,names,doc,nl,tabs,tree,relative,ask,unit}){
  if(unit){
    if(unit.version!==1)throw Error('组件绑定版本不兼容');
    from=unit.entry;
    names=unit.names;
    fragment={ids:unit.ids,nodes:[]};
  }
  const changes=[],files=[],review=[],snapshots=new Map();
  const exists=entry=>tabs.has(entry) || tree.files.some(f=>f.entry===entry);
  async function read(entry){
    const tab=tabs.get(entry),file=tab || (exists(entry)?await post('work/read',{entry}):null);
    snapshots.set(entry,{tab,text:file?.text});
    return file;
  }
  const id=k=>{
    if(fragment.ids.includes(k))return names.get(k) || k;
    if(doc.ids.filter(v=>v===k).length===1)return k;
    throw new Error('缺少关联元素或 ID 重复 · '+k);
  };
  const resolve=(entry,path)=>decodeURIComponent(new URL(path,'https://local.invalid/'+entry).pathname.slice(1));
  const path=p=>{
    const file=resolve(from,p);
    if(!exists(file))throw new Error('找不到关联模块 · '+file);
    if(!review.some(n=>n.textContent==='引用模块 · '+file))review.push(node('p','','引用模块 · '+file));
    return relative(doc.entry,file);
  };
  for(const n of fragment.nodes.filter(n=>n.tag==='nb-use')){
    const src=n.attrs.src?.value;
    if(!n.copyOnly || !src || /[:?#\\]/.test(src) || !src.endsWith('.html'))throw new Error('请在源码中核对组件引用 · '+src);
    const entry=resolve(doc.entry,src);
    if(snapshots.has(entry))continue;
    const file=await read(entry);
    if(!file)throw new Error('找不到组件 · '+entry);
    const part=await post('work/scan',{entry,text:file.text});
    if(file.conflict || part.blocked || part.ids.length || part.nodes.some(v=>v.locked)){
      throw new Error('组件包含冲突、独立 ID 或受保护的内容，请在源码中核对 · '+entry);
    }
    review.push(node('p','','引用组件 · '+entry));
  }
  if(from===doc.entry)return {changes,files};
  for(const n of fragment.nodes)for(const [attr,{value}] of Object.entries(n.attrs || {})){
    if(!['src','poster','href'].includes(attr) || !value || /^(?:[\w+.-]+:|#|\/|\?)/.test(value))continue;
    const file=resolve(doc.entry,value);
    if(!exists(file) && (attr!=='href' || /\.[a-z0-9]+$/i.test(file)))throw new Error('找不到相对引用 · '+file);
  }
  const page=await read(from);
  if(!page)throw new Error('源页面已移动，请重新复制');
  const original=unit?{links:unit.links,styles:unit.styles,nodes:[]}:await post('work/scan',{entry:from,text:page.text});
  const classes=new Set(unit?.classes || fragment.nodes.flatMap(n=>n.attrs?.class?.value.split(/\s+/) || []).filter(Boolean));
  if(classes.size || fragment.ids.length){
    for(const link of original.links){
      if(!/^\.?\.?\//.test(link.href) && /[:?#]/.test(link.href))continue;
      const file=resolve(from,link.href);
      if(unit && !exists(file))throw Error('组件缺少样式 · '+file);
      if(!exists(file) || doc.links.some(v=>resolve(doc.entry,v.href)===file))continue;
      const href=relative(doc.entry,file);
      const box=choose(file,{skip:'保留目标样式',use:'引用整份样式表'},'skip',()=>{});
      review.push(labelled(file,box));
      files.push({style:box,tag:'<link rel="stylesheet" href="'+escape(href)+'"'+(link.media?' media="'+escape(link.media)+'"':'')+'>'});
    }
    for(const style of original.styles.filter(s=>s.plain)){
      const bytes=encoder.encode(style.text);
      for(const rule of await post('work/css',{text:style.text})){
        const match=/^([.#])([\w-]+)(:hover|:focus|:active|:disabled)?$/.exec(rule.selector);
        if(!match || !(match[1]==='.'?classes.has(match[2]):fragment.ids.includes(match[2])))continue;
        const selector=match[1]+(match[1]==='#'?id(match[2]):match[2])+(match[3] || '');
        if(doc.rules?.some(r=>r.selector===selector))continue;
        let css=decoder.decode(bytes.subarray(rule.start,rule.at+1));
        if(!css.startsWith(rule.selector) || !css.endsWith('}') || /url\s*\(|<\/style/i.test(css))continue;
        css=selector+css.slice(rule.selector.length);
        for(const scope of rule.scope.slice().reverse())css=scope+' { '+css+' }';
        if(/<\/style/i.test(css))continue;
        const box=choose(selector,{use:'复制规则',skip:'跳过'},'use',()=>{});
        review.push(labelled(css,box));
        files.push({style:box,tag:'<style>'+css+'</style>'});
      }
    }
  }
  const src=!unit && fragment.ids.length?await read(from+'.data.js'):null;
  const {model}=unit || parseModule(src?.text);
  if(unit)emit(model);
  const included=v=>fragment.ids.includes(v.target);
  const bindings=model.bindings.filter(included),events=model.events.filter(included);
  const needed=new Set(),mapping=new Map(),choices=new Map();
  references(bindings,events,k=>{needed.add(k);return k;},id,path);
  const entry=doc.entry+'.data.js',file=await read(entry);
  const dest=bindings.length || events.length?parseModule(file?.text):null;
  if(dest){
    const target=dest.model,ordered=order(model.sources);
    if(src?.conflict)throw new Error('请先处理源页面数据文件冲突');
    if(original.nodes.some(n=>n.tag==='script' && !n.attrs.src?.value?.endsWith('.data.js')))review.push(node('p','','页面脚本可能包含手写监听器，粘贴后请单独核对。'));
    const used=new Set([...target.sources,...ordered].map(s=>s.name));
    for(const s of ordered.slice().reverse())if(needed.has(s.name)){
      if(s.pageTotal)needed.add(s.pageTotal);
      for(const k of dependencies(s))needed.add(k);
    }
    review.unshift(node('p','',bindings.length+' 个绑定 · '+events.length+' 个事件。复用同名配置前请核对接口和作用域。'));
    const flows=new Set(target.events.map(e=>e.flow).filter(Boolean));
    const aliases=new Map();
    for(const e of events)if(e.flow){
      let k=e.flow,i=2;
      while(flows.has(k))k=e.flow.slice(0,70)+'_'+i++;
      flows.add(k);
      aliases.set(e.flow,k);
      e.flow=k;
    }
    function rebind(list){
      for(const a of list || []){
        if(a.kind==='reuse'){
          if(!aliases.has(a.target))throw Error('未包含公共流程 · '+a.target);
          a.target=aliases.get(a.target);
        }
        rebind(a.then);rebind(a.otherwise);
        for(const branch of a.cases || [])rebind(branch.steps);
      }
    }
    for(const e of events)for(const seq of [e.steps,e.success,e.failure,e.finally])rebind(seq);
    for(const s of ordered.filter(s=>needed.has(s.name))){
      if(s.owner)s.owner=id(s.owner);
      for(const field of ['module','catalog'])if(s[field])s[field]=path(s[field]);
      let next=s.name,i=2;
      if(target.sources.some(t=>t.name===next))do{next=s.name.slice(0,70)+'_'+i++;}while(used.has(next));
      used.add(next);
      const options={[next]:'复制为 '+next};
      for(const t of target.sources)if(t.type===s.type && !t.owner)options[t.name]='复用 '+t.name;
      const same=target.sources.find(t=>!t.owner && !s.module && !s.catalog && !dependencies(s).length && JSON.stringify(s)===JSON.stringify(t));
      const box=choose(s.name,options,unit?next:same?.name || next,()=>{});
      choices.set(s,{next,box});
      review.push(labelled(s.name,box));
    }
  }
  if(review.length && !await ask('跨页面依赖 · '+from,review,'粘贴'))return;
  for(const [p,s] of snapshots)if(tabs.get(p)!==s.tab || s.tab && s.tab.text!==s.text)throw new Error('关联文件已改变，请重新粘贴');
  const styles=files.splice(0).filter(v=>v.style.value==='use');
  if(styles.length){
    if(doc.head==null)throw new Error('页面缺少 head，请在源码中添加样式');
    changes.push({start:doc.head,end:doc.head,value:styles.map(v=>v.tag+nl).join('')});
  }
  if(dest){
    const target=dest.model;
    for(const [s,{box}] of choices)mapping.set(s.name,box.value);
    const key=k=>mapping.get(k) || k,identity=v=>v;
    const remap=references(bindings,events,key,identity,identity);
    for(const [s,{next,box}] of choices){
      if(next!==box.value)continue;
      s.name=next;
      if(s.from)s.from=key(s.from);
      if(s.pageTotal)s.pageTotal=key(s.pageTotal);
      for(const field of ['params','body'])if(s[field])for(const k of Object.keys(s[field]))s[field][k]=remap(s[field][k]);
      for(const field of ['page','filterValue','operand'])if(s[field])s[field]=remap(s[field]);
      for(const op of s.pipeline || [])if(op.operand)op.operand=remap(op.operand);
      target.sources.push(s);
    }
    target.bindings.push(...bindings);
    target.events.push(...events);
    const src='./'+entry.split('/').pop();
    const linked=doc.nodes.some(n=>n.tag==='script' && n.attrs.src?.value===src && n.attrs.type?.value==='module');
    const boot=doc.entry+'.boot.js';
    const gate=doc.nodes.some(n=>n.tag==='script' && n.attrs.src?.value==='./'+boot.split('/').pop());
    if(gate && (!file || !(await read(boot))?.text.includes("import('"+src+"')")))throw new Error('请先在受保护的目标页配置数据入口');
    if(file?.managed || file?.conflict || linked && !file || !linked && (dest.prefix || dest.suffix || doc.nodes.some(n=>n.tag==='script' && n.attrs.src?.value?.endsWith(entry.split('/').pop()))))throw new Error('请先核对目标页面模块引用');
    if(!linked && !gate)changes.push({start:doc.root,end:doc.root,value:nl+'<script type="module" src="'+escape(src)+'"></script>'+nl});
    files.push({sheet:{entry,text:file?.text || '',digest:file?.digest},create:!file,text:dest.prefix+emit(target).replaceAll('\n',dest.nl || nl)+dest.suffix});
  }
  return {changes,files};
}
