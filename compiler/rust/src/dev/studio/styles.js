import {post,node,choose,labelled,action} from './controls.js';
import {splice,encoder,decoder} from './ranges.js';
import {attribute} from './inspector.js';

import {variants} from './library.js';
import {layoutPanel} from './layout.js';

const cache=new Map();
let scope='',state='',choice='';
const states=[':hover',':focus',':active',':disabled'];
const length=s=>encoder.encode(s).length;

export async function indexStyles(doc,read,notice){
  const sheets=[];
  for(const link of doc.links){
    const file=await read(link.href);
    if(file)sheets.push({...file,start:0,at:link.at,media:link.media,plain:!file.managed && !link.media});
  }
  sheets.push(...doc.styles);
  sheets.sort((a,b)=>(a.at ?? a.start)-(b.at ?? b.start));
  for(const sheet of sheets){
    // Inline sheets retain their SWC index only for proven local edits.
    if(!sheet.entry && sheet.plain && sheet.rules)continue;
    const key=sheet.entry || sheet.start;
    if(cache.get(key)?.text===sheet.text){sheet.rules=cache.get(key).rules;continue;}
    try{
      sheet.rules=await post('work/css',{text:sheet.text});
      if(cache.size>=16)cache.delete(cache.keys().next().value);
      cache.set(key,{text:sheet.text,rules:sheet.rules});
    }catch(e){sheet.rules=[];sheet.plain=false;notice('样式仅可在源码中修改 · '+e.message,'warning');}
  }
  doc.sheets=sheets;
  doc.rules=sheets.flatMap(sheet=>sheet.rules.map(r=>({...r,sheet})));
}

// A same-unit numeric replacement at a known SWC declaration value
// cannot move offsets if the UTF-8 length stays equal. Never mutate the
// shared parse cache. Reparse other values, comments and structural edits.
export function reviseSheet(sheet,edit){
  const start=edit.start-sheet.start,end=edit.end-sheet.start;
  const next={...sheet,end:sheet.end+length(edit.value)-(end-start),
    text:splice(sheet.text,[{start,end,value:edit.value}]),rules:null};
  if(next.end!==sheet.end || !sheet.rules)return next;
  const numeric=/^-?\d+(?:\.\d+)?([a-zA-Z]+|%)?$/;
  const match=numeric.exec(edit.value);
  if(!match)return next;
  const index=sheet.rules.findIndex(r=>r.start<=start && end<=r.at);
  const rule=sheet.rules[index];
  const field=rule?.fields.find(f=>f.from===start && f.to===end && !f.comment);
  const prior=field && numeric.exec(field.value);
  if(!prior || prior[1]!==match[1])return next;
  next.rules=sheet.rules.slice();
  next.rules[index]={...rule,fields:rule.fields.map(f=>f===field?{...field,value:edit.value}:f)};
  return next;
}

function widths(doc){
  const result={'':'所有设备','900':'平板及以下','600':'手机'};
  for(const r of doc.rules){
    const q=scopeOf(r);
    if(q)result[q]=/^\d+$/.test(q)?q+' px 及以下':q;
  }
  try{for(const w of JSON.parse(localStorage.getItem(doc.key+'-widths') || '[]'))if(/^\d{2,4}$/.test(w))result[w]=w+' px 及以下';}catch{}
  return result;
}
function media(value){
  return value?/^\d+$/.test(value)?'@media (max-width: '+value+'px)':'@media '+value:'';
}
function scopeOf(r){
  if(!r.scope.length)return '';
  if(r.scope.length!==1 || !/^@media\b/i.test(r.scope[0]))return null;
  const q=r.scope[0].slice(6).trim();
  return /^\(\s*max-width\s*:\s*(\d+)px\s*\)$/i.exec(q)?.[1] || q;
}
function context(n,doc,raw){
  const classes=(n.attrs.class?.value || '').split(/\s+/).filter(Boolean);
  const names=classes.map(c=>'.'+CSS.escape(c));
  if(n.attrs.id?.value)names.unshift('#'+CSS.escape(n.attrs.id.value));
  const matches=doc.rules.filter(r=>{
    if(!r.sheet.plain || scopeOf(r)===null)return false;
    return names.some(s=>r.selector===s || states.some(p=>r.selector===s+p));
  });
  const choices=matches.filter(r=>scopeOf(r)===scope && names.includes(r.selector.slice(0,r.selector.length-state.length)) && r.selector.endsWith(state));
  const key=r=>(r.sheet.entry || '页面样式')+' · '+r.selector+' @ '+(r.sheet.start+r.start);
  const selected=choice==='local'?null:choices.find(r=>key(r)===choice) || choices.at(-1);
  const existing=matches.findLast(r=>names.includes(r.selector));
  let name=choice!=='local' && classes.find(c=>c.startsWith('page-'+n.tag+'-') && /^page-[\w-]+-\d+$/.test(c));
  let number=0;
  if(!name)do{name='page-'+n.tag+'-'+(++number);}while(raw.includes(name) || doc.rules.some(r=>r.selector.startsWith('.'+name)));
  const selector=selected?.selector || (choice!=='local' && existing?existing.selector:'.'+name)+state;
  const sheet=selected?.sheet || (choice!=='local' && existing?.sheet) || doc.sheets.findLast(s=>!s.entry && s.plain);
  return {selected,sheet,key,selector,name,classes,choices};
}

export function writeStyle(n,doc,raw,properties,change,notice,font,override){
  const batch=override?[n]:doc.selection || [n];
  let {selected,sheet,selector,classes,name}=context(n,doc,raw);
  if(override?.selector)({selected,sheet,selector}=override);
  const changes=[],edits=[];
  if(batch.length>1){
    const shared=classes.find(c=>/^page-group-\d+$/.test(c) && batch.every(item=>item.el.classList.contains(c)));
    if(shared){
      name=shared;
      selector='.'+name+state;
      selected=doc.rules.findLast(r=>r.sheet.plain && scopeOf(r)===scope && r.selector===selector);
      sheet=selected?.sheet || doc.sheets.findLast(s=>!s.entry && s.plain);
    }else{
      selected=null;
      sheet=doc.sheets.findLast(s=>!s.entry && s.plain);
      let i=1;
      while(raw.includes('page-group-'+i) || doc.rules.some(r=>r.selector.startsWith('.page-group-'+i)))i++;
      name='page-group-'+i;
      selector='.'+name+state;
    }
  }
  const nl=(sheet?.text || raw).includes('\r\n')?'\r\n':'\n';
  if(font)changes.push({start:doc.head,end:doc.head,value:'<style>'+nl+font+nl+'</style>'+nl});
  const extra=[];
  for(const [prop,input] of Object.entries(properties)){
    const value=input.trim();
    if(prop==='display' && value==='none')notice('可在结构树里重新选中隐藏的元素');
    if(value && (/[;{}<>\\@]|url\s*\(|\/\*/i.test(value) || !CSS.supports(prop,value)))return notice('请检查 '+prop+' 的 CSS 值','warning');
    const field=selected?.fields.findLast(f=>f.name===prop);
    if(!field){if(value)extra.push(prop+': '+value+';');continue;}
    if(field.value===value)continue;
    if((field.comment && !value) || field.value.includes('/*'))return notice('声明含有注释，请在源码中编辑','warning');
    edits.push(value?{start:field.from,end:field.to,value}:{start:field.start,end:field.end,value:''});
  }
  if(extra.length){
    if(selected){
      const at=selected.at;
      const before=decoder.decode(encoder.encode(sheet.text).subarray(0,at));
      const prefix=before.trimEnd().endsWith(';') || !selected.fields.length?'':';';
      const gap=before.slice(before.lastIndexOf('{')).includes('\n')?nl+'  ':' ';
      edits.push({start:at,end:at,value:prefix+gap+extra.join(gap)+gap.trimEnd()});
    }else{
      if(!override?.selector && selector==='.'+name+state){
        for(const item of batch){
          const old=item.attrs.class?.value || '';
          if(!old.split(/\s+/).includes(name))changes.push(attribute(item,'class',(old+' '+name).trim(),raw));
        }
      }
      const rule=selector+' { '+extra.join(' ')+' }';
      const css=scope && !override?.selector?media(scope)+' { '+rule+' }':rule;
      if(sheet){
        const at=length(sheet.text);
        edits.push({start:at,end:at,value:nl+css+nl});
      }else if(doc.head!=null)changes.push({start:doc.head,end:doc.head,value:'<style>'+nl+css+nl+'</style>'+nl});
      else return notice('页面片段缺少可写样式表','warning');
    }
  }
  if(choice==='local' && extra.length)choice='';
  if(sheet?.entry && edits.length){
    const text=splice(sheet.text,edits);
    doc.batch(changes,[{sheet,text}]);
  }else{
    if(edits.length)changes.push(...edits.map(e=>({...e,start:sheet.start+e.start,end:sheet.start+e.end})));
    if(changes.length) change(changes);
  }
}

export function stylePanel(view,n,doc,raw,change,notice,groups,details,input){
  const panel=node('div','style-panel');
  function refresh(){
    panel.remove();
    stylePanel(view,n,doc,raw,change,notice,groups,details,input);
  }
  const options=widths(doc);
  if(!(scope in options))scope='';
  const {selected,key,choices,selector}=context(n,doc,raw);
  panel.append(labelled('生效范围',choose('生效范围',options,scope,v=>{scope=v;choice='';refresh();})),
    labelled('状态',choose('样式状态',{'':'基础',':hover':'Hover',':focus':'Focus',':active':'Active',':disabled':'Disabled'},state,v=>{state=v;choice='';refresh();})));
  const bp=action('添加断点',()=>{
    const value=prompt('项目断点最大宽度（px）','1024');
    if(!value || !/^\d{2,4}$/.test(value))return;
    try{
      const k=doc.key+'-widths';
      const list=new Set(JSON.parse(localStorage.getItem(k) || '[]'));
      list.add(value);
      localStorage.setItem(k,JSON.stringify([...list]));
    }catch{notice('断点偏好无法保存','warning');}
    scope=value;choice='';refresh();
  });
  panel.append(bp);
  if(choices.length){
    panel.append(labelled('编辑规则',choose('编辑规则',Object.fromEntries([['local','新建独立类'],...choices.map(r=>[key(r),key(r)])]),selected?key(selected):'local',v=>{choice=v;refresh();})));
  }
  const declared=prop=>selected?.fields.findLast(f=>f.name===prop)?.value || '';
  doc.declared=declared;
  const count=doc.selection.length;
  panel.append(node('p','hint',count>1?'批量调整 '+count+' 个元素':selector+' · '+(selected?.sheet.entry || '页面样式')));
  const computed=n.el.ownerDocument.defaultView.getComputedStyle(n.el);
  const trace=details('样式来源');
  for(const r of doc.rules){
    let match=false;
    try{match=n.el.matches(r.selector) || r===selected;}catch{}
    if(!match)continue;
    const origin=r.sheet.entry || doc.entry;
    const button=action(r.selector+' · '+origin,()=>doc.source(r.sheet,r.start));
    const media=r.scope.concat(r.sheet.media || []).join(' ');
    trace.append(button,node('p','hint',(media?media+' · ':'')+r.fields.map(d=>d.name+': '+d.value+(d.important?' !important':'')).join(' · ')));
  }
  if(trace.childElementCount>1)panel.append(trace);
  const box=details('盒模型');
  const padding=node('div','padding-box','Padding '+computed.padding);
  padding.append(node('div','content-box',computed.width+' × '+computed.height));
  const margin=node('div','margin-box','Margin '+computed.margin);
  margin.append(padding);
  box.append(margin);
  panel.append(box);
  design(panel,n,doc,raw,change,notice,details,input,bp);
  if(n.attrs.style)panel.append(node('p','hint','内联样式可能覆盖规则，请在源码中检查。'));
  if(selected)panel.append(node('p','hint','修改此规则会影响所有匹配元素。清空属性值可移除声明。'));
  const inherited=new Set(['color','line-height','font-family','font-weight','font-size','text-align']);
  const vars=doc.rules.flatMap(r=>r.fields.filter(f=>f.name.startsWith('--')).map(f=>'var('+f.name+')'));
  const commit=props=>writeStyle(n,doc,raw,props,change,notice);
  layoutPanel(panel,n,doc,computed,declared,commit,details,input,notice);
  const apply=(prop,value)=>commit({[prop]:value});
  for(const [title,fields] of groups){
    const group=details(title);
    for(let [prop,label,values] of fields){
      const f=selected?.fields.findLast(d=>d.name===prop);
      if(!values && ['color','background'].includes(prop))values=['primary','surface','text','text-secondary','border'].map(c=>'var(--nb-color-'+c+')');
      if(!values && ['gap','margin','padding'].includes(prop))values=[1,2,3,4,6,8].map(i=>'var(--nb-space-'+i+')');
      if(Array.isArray(values))values=[...new Set([...values,...vars])];
      const line=input(label,f?.value || '',v=>apply(prop,v),values);
      const control=line.querySelector('input,select');
      const actual=computed.getPropertyValue(prop);
      const from=f?key(selected):inherited.has(prop) && n.el.parentElement && getComputedStyle(n.el.parentElement).getPropertyValue(prop)===actual?'可能继承自父级':'计算样式';
      line.title=from+' · '+actual+(f?.important?' · !important':'');
      if(control.tagName==='INPUT')control.placeholder=actual;
      if(f && !state && f.value!==actual)line.title+=' · 计算值与声明不同，可能被覆盖';
      group.append(line);
    }
    panel.append(group);
  }
  view.append(panel);
}

const systemTokens={
  'color-primary':'主色','color-text':'文字','color-bg':'背景','color-surface':'表面','color-border':'边框',
  'font-family':'字体族','font-size-md':'字号','space-2':'小间距','space-4':'标准间距','radius-md':'圆角','shadow':'阴影'
};
function design(panel,n,doc,raw,change,notice,details,input,bp){
  const section=details('设计系统');
  const root=n.el.ownerDocument.documentElement;
  function populate(){
    if(!section.open)return;
    section.replaceChildren(section.firstChild);
    const theme=doc.appearance || '';
    const selector=theme?':root[data-nb-theme="'+theme+'"]':':root';
    section.append(labelled('主题范围',choose('主题范围',{'':'基础','light':'浅色','dark':'深色'},theme,v=>{
      doc.appearance=v;
      const attr=v || doc.html['data-nb-theme']?.value;
      if(attr)root.dataset.nbTheme=attr;else root.removeAttribute('data-nb-theme');
      populate();
    })));
    const options=variants(n.tag);
    if(options.length){
      section.append(labelled('组件变体',choose('组件变体',Object.fromEntries(['',...options].map(v=>[v,v || '默认'])),n.attrs.variant?.value || '',
        value=>change([attribute(n,'variant',value,raw)]))));
    }
    const roots=doc.rules.filter(r=>r.sheet.plain && !r.scope.length && r.selector===selector);
    const target=roots.at(-1)?.sheet || doc.sheets.find(s=>s.entry && s.plain) || doc.sheets.findLast(s=>s.plain);
    section.append(node('p','hint','编辑 '+(target?.entry || '页面样式')+' · '+selector+'。共享变量会影响所有引用页面。'));
    const names=new Map(Object.entries(systemTokens).map(([k,label])=>['--nb-'+k,label]));
    for(const r of roots)for(const f of r.fields)if(/^--[\w-]+$/.test(f.name) && !names.has(f.name))names.set(f.name,f.name);
    const actual=getComputedStyle(root);
    for(const [key,label] of names){
      const selected=roots.findLast(r=>r.fields.some(f=>f.name===key)) || roots.at(-1);
      const field=selected?.fields.findLast(f=>f.name===key);
      const line=input('变量 '+label,field?.value || '',value=>{
        writeStyle(n,doc,raw,{[key]:value},change,notice,null,{selected,sheet:selected?.sheet || target,selector});
      });
      line.title=key+' · '+(selected?.sheet.entry || target?.entry || '页面样式');
      line.querySelector('input').placeholder=actual.getPropertyValue(key).trim();
      section.append(line);
    }
    section.append(node('p','hint','断点 · '+Object.values(widths(doc)).join(' / ')),action('新建项目断点',()=>bp.click()));
  }
  section.addEventListener('toggle',populate);
  populate();
  panel.append(section);
}
