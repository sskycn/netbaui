import {node, labelled, choose, action} from './controls.js';
import {decoder,encoder,escape} from './ranges.js';
import {definitions} from './library.js';

export function attribute(n,key,value,raw){
  const old=n.attrs[key];
  // Preserve original case, spacing and quoting around a literal attribute.
  if(old && typeof value==='string' && value && raw){
    const literal=decoder.decode(encoder.encode(raw).subarray(old.start,old.end));
    const quoted=literal.match(/^([^=]+=\s*)(["'])([\s\S]*)\2$/);
    if(quoted){
      const content=escape(value).replaceAll("'",'&#39;');
      return {start:old.start+encoder.encode(quoted[1]).length+1,end:old.end-1,value:content};
    }
  }
  return {start:old?.start ?? n.at,end:old?.end ?? n.at,
    value:value==='' || value===false ? '' : (old?'':' ')+key+(value===true?'':'="'+escape(value)+'"')};
}

const booleans=new Set('checked disabled required readonly multiple selected sortable searchable pagination novalidate sticky dot vertical block fluid backdrop enhance formnovalidate'.split(' '));
const names={id:'ID',class:'Class',title:'标题',label:'标签',alt:'替代文本',src:'图片地址',href:'链接',variant:'外观',type:'类型',size:'尺寸',placeholder:'占位文字',name:'名称',value:'值',columns:'列数',disabled:'禁用',required:'必填','aria-label':'无障碍名称'};
const groups=[
  ['布局',[
    ['display','布局方式',{block:'文档流',flex:'Flex',grid:'Grid',inline:'行内',none:'隐藏'}],
    ['flex-direction','方向',{row:'水平',column:'垂直','row-reverse':'水平反向','column-reverse':'垂直反向'}],
    ['flex-wrap','换行',{wrap:'换行',nowrap:'不换行'}],
    ['grid-template-columns','网格列',['1fr 1fr','repeat(3, 1fr)','repeat(auto-fit, minmax(min(100%, 240px), 1fr))']],
    ['align-items','交叉对齐',['center','start','end','stretch']],
    ['justify-content','主轴对齐',['center','space-between','start','end','space-around']],
    ['gap','间隙'],['padding','内边距'],['margin','外边距'],['width','宽度'],['height','高度'],['max-width','最大宽度']
  ]],
  ['文字与外观',[
    ['font-family','字体',['var(--nb-font-family)','system-ui','serif','monospace']],
    ['font-size','字号'],['font-weight','字重',['400','500','600','700']],
    ['line-height','行高'],['text-align','文字对齐',['start','center','end']],
    ['color','文字颜色'],['background','背景'],['border','边框',['1px solid var(--nb-color-border)','none']],
    ['border-radius','圆角',['var(--nb-radius-md)','var(--nb-radius-lg)','50%']],
    ['box-shadow','阴影',['var(--nb-shadow)','none']]
  ]]
];
const opened=new Map([['属性',true],['布局',true],['文字与外观',true]]);
let breakpoint='';

function input(label,value,update,suggestions){
  let field;
  if(suggestions && !Array.isArray(suggestions)){
    field=choose(label,{'':'默认',...suggestions},value,update);
  }else{
    field=node('input','');
    field.value=value;
    field.setAttribute('aria-label',label);
    field.onchange=()=>update(field.value);
    if(suggestions?.length){
      const list=node('datalist','');
      list.id='values-'+label;
      for(const s of suggestions) list.append(new Option(s,s));
      field.setAttribute('list',list.id);
      const line=labelled(label,field);
      line.append(list);
      return line;
    }
  }
  return labelled(label,field);
}

// Only update a standalone style whose entire grammar round-trips. Never
// serialize a handwritten stylesheet or project an arbitrary CSS selector.
const widths=['','900','600'];
function rule(name,values,width){
  const body=Object.entries(values).map(([k,v])=>k+': '+v+';').join(' ');
  const css=`.${name} { ${body} }`;
  return width?`@media (max-width: ${width}px) { ${css} }`:css;
}
function parseStyle(style){
  if(!style.plain) return;
  const rules=new Map();
  for(const line of style.text.trim().split(/\r?\n/)){
    const match=line.match(/^(?:@media \(max-width: (900|600)px\) \{ )?\.(page-[a-z0-9-]+-\d+) \{ ([^{}]+) \}(?: \})?$/);
    if(!match) return;
    const [,width='',name,body]=match;
    const values=Object.fromEntries(body.split(';').filter(Boolean).map(s=>s.trim().split(': ')));
    if(rule(name,values,width)!==line || rules.has(name+":"+width)) return;
    rules.set(name+":"+width,{name,width,values});
  }
  const nl=style.text.includes('\r\n')?'\r\n':'\n';
  const expected=Array.from(rules.values(),r=>rule(r.name,r.values,r.width)).join(nl);
  return style.text===nl+expected+nl?rules:undefined;
}
function styleEditor(view,n,doc,raw,change,notice){
  const section=node('div','');
  const classValue=n.attrs.class?.value || '';
  const classes=classValue.split(/\s+/);
  let style,rules=new Map(),name;
  for(const sheet of doc.styles){
    const parsed=parseStyle(sheet);
    if(!parsed) continue;
    rules=parsed;
    style=sheet;
    name=Array.from(parsed.values()).find(r=>classes.includes(r.name))?.name;
    if(name) break;
  }
  if(!name){
    let serial=0;
    do { name='page-'+n.tag+'-'+(++serial); } while(raw.includes(name));
  }
  const line=labelled('生效范围',choose('生效范围',{'':'所有设备',900:'平板及以下',600:'手机'},breakpoint,v=>{
    breakpoint=v;
    section.remove();
    styleEditor(view,n,doc,raw,change,notice);
  }));
  section.append(line,node('p','hint','.'+name+' · '+(breakpoint?'≤ '+breakpoint+' px':'基础样式')));
  if(doc.nodes.filter(other=>other.attrs?.class?.value.split(/\s+/).includes(name)).length>1)
    section.append(node('p','hint','此 Class 用于多个元素，修改会同步生效。'));
  if(n.attrs.style) section.append(node('p','hint','已有内联样式优先，请在源码中修改。'));
  const values=rules.get(name+":"+breakpoint)?.values || {};
  function apply(prop,value){
    value=value.trim();
    if(value && (/[;{}<>\\@]|url\s*\(|\/\*/i.test(value) || !CSS.supports(prop,value))){
      notice('请检查 '+prop+' 的 CSS 值');
      return;
    }
    const next={...values,[prop]:value};
    if(!value) delete next[prop];
    if(Object.keys(next).length) rules.set(name+":"+breakpoint,{name,width:breakpoint,values:next});
    else rules.delete(name+":"+breakpoint);
    const nl=raw.includes('\r\n')?'\r\n':'\n';
    const css=widths.flatMap(w=>Array.from(rules.values()).filter(r=>r.width===w).map(r=>rule(r.name,r.values,w))).join(nl);
    const edits=[];
    if(css && !classes.includes(name)) edits.push(attribute(n,'class',(classValue+' '+name).trim(),raw));
    if(style) edits.push({...style,value:nl+css+nl});
    else if(css) edits.push({start:doc.head,end:doc.head,value:'<style>'+nl+css+nl+'</style>'+nl});
    if(edits.length) change(edits);
  }
  for(const [label,fields] of groups){
    const group=details(label);
    for(let [prop,title,choices] of fields){
      if(!choices && ['color','background'].includes(prop)) choices=['primary','surface','text','text-secondary','border'].map(c=>'var(--nb-color-'+c+')');
      if(!choices && ['gap','margin','padding'].includes(prop)) choices=[1,2,3,4,6,8].map(v=>'var(--nb-space-'+v+')');
      group.append(input(title,values[prop] || '',v=>apply(prop,v),choices));
    }
    section.append(group);
  }
  view.append(section);
}
function details(label){
  const el=node('details','');
  el.open=opened.get(label) || false;
  el.append(node('summary','',label));
  el.ontoggle=()=>opened.set(label,el.open);
  return el;
}

export function inspect(view,n,doc,raw,change,command,notice){
  view.replaceChildren();
  if(!n){
    view.append(node('strong','','页面画布'),node('p','','点击元素调整属性。拖入组件到容器中间，或放在蓝线上排序。双击文字可直接修改。'));
    return;
  }
  const d=definitions.get(n.tag);
  view.append(node('strong','',d ? d.name+' · '+n.tag : n.tag));
  const cmds=node('div','row');
  for(const [key,title] of Object.entries({parent:'父级',child:'子级',up:'上移',down:'下移',wrap:'包裹',copy:'复制',paste:'粘贴',delete:'删除',source:'源码'})){
    const button=action(title,()=>command(key));
    button.disabled=n.locked && !['parent','child','source'].includes(key);
    if(key==='delete') button.className='danger';
    cmds.append(button);
  }
  view.append(cmds);
  if(n.invalid || doc.blocked){
    view.append(node('p','','此范围包含动态或不完整的源码。请使用源码模式。'));
    return;
  }
  const attrs=details('属性');
  if(n.text && (n.text.value || !d?.container)){
    if(/[\r\n]/.test(n.text.value)){
      const field=node('textarea','');
      field.value=n.text.value;
      field.onchange=()=>change([{...n.text,value:escape(field.value).replaceAll('\n',raw.includes('\r\n')?'\r\n':'\n')}]);
      attrs.append(labelled('文本',field));
    }else attrs.append(input('文本',n.text.value,v=>change([{...n.text,value:escape(v)}])));
  }
  const fields=new Set(['id','class',...(d?.fields || []),'title','aria-label']);
  for(const key of fields){
    const label=names[key] || key;
    const set=v=>change([attribute(n,key,v,raw)]);
    if(booleans.has(key)){
      const field=node('input','');
      field.type='checkbox';
      field.checked=!!n.attrs[key];
      field.onchange=()=>set(field.checked);
      attrs.append(labelled(label,field));
    }else{
      attrs.append(input(label,n.attrs[key]?.value || '',set,key==='class'?['nb-flex','nb-grid','nb-stack','nb-container','nb-card','nb-card nb-card-body','nb-link','nb-button','nb-button nb-button-primary']:undefined));
    }
  }
  view.append(attrs);
  if(d) view.append(node('p','hint','原生事件 · '+d.events.join(' / ')+' · 在 JS 或 TS 中绑定'));
  if(doc.head!=null) styleEditor(view,n,doc,raw,change,notice);
  else view.append(node('p','hint','片段没有独立 head。请复用 Class 或编辑关联样式表。'));
}
