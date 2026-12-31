import {labelled,node,choose,post} from './controls.js';
import {encoder,decoder,splice,escape} from './ranges.js';
import {attribute} from './inspector.js';
import {variants} from './library.js';

const name=/^[a-z][a-z0-9_-]*$/;
const reference=/\{\{nb:([a-z][a-z0-9_-]*)\}\}/g;
const file=/^components\/(?:[\w-]+\/)*[\w-]+\.html$/;
const types={text:'文字',number:'数字',boolean:'布尔',slot:'插槽'};
const scan=text=>post('work/scan',{entry:'fragment.html',text});
function slice(raw,start,end){
  return decoder.decode(encoder.encode(raw).subarray(start,end));
}
function tag(src,params,body=''){
  return '<nb-use src="'+escape(src)+'"'+Object.entries(params).map(([k,v])=>' '+k+'="'+escape(v)+'"').join('')+'>'+body+'</nb-use>';
}
function check(type,value){
  if(type==='number' && !/^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ||
    type==='boolean' && !['true','false'].includes(value) ||
    type==='variant' && !/^[\w-]+$/.test(value))throw new Error('请检查参数值 · '+value);
}
export async function extract({n,source,model,ask,field,relative,key}){
  const part=model.nodes.filter(d=>d.tag && d.start>=n.start && d.end<=n.end);
  if(part.some(d=>d.locked || d.invalid || ['style','script','nb-layout','nb-use'].includes(d.tag) ||
    Object.keys(d.attrs).some(k=>/^(src|href|srcset|poster|action|on\w+)$/.test(k))) || /url\(|\{\{/.test(source)){
    throw new Error('含有脚本、动态内容或路径的片段请在源码中提取');
  }
  const path=field('components/'+n.tag+'.html');
  const inputs=[labelled('组件路径',path),node('p','','留空保留原文。参数默认值用于新实例，类型偏好保存在此浏览器。')];
  const fields=[];
  for(const d of part){
    const text=d.text;
    if(!text?.value.trim() || /[\r\n]/.test(text.value) || fields.length>=32)continue;
    const i=fields.length;
    const param=field(i?'':'label'),value=field(text.value);
    param.required=value.required=false;
    const type=choose('参数类型 '+(i+1),types,'text',()=>{});
    const box=node('div','param');
    box.append(labelled(i?'文本参数 '+(i+1):'文本参数',param),type,labelled('默认值 '+(i+1),value));
    inputs.push(box);
    fields.push({text,param,type,value,d});
  }
  const variant=part.find(d=>d.tag.startsWith('nb-') && d.attrs.variant?.value);
  if(variant){
    const param=field('variant');
    param.required=false;
    inputs.push(labelled('变体参数',param));
    fields.push({param,type:{value:'variant'},value:variant.attrs.variant,d:variant});
  }
  if(!await ask('提取组件',inputs,'创建草稿'))return;
  const entry=path.value.trim();
  if(!file.test(entry))throw new Error('请使用 components/ 下的 HTML 路径');
  const defaults=Object.create(null),params=Object.create(null),edits=[],slots=[];
  // Keep instance IDs stable so external bindings and scripts stay connected.
  const ids=new Map();
  for(const d of part){
    const id=d.attrs.id?.value;
    if(!id)continue;
    if(!/^[\w-]+$/.test(id) || model.ids.filter(v=>v===id).length!==1)throw new Error('请先检查元素 ID · '+id);
    const k='element-id-'+(ids.size+1);
    ids.set(id,'{{nb:'+k+'}}');
    params[k]=id;
    defaults[k]={type:'id',value:id};
  }
  for(const d of part)for(const [key,a] of Object.entries(d.attrs)){
    if(!/^(id|for|form|list|headers|popovertarget|aria-(labelledby|describedby|controls|owns|details|errormessage|activedescendant|flowto))$/.test(key))continue;
    const value=a.value.replace(/\S+/g,id=>ids.get(id) || id);
    if(value!==a.value)edits.push({start:a.start-n.start,end:a.end-n.start,value:key+'="'+escape(value)+'"'});
  }
  for(const {text,param,type,value,d} of fields){
    const k=param.value.trim();
    if(!k)continue;
    if(!name.test(k) || k==='src' || k in defaults)throw new Error('参数名应唯一，以小写字母开头，不能使用 src');
    const original=text?.value ?? d.attrs.variant.value;
    check(type.value,original);
    check(type.value,value.value);
    defaults[k]={type:type.value,value:value.value};
    let start=text?.start,end=text?.end,content='{{nb:'+k+'}}';
    if(!text){
      const a=d.attrs.variant;
      start=a.start;end=a.end;
      const literal=slice(source,start-n.start,end-n.start);
      const quote=/^([^=]+=\s*)(["'])([\s\S]*)\2$/.exec(literal);
      content=quote?quote[1]+quote[2]+content+quote[2]:'variant="'+content+'"';
    }
    if(type.value==='slot'){
      if(['nb-card','nb-dialog','nb-drawer','nb-page-header'].includes(d.tag))throw new Error('请在结构插槽内部添加普通文本容器');
      const fallback=original===value.value?slice(source,start-n.start,end-n.start):escape(value.value);
      content='<nb-slot name="'+k+'">'+fallback+'</nb-slot>';
      if(original!==value.value)slots.push(slotTag(k,original));
    }else params[k]=original;
    edits.push({start:start-n.start,end:end-n.start,value:content});
  }
  const template=splice(source,edits);
  return {entry,template,defaults,ids:[...ids.keys()],classes:[...new Set(part.flatMap(d=>d.attrs.class?.value.split(/\s+/) || []))],markup:tag(relative(model.entry,entry),params,slots.join('')),remember(notice){
    try{localStorage.setItem(key+'-params-'+entry,JSON.stringify(defaults));}
    catch{notice('无法保存参数偏好，组件源码已保留','warning');}
  }};
}

function path(from,src){
  if(!src || src.startsWith('//') || !/^[\w./-]+$/.test(src))throw new Error('请在源码中检查组件路径');
  const entry=new URL(src,'https://local.invalid/'+from).pathname.slice(1);
  if(!file.test(entry))throw new Error('只支持 components/ 下的静态组件');
  return entry;
}
function slots(doc){
  const result=new Map();
  for(const a of doc.nodes.filter(x=>x.tag==='nb-slot')){
    const k=a.attrs.name?.value || '';
    if(!a.staticTag || result.has(k) || k && !name.test(k))throw new Error('插槽名称重复或含动态内容');
    result.set(k,a);
  }
  return result;
}
function slotTag(k,value){
  return '<nb-slot'+(k?' name="'+k+'"':'')+'>'+escape(value)+'</nb-slot>';
}
async function supplies(body){
  const parsed=await scan(body);
  const groups=slots(parsed);
  let rest=body;
  if(groups.size){
    if([...groups.values()].some(s=>s.parent!=null))throw new Error('请在源码中编辑嵌套插槽');
    rest=splice(body,[...groups.values()].map(s=>({start:s.start,end:s.end,value:''})));
  }
  if(rest.trim()){
    if(groups.size)throw new Error('混合插槽请在源码中编辑');
    groups.set('',{inner:0,close:encoder.encode(body).length});
  }
  return groups;
}
export async function instance({t,n,cmd,entry,unit,ask,field,relative,openFile,tabs,project,key}){
  const raw=t.text;
  if(n)entry=path(t.entry,n.attrs.src?.value);
  if(entry===t.entry)throw new Error('不能嵌套当前组件自身');
  const {text}=tabs.get(entry) || await post('work/read',{entry});
  const doc=await scan(text);
  if(doc.blocked)throw new Error('请先修复组件源码');
  const owners=project.routes.filter(r=>r.dependencies?.includes(entry)).map(r=>r.entry);
  for(const tab of tabs.values()){
    if(tab.text.includes(relative(tab.entry,entry)) && !owners.includes(tab.entry))owners.push(tab.entry);
  }
  const info=[node('p','','定义 · '+entry),node('p','','修改定义会影响 · '+(owners.join('、') || '暂无已知依赖'))];
  const names=new Set([...text.matchAll(reference)].map(m=>m[1]));
  // Early extractions escaped the delimiters in ID attributes. The HTML
  // parser decodes them before expansion, so recover those parameters too.
  for(const m of text.matchAll(/(?:&#123;){2}nb:(element-id-\d+)(?:&#125;){2}/g))names.add(m[1]);
  const outlets=slots(doc);
  const body=n?slice(raw,n.inner,n.close):'';
  const provided=await supplies(body);
  const fields=new Map(),overrides=new Map();
  let defaults=unit?.defaults || {};
  if(!unit)try{defaults=JSON.parse(localStorage.getItem(key+'-params-'+entry) || '{}') || {};}catch{}
  const taken=new Set((await scan(raw)).ids);
  for(const k of names){
    if(k==='src')throw new Error('无效的参数名 src');
    const {type,value}=defaults[k] || {};
    let original=n?.attrs[k]?.value ?? value ?? '';
    if(/^element-id-\d+$/.test(k) && !n){
      const prefix=original || k;
      let i=2;
      while(!original || taken.has(original) || raw.includes('"'+original+'"') || raw.includes("'"+original+"'"))original=prefix+'-'+i++;
      taken.add(original);
    }
    const input=type==='boolean'?choose(k,{true:'true',false:'false'},original,()=>{}):field(original);
    input.required=false;
    if(type==='number'){input.type='number';input.step='any';}
    if(n && n.attrs[k]?.value!=null && input.value!==n.attrs[k].value)throw new Error('请在源码中编辑多行或类型不匹配的参数');
    if(type==='variant' || k==='variant'){
      const list=node('datalist','');
      list.id='instance-'+k;
      const target=doc.nodes.find(a=>a.attrs?.variant?.value==='{{nb:'+k+'}}');
      for(const v of variants(target?.tag))list.append(new Option(v,v));
      input.setAttribute('list',list.id);
      info.push(list);
    }
    info.push(labelled(k,input));
    fields.set(k,{input,type});
  }
  for(const [k,s] of outlets){
    const old=provided.get(k);
    const value=old?slice(body,old.inner,old.close):'';
    const input=field(value);
    input.required=false;
    input.placeholder=slice(text,s.inner,s.close).slice(0,100);
    if(/[<&\r\n]|\{\{/.test(value))input.readOnly=true;
    info.push(labelled('插槽 '+(k || '默认')+(input.readOnly?' · 保留源码':''),input));
    overrides.set(k,{input,old,value});
  }
  const detach=cmd==='detach';
  if(detach)info.push(node('p','','将静态内容复制到当前页面，后续不再跟随定义更新。'));
  const answer=await ask('组件实例',info,detach?'解除关联':n?'更新实例':'插入组件',[['edit','编辑源码']]);
  if(answer==='edit')return void openFile(entry);
  if(!answer)return;
  if(n && !detach && !fields.size && !overrides.size)return;
  const live=tabs.get(entry) || await post('work/read',{entry});
  if(live.text!==text)throw new Error('组件定义已改变，请重试');
  const params=Object.create(null),changes=[],slotEdits=[],materialized=new Map();
  for(const [k,{input,type}] of fields){
    const value=params[k]=input.value;
    check(type,value);
    if(/^element-id-\d+$/.test(k) && (!/^[\w-]+$/.test(value) || n && n.attrs[k]?.value!==value || !n && (raw.includes('"'+value+'"') || raw.includes("'"+value+"'"))))throw new Error('请保留原 ID 或为新实例设置唯一 ID');
    if(n && n.attrs[k]?.value!==value){
      const a=attribute(n,k,value,raw);
      if(!value)a.value=(n.attrs[k]?'':' ')+k+'=""';
      changes.push(a);
    }
  }
  for(const [k,{input,old,value}] of overrides){
    if(old)materialized.set(k,value);
    if(input.value===value || input.readOnly)continue;
    const next=escape(input.value);
    materialized.set(k,next);
    if(old)slotEdits.push({start:old.inner,end:old.close,value:next});
    else slotEdits.push({start:encoder.encode(body).length,end:encoder.encode(body).length,value:slotTag(k,input.value)});
  }
  if(detach){
    // Only inline literal text or a quoted variant. Relative assets, raw
    // elements, unknown outlets and dynamic contexts must keep their owner.
    if(doc.styles.length || doc.links.length || /<%|\$\{|url\(|^---|<!(?!-)|<(?:script|style|head|html|body|template|iframe|object|nb-layout|nb-include)\b/i.test(text) ||
      [...provided.keys()].some(k=>!outlets.has(k)))throw new Error('请在源码中解除包含动态内容或路径的组件');
    // Replace parameters with equal-length neutral tokens to let SWC
    // validate every opening tag before substituting any user values.
    const masked=text.replace(reference,s=>'x'.repeat(s.length));
    const verified=await scan(masked);
    if(verified.blocked || verified.nodes.length!==doc.nodes.length || /\{\{/.test(masked))throw new Error('请在源码中检查动态表达式');
    const edits=[];
    for(const [i,a] of doc.nodes.entries()){
      if(!a.tag)continue;
      const parsed=verified.nodes[i];
      if(!parsed.staticTag || a.start!==parsed.start || a.end!==parsed.end || a.tag!==parsed.tag ||
        Object.entries(a.attrs).some(([k,v])=>v.value.includes('{{') && !(k==='variant' && /^\{\{nb:[a-z][\w-]*\}\}$/.test(v.value)))){
        throw new Error('请在源码中检查属性绑定');
      }
      if(a.tag==='nb-slot'){
        if(['nb-card','nb-dialog','nb-drawer','nb-page-header'].includes(doc.nodes[a.parent]?.tag) ||
          /<|\{\{/.test(slice(text,a.inner,a.close)))throw new Error('结构插槽请在源码中解除');
        edits.push({start:a.start,end:a.end,value:materialized.get(a.attrs.name?.value || '') ?? slice(text,a.inner,a.close)});
      }else if(a.tag==='nb-use' && a.staticTag && a.inner===a.close){
        const nested=path(entry,a.attrs.src?.value);
        if(nested===t.entry)throw new Error('检测到组件循环引用');
        edits.push(attribute(a,'src',relative(t.entry,nested),text));
      }else if(parsed.invalid || Object.keys(a.attrs).some(k=>/^(src|href|srcset|poster|action|style|on\w+)$/.test(k))){
        throw new Error('请在源码中解除复杂组件');
      }
    }
    if([...materialized.values()].some(value=>/\{\{|\$\{|<%/.test(value)))throw new Error('动态插槽请在源码中解除');
    const literal=splice(text,edits).replace(/\r?\n$/,'');
    if(/<!--[^]*?\{\{nb:/.test(literal))throw new Error('请保留注释并在源码中解除关联');
    return literal.replace(reference,(all,k,i)=>{
      const head=literal.slice(0,i);
      if(!Object.hasOwn(params,k) || head.lastIndexOf('<')>head.lastIndexOf('>') && !/\svariant\s*=\s*["']$/.test(head))throw new Error('请在源码中检查属性绑定');
      return escape(params[k]).replaceAll("'",'&#39;');
    });
  }
  const next=splice(body,slotEdits);
  if(!n){
    const source=tag(relative(t.entry,entry),params,next);
    if(!unit)return source;
    const names=new Map(unit.ids.map((id,i)=>[id,params['element-id-'+(i+1)]]));
    if(new Set(names.values()).size!==names.size || [...names.values()].some(id=>!id))throw Error('请核对实例 ID 参数');
    return {source,unit:{...unit,names,entry}};
  }
  if(next!==body)changes.push({start:n.inner,end:n.close,value:next});
  return splice(slice(raw,n.start,n.end),changes.map(c=>({...c,start:c.start-n.start,end:c.end-n.start})));
}
