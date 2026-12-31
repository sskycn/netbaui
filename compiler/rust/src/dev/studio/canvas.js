import {node, action, post} from './controls.js';
import {encoder, decoder, escape, splice} from './ranges.js';
import {definitions, accepts, sectionStyles, library, controller} from './library.js';
import {handles} from './handles.js';
import {writeStyle,reviseSheet} from './styles.js';
import {inspect,attribute} from './inspector.js';

const $=id=>document.getElementById(id);
const safe=new Set(('div header footer main aside address blockquote section article nav h1 h2 h3 h4 h5 h6 p br strong em small span i u s b a ul ol li details summary form label input select textarea option button output fieldset legend table tr th td tbody thead tfoot caption code pre figure figcaption img hr time mark sub sup progress meter dl dt dd video dialog').split(' '));
const allowed=/^(?:class|id|title|alt|type|name|value|placeholder|hidden|disabled|checked|selected|multiple|required|open|cols|rows|width|height|dir|lang|role|aria-[\w-]+|data-nb-[\w-]+)$/;
const length=s=>encoder.encode(s).length;
const baseStyle=`html{font-family:system-ui,sans-serif;color:#18233a}body{margin:0;min-height:95vh}img{max-width:100%}
[data-placeholder]{padding:16px;display:block;color:#536580;font-size:13px;background:#f5f8ff}
[data-empty]{min-height:60px;min-width:80px;outline:1px dashed #94add7;outline-offset:-1px}
html.edges [data-node]{outline:1px dashed #7793ce88;outline-offset:-1px}
html [data-node][data-hover]{outline:1px solid #6288ef;outline-offset:-1px}
html [data-node][data-selected]{outline:2px solid #315fe6;outline-offset:-2px}
html [data-node][data-drop=inside],body[data-drop=inside]{outline:2px dashed #3262ef;outline-offset:-3px;background-color:#4879ff14}
[data-drop=before]{box-shadow:0 -4px #3262ef!important}
[data-drop=after]{box-shadow:0 4px #3262ef!important}
[data-node][contenteditable]{cursor:text;user-select:text}
html.design [data-node]{cursor:default;user-select:none}
html.design body[data-author-guard] > main[hidden]{display:block!important}
html.design [data-node]:disabled {pointer-events:auto}
[data-guide]{position:fixed;pointer-events:none;z-index:2147483647;background:#ed4098}
`;

function applyAttrs(el,attrs){
  for(const [k,a] of Object.entries(attrs)){
    if(allowed.test(k)) el.setAttribute(k,a.value);
    else if(k==='style') el.style.cssText=a.value;
  }
}

// Only create inert, known native elements. No project scripts, custom
// elements, URLs, event attributes or HTML strings enter the editor DOM.
function element(doc,n,asset){
  const d=definitions.get(n.tag);
  const tag=d?.native || n.tag;
  const el=doc.createElement(safe.has(tag)?tag:'div');
  applyAttrs(el,n.attrs);
  if(!safe.has(tag) && !n.invalid && !['nb-layout','nb-slot'].includes(tag)){
    el.setAttribute('data-placeholder','');
  }
  if(n.invalid && !safe.has(tag)){
    el.setAttribute('data-placeholder','');
    el.textContent='〈'+tag+'〉 · 源码';
  }
  const v=k=>n.attrs[k]?.value;
  if(n.tag.startsWith('nb-') && d){
    el.classList.add(n.tag);
    if(/^[a-z-]+$/.test(v('variant') || '')) el.classList.add(n.tag+'-'+v('variant'));
    if(n.tag==='nb-card') el.classList.add('nb-card-body');
    if(['nb-card','nb-collapse','nb-dialog','nb-tab'].includes(n.tag) && v('title')){
      const t=doc.createElement(n.tag==='nb-collapse'?'summary':'strong');
      t.textContent=v('title');
      el.append(t);
    }
    if(tag==='input'){
      if(['nb-checkbox','nb-radio','nb-switch'].includes(n.tag)) el.type=n.tag==='nb-radio'?'radio':'checkbox';
      el.placeholder=v('placeholder') || v('label') || '';
    }
    if(n.tag==='nb-grid' && /^\d+$/.test(v('columns'))) el.style.setProperty('--nb-grid-columns',v('columns'));
    if(/^\d+$/.test(v('gap'))) el.style.setProperty('--nb-gap','var(--nb-space-'+v('gap')+')');
    if(tag==='dialog') el.open=true;
  }
  if(tag==='img' && v('src')){
    if(/^data:image\/(?:png|gif|webp|jpeg|svg\+xml)[;,]/i.test(v('src'))) el.src=v('src');
    else asset(v('src'),'image').then(data=>{if(data) el.src=data;});
  }
  return el;
}

const idRefs=new Set('for form list headers popovertarget commandfor aria-labelledby aria-describedby aria-controls aria-owns aria-activedescendant aria-details aria-errormessage aria-flowto'.split(' '));
export function uniqueFragment(source,fragment,occupied,names=new Map()){
  const known=new Set(occupied),used=new Set([...occupied,...fragment.ids]);
  if(new Set(fragment.ids).size!==fragment.ids.length)throw new Error('片段内存在重复 ID，请在源码中消除歧义');
  for(const id of fragment.ids){
    if(!known.has(id))continue;
    let i=2;
    while(used.has(id+'-'+i))i++;
    const next=id+'-'+i;
    names.set(id,next);
    used.add(next);
  }
  if(!names.size)return source;
  const edits=[];
  for(const n of fragment.nodes){
    for(const [key,{value}] of Object.entries(n.attrs || {})){
      let next=value;
      if(key==='id' || (key==='open' && n.tag==='nb-button'))next=names.get(value) || value;
      else if(idRefs.has(key))next=value.replace(/\S+/g,id=>names.get(id) || id);
      else if(['href','data-nb-target'].includes(key) && value.startsWith('#') && names.has(value.slice(1))) next='#'+names.get(value.slice(1));
      if(value!==next){
        if(n.invalid)throw new Error('引用含动态表达式，请在源码中复制');
        edits.push(attribute(n,key,next,source));
      }
    }
  }
  if([...names.keys()].some(id=>!fragment.nodes.some(n=>n.attrs?.id?.value===id)))throw new Error('无法可靠识别片段 ID');
  return splice(source,edits);
}

export function previewExample(frame,model){
  const doc=frame.contentDocument;
  const sheet=doc.createElement('link');
  sheet.rel='stylesheet';
  sheet.href=location.origin+'/netbaui.css';
  const style=doc.createElement('style');
  style.textContent=baseStyle+sectionStyles+'body {padding:18px} :is(div,nav,section):empty {min-height:50px;border:1px dashed #9ab}';
  doc.head.append(sheet,style);
  for(const n of model.nodes){
    const parent=model.nodes[n.parent]?.el || doc.body;
    if(n.tag){
      n.el=element(doc,n,async()=>null);
      parent.append(n.el);
    }else parent.append(doc.createTextNode(n.value));
  }
}

export function canvas({transfer,edit,select,openCode,notice,asset,keyboard,icon,extract,instance,bind}){
  const frame=$('canvas'), tree=$('tree'), view=$('inspect'), crumbs=$('crumbs');
  const doc=frame.contentDocument;
  const sheet=doc.createElement('link');
  sheet.rel='stylesheet';
  sheet.href=location.origin+'/netbaui.css';
  doc.head.append(sheet);
  const rules=doc.createElement('style');
  rules.textContent=baseStyle;
  doc.head.append(rules);
  // Keep the base sheet and untouched project styles attached. Replacing
  // the entire cascade makes even a text change restyle the whole iframe.
  const sheets=[];
  function syncSheets(next){
    while(sheets.length>next.length)sheets.pop().remove();
    next.forEach(({text,media},i)=>{
      if(!sheets[i])sheets.push(doc.head.insertBefore(doc.createElement('style'),rules));
      const el=sheets[i];
      if(el.media!==(media || ''))el.media=media || '';
      if(el.textContent!==text)el.textContent=text;
    });
  }
  let model,raw,selected,preview,drag,clipboard,hover,drop,editing,active;
  const nodes=()=>model.nodes.filter(n=>n.tag);
  const children=p=>nodes().filter(n=>n.owner===p);
  const name=n=>n.tag+(n.attrs.id?.value?'#'+n.attrs.id.value:'');
  const value=n=>decoder.decode(encoder.encode(raw).subarray(n.start,n.end));
  const find=target=>model?.nodes[target.closest?.('[data-node]')?.dataset.node];
  const style=()=>{
    const value=(preview?'':'design')+($('edges').classList.contains('active')?' edges':'');
    if(doc.documentElement.className!==value)doc.documentElement.className=value;
  };
  function patch(changes,pos=selected?.start,files=[]){
    if(!active || preview || model.blocked) return notice('请等待源码解析完成，或切换到源码模式');
    if(pos!=null) pos+=changes.reduce((sum,c)=>sum+(c.start<pos && c.end<=pos?length(c.value)-(c.end-c.start):0),0);
    const text=splice(raw,changes);
    if(text!==raw || files.length){
      active=false;
      edit(text,pos,files,changes.length===1 && !files.length && incremental(model,selected,changes[0]));
    }
  }
  const grips=handles(frame,props=>{
    if(selected && active && !preview)writeStyle(selected,model,raw,props,patch,notice);
  },()=>model,notice);
  const overflow=node('span','overflow');
  function measure(){
    const root=doc.documentElement,extra=root.scrollWidth-root.clientWidth;
    overflow.textContent=extra>1?'横向溢出 '+extra+'px':'';
    overflow.hidden=extra<2;
  }
  new ResizeObserver(measure).observe(doc.body);
  doc.addEventListener('load',measure,true);
  function pick(n,scroll=false,extend=false,batch){
    const list=model?.selection || [];
    let group=batch || (n?[n]:[]);
    if(extend && n && !n.invalid && !list.some(item=>item.invalid)){
      group=list.includes(n)?list.filter(item=>item!==n):[...list,n];
      n=group.at(-1);
    }
    for(const item of list){
      item.el.removeAttribute('data-selected');
      item.row?.classList.remove('active');
    }
    if(selected && n!==selected)view.scrollTop=0;
    selected=n;
    if(model)model.selection=group;
    select(n?.start);
    if(n && !preview){
      if(!n.row){tree.scrollTop=n.order*28;drawRows();}
      for(const item of group){
        item.el.setAttribute('data-selected','');
        item.row?.classList.add('active');
      }
      if(scroll)n.el.scrollIntoView({block:'nearest'});
      n.row?.scrollIntoView({block:'nearest'});
    }
    const path=[];
    for(let p=n;p;p=p.owner)path.unshift(p);
    crumbs.replaceChildren(action('body',()=>pick(null)));
    for(const p of path)crumbs.append('›',action(name(p),()=>pick(p,true)));
    crumbs.append(overflow);
    const tools=node('div','tools');
    crumbs.append(tools);
    grips(!preview && !n?.invalid && !model?.blocked?n?.el:null,tools);
    measure();
    if(preview)view.replaceChildren(node('p','','当前文件为只读，切回页面标签可编辑。'));
    else inspect(view,n,model,raw,patch,command,notice);
  }
  let rows=[],visible=[],first=-1;
  function drawRows(){
    const at=rows.length>180?Math.max(0,Math.floor(tree.scrollTop/28)-12):0;
    if(at===first)return;
    first=at;
    for(const n of visible)n.row=null;
    visible=rows.length>180?rows.slice(at,at+Math.ceil(tree.clientHeight/28)+24):rows;
    const spacer=count=>{
      const el=node('div','');
      el.style.height=count*28+'px';
      return el;
    };
    const content=document.createDocumentFragment();
    content.append(spacer(at));
    for(const n of visible){
      const row=n.row=action(name(n),e=>pick(n,true,e.shiftKey || e.metaKey || e.ctrlKey));
      row.prepend(icon(definitions.get(n.tag)?.icon || 'box'));
      if(n.text?.value || n.locked)row.append(node('small','',n.locked?n.tag==='nb-use' && n.staticTag?'实例':'只读':n.text.value.slice(0,30)));
      row.style.setProperty('--level',n.depth);
      row.dataset.index=n.el.dataset.node;
      if(model.selection?.includes(n))row.classList.add('active');
      draggable(row,n);
      row.ondragover=e=>over(e,n,row);
      row.ondrop=perform;
      content.append(row);
    }
    content.append(spacer(Math.max(0,rows.length-at-visible.length)));
    tree.replaceChildren(content);
  }
  tree.onscroll=drawRows;
  new ResizeObserver(()=>{if(rows.length>180){first=-1;drawRows();}}).observe(tree);
  async function move(item,target,place){
    if(!item || !active || preview) return;
    if(item.font){
      if(!target || target.invalid || model.head==null || !/^[\w./-]+$/.test(item.url))return notice('请选择可编辑的元素，或在源码中引入字体');
      pick(target);
      const font=raw.includes(item.url)?'':'@font-face { font-family: "'+item.font+'"; src: url("'+item.url+'"); font-display: swap; }';
      return writeStyle(target,model,raw,{'font-family':'"'+item.font+'"'},patch,notice,font);
    }
    if(item.el && model.selection?.length>1 && model.selection.includes(item)){
      const group=contiguous();
      if(!group)return notice('请选中同一容器中的连续元素','warning');
      item=group;
    }
    const p=place==='inside'?target:target?.owner;
    const tag=item.tag || item.source?.match(/^<([\w-]+)/)?.[1];
    if(item.tags?.some(tag=>!accepts(p?.tag,tag)))return notice('选区中包含此处不允许的元素');
    if(item.members?.some(m=>!accepts(p?.tag,m.tag) || m===target || m.el.contains(p?.el || null)))return notice('此处无法移动选区');
    if(p?.invalid || (target?.locked && place!=='inside') || !accepts(p?.tag,tag)) return notice('此处不允许嵌套该元素');
    for(let a=p;a;a=a.owner){
      if(a===item || (['form','nb-form'].includes(a.tag) && ['form','nb-form'].includes(tag))) return notice('不支持循环或表单嵌套');
    }
    if(item===target) return;
    const at=!target?model.root:place==='inside'?target.close:place==='before'?target.start:target.end;
    if(at==null) return notice('缺少可靠的插入点，请使用源码模式');
    const nl=raw.includes('\r\n')?'\r\n':'\n';
    let source=item.group?item.source.replace(/\r?\n/g,nl):item.source ?? value(item);
    const names=new Map();
    let related;
    if(!item.el){
      const expected=model;
      try{
        if(item.from && item.from!==model.entry){
          source=await post('work/rebase',{from:item.from,to:model.entry,text:source});
          if(model!==expected || !active || preview)return;
        }
        const fragment=await post('work/scan',{entry:'fragment.html',text:source});
        if(model!==expected || !active || preview)return;
        if(fragment.blocked || !fragment.nodes.some(n=>n.tag===tag))throw new Error('无法可靠识别片段，请切换到源码模式');
        source=uniqueFragment(source,fragment,model.ids,names);
        if(item.unit || item.from && (item.from!==model.entry || fragment.nodes.some(v=>v.tag==='nb-use'))){
          related=await transfer({from:item.from,unit:item.unit,fragment,names,doc:model,nl});
          if(!related || model!==expected || !active || preview)return;
        }
      }catch(e){return notice(e.message,'warning');}
    }
    if(item.script){
      const id=item.host || 'example-'+item.key;
      const tail=item.endId || 'range-end';
      const script=controller(item,names.get(id) || id,names.get(tail) || tail);
      source+=nl+script.replaceAll('\n',nl);
    }
    const changes=related?.changes || [];
    if(item.el){
      if(item.locked || (at>item.start && at<item.end)) return;
      changes.push({start:item.start,end:item.end,value:''});
    }
    if(item.group==='网站区块' && !model.styles.some(s=>s.text.includes('.site-row {'))){
      if(model.head==null) return notice('请在有独立 head 的页面插入网站区块');
      changes.push({start:model.head,end:model.head,value:'<style>'+nl+sectionStyles.replaceAll('\n',nl)+nl+'</style>'+nl});
    }
    const prefix=place==='after' && item.group?nl:'';
    changes.push({start:at,end:at,value:prefix+source+(place==='after' || !item.group?'':nl)});
    const delta=changes.slice(0,-1).reduce((v,c)=>v+(c.end<=at?length(c.value)-c.end+c.start:0),0);
    // Compute selection against the pre-edit offsets. Prefix is part of
    // the inserted range, not a separate source transformation.
    const text=splice(raw,changes);
    if(!model.blocked && text!==raw){
      active=false;
      edit(text,at+delta+length(prefix),related?.files);
    }
  }
  function insert(d){
    if(!active || preview) return notice('请先打开可编辑的 HTML 页面');
    if(d.group==='网站区块') return move(d,null,'inside');
    const tag=d.source.match(/^<([\w-]+)/)?.[1];
    move(d,selected,!selected || accepts(selected.tag,tag)?'inside':'after');
  }
  function paired(n){
    const id=n.attrs.id?.value;
    if(!id)return;
    const item=library.find(d=>d.script && (id==='example-'+d.key || id.replace(/-\d+$/,'')==='example-'+d.key));
    if(!item)return;
    const end=item.key==='date-range-picker'?model.nodes.find(d=>d.tag==='input' && d.start>=n.end):null;
    if(end && (end.owner!==n.owner || end.start!==n.end || end.locked || !/^range-end(-\d+)?$/.test(end.attrs.id?.value)))return;
    const code=controller(item,id,end?.attrs.id?.value);
    if(!code)return;
    const module=model.nodes.find(d=>d.tag==='script' && value(d).replaceAll('\r\n','\n')===code);
    if(!module)return;
    return {module,item,end};
  }
  function contiguous(copy=false){
    const members=[...model.selection].sort((a,b)=>a.start-b.start);
    const first=members[0],last=members.at(-1);
    const bytes=encoder.encode(raw);
    if(members.some((m,i)=>m.owner!==first.owner || m.locked && !(copy && m.copyOnly) ||
        (i && decoder.decode(bytes.subarray(members[i-1].end,m.start)).trim())))return;
    return {...first,end:last.end,members};
  }
  function command(cmd){
    const n=selected;
    if(cmd==='paste') return clipboard?insert(clipboard):notice('请先复制元素');
    if(!n || !active || preview) return;
    if(cmd==='parent') return pick(n.owner,true);
    if(cmd==='child') return pick(children(n)[0] || n,true);
    if(cmd==='source') return openCode(n);
    if(n.staticTag && n.tag==='nb-use' && ['instance','detach'].includes(cmd))return instance(n,cmd);
    if(n.locked && !(cmd==='copy' && n.copyOnly && !model.blocked)) return notice('此元素包含受保护的源码');
    if(cmd==='unwrap' && n.tag==='div' && !Object.keys(n.attrs).length){
      if(children(n).some(child=>!accepts(n.owner?.tag,child.tag)))return notice('父容器不支持此内容');
      return patch([{start:n.start,end:n.inner,value:''},{start:n.close,end:n.end,value:''}],n.start);
    }
    if(cmd==='bind' || cmd==='event')return bind(n,cmd);
    if(cmd==='extract')return extract(n,value(n),model);
    if(model.selection.length>1){
      const group=contiguous(cmd==='copy');
      if(!group)return notice('结构操作需要同一容器中的连续、可编辑元素','warning');
      const {members,start,end,owner}=group;
      if(members.some(m=>paired(m) || m.tag==='form' || m.tag==='nb-form' || m.attrs.id && model.nodes.some(d=>d.tag==='script' && value(d).includes(m.attrs.id.value))))return notice('表单和关联控制器请单独操作','warning');
      if(cmd==='align' || cmd==='distribute'){
        if(!owner || owner.invalid || children(owner).length!==members.length)return notice('请选择容器中的全部子元素');
        const display=getComputedStyle(owner.el).display;
        const props=cmd==='align'?{'align-items':'center'}:{'justify-content':'space-evenly'};
        if(!/grid|flex/.test(display))props.display='flex';
        return writeStyle(owner,model,raw,props,patch,notice,null,{single:true});
      }
      if(cmd==='copy'){clipboard={from:model.entry,source:value(group),tags:members.map(m=>m.tag)};return notice('已复制 '+members.length+' 个元素');}
      if(cmd==='delete')return patch([{start,end,value:''}],owner?.start ?? null);
      if(cmd==='wrap'){
        if(!accepts(owner?.tag,'div') || members.some(m=>!accepts('div',m.tag)))return notice('此处不能组合');
        return patch([{start,end,value:'<div>'+value(group)+'</div>'}],start);
      }
      const list=children(owner);
      const target=cmd==='up'?list[list.indexOf(members[0])-1]:list[list.indexOf(members.at(-1))+1];
      if(target)move(group,target,cmd==='up'?'before':'after');
      return;
    }
    if(cmd==='copy'){
      const link=paired(n);
      clipboard={from:model.entry,source:value(n)};
      if(link){
        if(link.end)clipboard.source+=value(link.end);
        Object.assign(clipboard,{script:link.item.script,key:link.item.key,host:n.attrs.id.value,endId:link.end?.attrs.id.value});
      }
      return notice('已复制 '+name(n));
    }
    if(cmd==='delete'){
      const edits=[{start:n.start,end:n.end,value:''}];
      const link=paired(n);
      if(link){
        const id=n.attrs.id.value;
        const {start,end}=link.module;
        if(link.end){
          const expected=link.item.source.slice(link.item.source.indexOf('<input',1)).replace('range-end',link.end.attrs.id.value);
          if(value(link.end)!==expected)return notice('日期范围的结束字段已修改，请在源码中检查','warning');
          edits.push({start:link.end.start,end:link.end.end,value:''});
        }
        const others=splice(raw,[...edits,{start,end,value:''}]);
        const ids=[id,link.end?.attrs.id.value].filter(Boolean);
        if(ids.some(name=>new RegExp('(^|[^\\w-])'+name+'(?![\\w-])').test(others)))return notice('仍有关联引用，请在源码中检查并删除','warning');
        edits.push({start,end,value:''});
      }else if(n.attrs.id && model.nodes.some(d=>d.tag==='script' && value(d).includes(n.attrs.id.value))){
        return notice('项目脚本可能依赖此元素，请在源码中确认','warning');
      }
      return patch(edits,n.owner?.start ?? null);
    }
    if(cmd==='wrap'){
      if(!accepts(n.owner?.tag,'div') || !accepts('div',n.tag)) return notice('此处不能包裹容器');
      return patch([{start:n.start,end:n.end,value:'<div>'+value(n)+'</div>'}]);
    }
    const list=children(n.owner);
    const target=list[list.indexOf(n)+(cmd==='up'?-1:1)];
    if(target) move(n,target,cmd==='up'?'before':'after');
  }
  function finish(cancel=false){
    if(!editing) return;
    const n=editing;
    editing=null;
    const text=n.el.textContent;
    n.el.removeAttribute('contenteditable');
    n.el.draggable=!n.locked;
    if(cancel) n.el.textContent=n.text.value;
    else if(text!==n.text.value) patch([{...n.text,value:escape(text)}],n.start);
  }
  function startDrag(item,e){
    if(!active || preview || editing || item.locked){e.preventDefault();return;}
    drag=item;
    e.dataTransfer.effectAllowed=item.source?'copy':'move';
    e.dataTransfer.setData('text/plain',item.source || item.tag);
  }
  // Pointer capture keeps the gesture in one document as it crosses
  // the isolated iframe. Translate viewport pixels at the current zoom.
  function draggable(button,item){
    button.draggable=false;
    button.onpointerdown=e=>{
      if(!active || preview || item.locked || e.button!==0 || !e.isPrimary) return;
      const x=e.clientX,y=e.clientY;
      const update=ev=>{
        if(!drag && Math.hypot(ev.clientX-x,ev.clientY-y)<5)return;
        drag=item;
        const hit=document.elementFromPoint(ev.clientX,ev.clientY);
        let target,el,clientY=ev.clientY;
        if(hit===frame){
          const r=frame.getBoundingClientRect();
          const scale=r.width/frame.offsetWidth;
          clientY=(clientY-r.top)/scale;
          target=find(doc.elementFromPoint((ev.clientX-r.left)/scale,clientY) || doc.body);
          el=target?.el || doc.body;
        }else if(hit?.closest('#root')) el=$('root');
        else if(hit?.closest('#tree button')){
          el=hit.closest('button');
          target=model.nodes[el.dataset.index];
        }else {clear();return;}
        over({clientY,preventDefault(){},dataTransfer:{}},target,el);
      };
      button.setPointerCapture(e.pointerId);
      button.onpointermove=update;
      button.onpointerup=ev=>{
        update(ev);
        if(drag){
          const block=event=>event.stopImmediatePropagation();
          button.addEventListener('click',block,{capture:true,once:true});
          setTimeout(()=>button.removeEventListener('click',block,true),0);
          perform(ev);
        }
      };
      button.onlostpointercapture=()=>{
        button.onpointermove=button.onpointerup=null;
        end();
      };
    };
  }
  function clear(){
    if(drop){
      drop.target?.row?.classList.remove('over-'+drop.place);
      drop.el.removeAttribute('data-drop');
      drop.guides.forEach(g=>g.remove());
      drop=null;
    }
  }
  function over(e,n,el){
    if(!drag || !active || preview) return;
    e.preventDefault();
    e.dataTransfer.dropEffect=drag.source?'copy':'move';
    const box=el.getBoundingClientRect();
    const ratio=(e.clientY-box.top)/Math.max(box.height,1);
    const tag=drag.tag || drag.source.match(/^<([\w-]+)/)?.[1];
    const place=!n || (accepts(n.tag,tag) && ratio>.22 && ratio<.78)?'inside':ratio<.5?'before':'after';
    if(drop?.target===n && drop?.place===place) return;
    clear();
    const dest=n?.el || doc.body;
    dest.dataset.drop=place;
    n?.row?.classList.add('over-'+place);
    const guides=[];
    const r=dest.getBoundingClientRect();
    for(const x of [r.left,r.right]){
      const guide=doc.createElement('i');
      guide.dataset.guide='';
      guide.style.cssText=`left:${x}px;top:0;height:100vh;width:1px`;
      doc.body.append(guide);
      guides.push(guide);
    }
    drop={target:n,place,el:dest,guides};
  }
  function end(){clear();drag=null;}
  function perform(e){
    e.preventDefault();
    if(drop) move(drag,drop.target,drop.place);
    end();
  }
  document.addEventListener('dragend',end);
  doc.addEventListener('dragend',end);
  // Shift-drag selects complete, editable subtrees. Shift-click still toggles.
  let marquee,skipClick=false;
  doc.addEventListener('pointerdown',e=>{
    skipClick=false;
    if(!active || preview || editing || !e.shiftKey || e.button!==0 || marquee)return;
    const box=doc.createElement('div'),controller=new AbortController(),{signal}=controller;
    const x=e.clientX,y=e.clientY,initial=model;
    box.style.cssText='position:fixed;pointer-events:none;z-index:2147483647;border:1px solid #315fe6;background:#315fe61a';
    marquee=true;
    function finish(){
      controller.abort();
      box.remove();
      marquee=false;
    }
    doc.addEventListener('pointermove',ev=>{
      if(ev.pointerId!==e.pointerId)return;
      const w=Math.abs(x-ev.clientX),h=Math.abs(y-ev.clientY);
      if(!box.isConnected && w+h<6)return;
      if(!box.isConnected)doc.body.append(box);
      Object.assign(box.style,{left:Math.min(x,ev.clientX)+'px',top:Math.min(y,ev.clientY)+'px',width:w+'px',height:h+'px'});
    },{signal});
    doc.addEventListener('pointerup',ev=>{
      if(ev.pointerId!==e.pointerId)return;
      if(box.isConnected && active && initial===model && !preview){
        const r=box.getBoundingClientRect(),group=[],seen=new Set();
        for(const n of nodes()){
          if(n.invalid || n.locked || !n.el || seen.has(n.owner)) {
            if(seen.has(n.owner))seen.add(n);
            continue;
          }
          const b=n.el.getBoundingClientRect();
          if(b.width && b.height && b.left>=r.left && b.right<=r.right && b.top>=r.top && b.bottom<=r.bottom){
            group.push(n);
            seen.add(n);
          }
        }
        skipClick=true;
        pick(group.at(-1),false,false,group);
      }
      finish();
    },{signal});
    doc.addEventListener('pointercancel',finish,{signal});
    doc.addEventListener('keydown',ev=>{if(ev.key==='Escape')finish();},{signal});
    doc.defaultView.addEventListener('blur',finish,{signal});
    if(e.target.hasPointerCapture?.(e.pointerId)===false)e.target.setPointerCapture(e.pointerId);
  });
  doc.addEventListener('dragstart',e=>{if(marquee)return e.preventDefault();const n=find(e.target);if(n)startDrag(n,e);else e.preventDefault();});
  doc.addEventListener('dragover',e=>{const n=find(e.target);over(e,n,n?.el || doc.body);});
  doc.addEventListener('drop',perform);
  doc.addEventListener('submit',e=>e.preventDefault());
  doc.addEventListener('click',e=>{
    if(skipClick){skipClick=false;e.preventDefault();return;}
    if(!preview && !editing){e.preventDefault();pick(find(e.target),false,e.shiftKey || e.ctrlKey || e.metaKey);}
  },true);
  doc.addEventListener('mouseover',e=>{
    hover?.el.removeAttribute('data-hover');
    hover=find(e.target);
    if(!preview) hover?.el.setAttribute('data-hover','');
  });
  doc.addEventListener('mouseleave',()=>hover?.el.removeAttribute('data-hover'));
  doc.addEventListener('dblclick',e=>{
    const n=find(e.target);
    if(preview || !active || !n?.text || editing || model.blocked) return;
    e.preventDefault();
    editing=n;
    n.el.draggable=false;
    n.el.contentEditable='plaintext-only';
    n.el.focus();
    doc.getSelection().selectAllChildren(n.el);
  });
  doc.addEventListener('focusout',e=>{if(editing?.el===e.target) finish();});
  doc.addEventListener('keydown',e=>{
    if(editing){
      if(e.key==='Enter' || e.key==='Escape'){e.preventDefault();finish(e.key==='Escape');}
      return;
    }
    if(!preview) keyboard(e);
  });
  $('root').onclick=()=>pick(null);
  $('root').ondragover=e=>over(e,null,$('root'));
  $('root').ondrop=perform;
  // A callback created in show() can retain its previous model and every
  // earlier tree through the shared render scope. Bind once per canvas.
  const batch=(changes,files)=>patch(changes,selected?.start,files);
  function show(data,text,pos,readOnly){
    const scroll=doc.documentElement.scrollTop;
    end();
    editing=null;
    view.inert=false;
    const previous=model;
    syncSheets(data?.sheets || []);
    // Equal-width literal edits do not move any source spans. Commit the
    // new value only after its snapshot has won the asynchronous scan.
    const update=localEdits.get(data);
    localEdits.delete(data);
    if(data && previous && data!==previous && !preview && !readOnly &&
      previous.selection.length===1 && selected && selected.start===pos &&
      (data.nodes===previous.nodes || update?.target===selected)){
      if(update){
        const {index,key}=update;
        const next=data.nodes[index];
        if(key){
          selected.attrs=next.attrs;
          selected.el.setAttribute(key,next.attrs[key].value);
        }else{
          selected.text=next.text;
          data.nodes[index+1].el.data=next.text.value;
          const label=selected.row?.querySelector('small');
          if(label)label.textContent=next.text.value.slice(0,30);
        }
        data.nodes[index]=selected;
      }
      model=data;
      raw=text;
      active=!data.blocked;
      // The selected element, DOM path and tree row are still the same.
      // Keep the toolbar and focus intact instead of scrolling to it again.
      grips.position();
      measure();
      inspect(view,selected,model,raw,patch,command,notice);
      doc.documentElement.scrollTop=scroll;
      return;
    }
    const group=previous?.entry===data?.entry && previous?.selection?.length>1?previous.selection.map(item=>item.order):[];
    const reuse=data?.entry===previous?.entry && data?.nodes.length>0 && previous?.nodes.length===data.nodes.length && preview===readOnly &&
      data.nodes.every((n,i)=>n.tag===previous.nodes[i].tag && n.parent===previous.nodes[i].parent);
    for(const item of previous?.selection || [])item.el.removeAttribute('data-selected');
    hover?.el.removeAttribute('data-hover');
    hover=selected=null;
    grips(null);
    model=data;
    if(data && previous?.entry===data.entry){data.drag=previous.drag;data.appearance=previous.appearance;}
    rows=[];
    first=-1;
    if(data)data.selection=[];
    raw=text;
    preview=readOnly;
    active=!!data && !data.blocked;
    style();
    if(!reuse)doc.body.replaceChildren();
    for(const a of Array.from(doc.body.attributes)) doc.body.removeAttribute(a.name);
    if(!model){
      drawRows();
      view.replaceChildren(node('p','','打开 HTML 页面以使用设计工具。'));
      crumbs.replaceChildren();
      return;
    }
    for(const key of ['lang','dir','data-nb-theme','data-nb-density']){
      const value=model.html[key]?.value;
      if(value)doc.documentElement.setAttribute(key,value);
      else doc.documentElement.removeAttribute(key);
    }
    if(model.appearance)doc.documentElement.dataset.nbTheme=model.appearance;
    applyAttrs(doc.body,model.body);
    // Guarded HTML stays hidden until authorization at runtime. Only the inert design frame reveals it.
    doc.body.toggleAttribute('data-author-guard',Object.hasOwn(model.body,'data-access'));
    model.batch=batch;
    model.nodes.forEach((n,i)=>{
      n.owner=model.nodes[n.parent] || null;
      const dest=n.owner?.el || doc.body;
      const old=reuse && previous.nodes[i];
      if(!n.tag){
        if(old && old.el.parentNode===dest){
          n.el=old.el;
          if(n.el.data!==n.value)n.el.data=n.value;
        }else{
          if(n.owner?.text)dest.replaceChildren();
          n.el=doc.createTextNode(n.value);
          dest.append(n.el);
        }
        return;
      }
      const same=old && (old.attrs===n.attrs || n.invalid===old.invalid && Object.keys(n.attrs).length===Object.keys(old.attrs).length &&
        Object.entries(n.attrs).every(([k,a])=>a.value===old.attrs[k]?.value));
      const el=n.el=same?old.el:element(doc,n,asset);
      if(!same && old && old.el.parentNode===dest)old.el.replaceWith(el);
      if(el.parentNode!==dest)dest.append(el);
      if(!same)el.dataset.node=i;
      if(!preview && (!same || old.locked!==n.locked))el.draggable=!n.locked;
      n.depth=(n.owner?.depth ?? -1)+1;
      n.order=rows.length;
      rows.push(n);
    });
    if(!preview){
      for(const n of nodes()){
        if(n.text?.value.trim() || n.el.children.length || (n.tag!=='nb-layout' && n.el.textContent.trim())){
          if(n.el.hasAttribute('data-empty'))delete n.el.dataset.empty;
        }else if(accepts(n.tag,'p')){
          n.el.dataset.empty='';
          if(n.tag==='nb-layout') n.el.textContent='布局内容区 · 拖入组件';
        }
      }
      if(!nodes().length){
        const empty=doc.createElement('div');
        empty.dataset.placeholder='';
        empty.textContent='将左侧组件拖入页面，或点击组件添加';
        doc.body.append(empty);
      }
    }
    drawRows();
    const target=rows.find(n=>n.start===pos);
    if(reuse && group.at(-1)===target?.order && group.length>1 && group.every(i=>!rows[i].invalid)){
      model.selection=group.slice(0,-1).map(i=>rows[i]);
      pick(target,false,true);
    }else pick(target);
    doc.documentElement.scrollTop=scroll;
  }
  return {show,insert,command,draggable,style,finish,invalidate(){active=false;view.inert=true;for(const f of view.querySelectorAll('input,textarea,select'))f.disabled=true;},locate(pos){
    if(active) pick(nodes().reverse().find(n=>n.start<=pos && pos<n.end),true);
  }};
}


// Only changes from the inspector with a known tree shape qualify.
// Rebase later UTF-8 offsets. Any markup, expression, multiple replacement
// or hand-written input takes the full SWC parser path.
const localEdits=new WeakMap();
function incremental(doc,n,edit){
  if(!n || doc.blocked)return;
  const plain=!n.locked && n.tag!=='pre' && n.text?.value && n.text.start===edit.start &&
    n.text.end===edit.end && edit.value && !/[<>&\r\n\0{}@$]/.test(edit.value);
  const i=Number(n.el.dataset.node);
  if(plain && (doc.nodes[i+1]?.parent!==i || doc.nodes[i+1].tag))return;
  const attr=edit.literal;
  const style=doc.styles.find(s=>s.plain && s.start<=edit.start && edit.end<=s.end);
  if(!plain && !attr && !style)return;
  if(style && (/[<>]/.test(edit.value) || /[<>]/.test(style.text) || doc.entry.endsWith('.nbhtml')))return;
  if(attr && (attr.node!==n || n.invalid || /[<>&\r\n\0{}@$]/.test(attr.value)))return;
  const delta=length(edit.value)-(edit.end-edit.start);
  const shift=p=>p!=null && p>=edit.end?p+delta:p;
  const span=x=>({...x,start:shift(x.start),end:shift(x.end)});
  const attrs=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,span(v)]));
  const nodes=style && !delta?doc.nodes:doc.nodes.map((a,j)=>{
    if(plain && j===i+1)return {...a,value:edit.value};
    if(!a.tag || a.end<edit.end || (!delta && a!==n))return a;
    const b={...span(a),at:attr && a===n?a.at:shift(a.at),inner:shift(a.inner),close:shift(a.close)};
    if(a.text)b.text={...span(a.text),value:plain && a===n?edit.value:a.text.value};
    if(attr && a===n){
      const old=a.attrs[attr.key];
      b.attrs=attrs(a.attrs);
      b.attrs[attr.key]={start:old?.start ?? edit.start+1,end:(old?.end ?? edit.start)+delta,value:attr.value};
    }else if(delta && a.start>=edit.end && Object.keys(a.attrs).length)b.attrs=attrs(a.attrs);
    return b;
  });
  const styles=doc.styles.map(s=>s===style?reviseSheet(s,edit):span(s));
  const next={...doc,nodes,head:shift(doc.head),body:attrs(doc.body),root:shift(doc.root),styles,links:doc.links.map(x=>({...x,at:shift(x.at)}))};
  if(!delta && !style && safe.has(n.tag) && (attr || plain && n.text.value.trim() && edit.value.trim())){
    localEdits.set(next,{target:n,index:i,key:attr?.key});
  }
  return next;
}
