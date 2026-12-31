import {node, labelled, choose, action} from './controls.js';
import {decoder,encoder,escape} from './ranges.js';
import {definitions,variants} from './library.js';

export function attribute(n,key,value,raw){
  const old=n.attrs[key];
  const literal=typeof value==='string' && value && ['class','title','aria-label'].includes(key)?{node:n,key,value}:null;
  // Preserve original case, spacing and quoting around a literal attribute.
  if(old && typeof value==='string' && value && raw){
    const original=decoder.decode(encoder.encode(raw).subarray(old.start,old.end));
    const quoted=original.match(/^([^=]+=\s*)(["'])([\s\S]*)\2$/);
    if(quoted){
      const content=escape(value).replaceAll("'",'&#39;');
      return {literal,start:old.start+encoder.encode(quoted[1]).length+1,end:old.end-1,value:content};
    }
  }
  return {literal,start:old?.start ?? n.at,end:old?.end ?? n.at,
    value:value==='' || value===false ? '' : (old?'':' ')+key+(value===true?'':'="'+escape(value)+'"')};
}

const booleans=new Set('checked disabled required readonly multiple selected sortable searchable pagination novalidate sticky dot vertical block fluid backdrop enhance formnovalidate'.split(' '));
const names={id:'ID',class:'Class',title:'标题',label:'标签',alt:'替代文本',src:'图片地址',href:'链接',variant:'外观',type:'类型',size:'尺寸',placeholder:'占位文字',name:'名称',value:'值',columns:'列数',disabled:'禁用',required:'必填','aria-label':'无障碍名称'};
const groups=[
  ['布局',[
    ['display','布局方式',{block:'文档流',flex:'Flex',grid:'Grid',inline:'行内',none:'隐藏'}],
    ['flex-direction','方向',{row:'水平',column:'垂直','row-reverse':'水平反向','column-reverse':'垂直反向'}],
    ['flex-wrap','换行',{wrap:'换行',nowrap:'不换行'}],
    ['grid-template-rows','网格行',['auto auto','1fr 1fr']],['flex','弹性比例',['1 1 auto','1 1 240px','0 0 auto']],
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
import {stylePanel} from './styles.js';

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
  for(const [key,title] of Object.entries({parent:'父级',child:'子级',up:'上移',down:'下移',wrap:'包裹',extract:'提取组件',copy:'复制',paste:'粘贴',delete:'删除',source:'源码'})){
    const button=action(title,()=>command(key));
    button.disabled=n.locked && !['parent','child','source'].includes(key) && !(key==='copy' && n.copyOnly && !doc.blocked);
    if(key==='delete') button.className='danger';
    cmds.append(button);
  }
  if(n.tag==='div' && !n.locked && !Object.keys(n.attrs).length)cmds.append(action('解除组合',()=>command('unwrap')));
  if(doc.selection.length>1){
    cmds.append(action('组合',()=>command('wrap')),action('均匀分布',()=>command('distribute')),action('居中对齐',()=>command('align')));
  }
  view.append(cmds);
  if(!n.locked && !doc.blocked){
    const data=node('div','row');
    data.append(action('数据绑定',()=>command('bind')),action('事件动作',()=>command('event')));
    view.append(data);
  }
  if(n.tag==='nb-use' && n.staticTag && !doc.blocked){
    view.append(node('p','',n.attrs.src?.value),action('编辑实例',()=>command('instance')),action('解除关联',()=>command('detach')));
    return;
  }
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
    const set=v=>{
      if(key==='id' && v && n.attrs.id?.value!==v && doc.ids.includes(v))return notice('页面已存在此 ID','warning');
      change([attribute(n,key,v,raw)]);
    };
    if(booleans.has(key)){
      const field=node('input','');
      field.type='checkbox';
      field.checked=!!n.attrs[key];
      field.onchange=()=>set(field.checked);
      attrs.append(labelled(label,field));
    }else{
      attrs.append(input(label,n.attrs[key]?.value || '',set,key==='variant'?variants(n.tag):key==='class'?['nb-flex','nb-grid','nb-stack','nb-container','nb-card','nb-card nb-card-body','nb-link','nb-button','nb-button nb-button-primary']:undefined));
    }
  }
  view.append(attrs);
  if(d) view.append(node('p','hint','原生事件 · '+d.events.join(' / ')+' · 在 JS 或 TS 中绑定'));
  if(doc.head!=null || doc.sheets?.length) stylePanel(view,n,doc,raw,change,notice,groups,details,input);
  else view.append(node('p','hint','片段没有独立 head。请复用 Class 或编辑关联样式表。'));
}
