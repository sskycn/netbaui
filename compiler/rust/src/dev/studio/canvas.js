import {node, action} from './controls.js';
import {encoder, decoder, escape, splice} from './ranges.js';
import {definitions, accepts, sectionStyles} from './library.js';
import {inspect} from './inspector.js';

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

export function canvas({edit,select,openCode,notice,asset,keyboard,icon}){
  const frame=$('canvas'), tree=$('tree'), view=$('inspect'), crumbs=$('crumbs');
  const doc=frame.contentDocument;
  const sheet=doc.createElement('link');
  sheet.rel='stylesheet';
  sheet.href=location.origin+'/netbaui.css';
  doc.head.append(sheet);
  const rules=doc.createElement('style');
  doc.head.append(rules);
  let model,raw,selected,preview,drag,clipboard,hover,drop,editing,active;
  const nodes=()=>model.nodes.filter(n=>n.tag);
  const children=p=>nodes().filter(n=>n.owner===p);
  const name=n=>n.tag+(n.attrs.id?.value?'#'+n.attrs.id.value:'');
  const value=n=>decoder.decode(encoder.encode(raw).subarray(n.start,n.end));
  const find=target=>model?.nodes[target.closest?.('[data-node]')?.dataset.node];
  const style=()=>{doc.documentElement.className=(preview?'':'design')+($('edges').classList.contains('active')?' edges':'');};
  function patch(changes,pos=selected?.start){
    if(!active || preview || model.blocked) return notice('请等待源码解析完成，或切换到源码模式');
    if(pos!=null) pos+=changes.reduce((sum,c)=>sum+(c.start<pos && c.end<=pos?length(c.value)-(c.end-c.start):0),0);
    const text=splice(raw,changes);
    if(text!==raw){
      active=false;
      edit(text,pos);
    }
  }
  function pick(n,scroll=false){
    selected?.el.removeAttribute('data-selected');
    selected?.row.classList.remove('active');
    selected=n;
    select(n?.start);
    if(n && !preview){
      n.el.setAttribute('data-selected','');
      n.row.classList.add('active');
      if(scroll) n.el.scrollIntoView({block:'nearest'});
      n.row.scrollIntoView({block:'nearest'});
    }
    const path=[];
    for(let p=n;p;p=p.owner) path.unshift(p);
    crumbs.replaceChildren(action('body',()=>pick(null)));
    for(const p of path) crumbs.append('›',action(name(p),()=>pick(p,true)));
    if(preview) view.replaceChildren(node('p','','静态预览不运行项目脚本。点击「运行」可打开已保存的应用。'));
    else inspect(view,n,model,raw,patch,command,notice);
  }
  function move(item,target,place){
    if(!item || !active || preview) return;
    const p=place==='inside'?target:target?.owner;
    const tag=item.tag || item.source?.match(/^<([\w-]+)/)?.[1];
    if(p?.invalid || (target?.locked && place!=='inside') || !accepts(p?.tag,tag)) return notice('此处不允许嵌套该元素');
    for(let a=p;a;a=a.owner){
      if(a===item || (['form','nb-form'].includes(a.tag) && ['form','nb-form'].includes(tag))) return notice('不支持循环或表单嵌套');
    }
    if(item===target) return;
    const at=!target?model.root:place==='inside'?target.close:place==='before'?target.start:target.end;
    if(at==null) return notice('缺少可靠的插入点，请使用源码模式');
    const nl=raw.includes('\r\n')?'\r\n':'\n';
    const source=item.group?item.source.replace(/\r?\n/g,nl):item.source ?? value(item);
    if(!item.el && nodes().some(n=>n.attrs.id?.value && source.includes('id="'+n.attrs.id.value+'"'))){
      return notice('页面已有同名 ID，请先调整原元素的 ID','warning');
    }
    if(item.script)notice('已添加原生宿主。请通过组件「预览示例」查看配套 JS 代码。');
    const changes=[];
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
      edit(text,at+delta+length(prefix));
    }
  }
  function insert(d){
    if(!active || preview) return notice('请先打开可编辑的 HTML 页面');
    if(d.group==='网站区块') return move(d,null,'inside');
    const tag=d.source.match(/^<([\w-]+)/)?.[1];
    move(d,selected,!selected || accepts(selected.tag,tag)?'inside':'after');
  }
  function command(cmd){
    const n=selected;
    if(cmd==='paste') return clipboard?insert(clipboard):notice('请先复制元素');
    if(!n || !active || preview) return;
    if(cmd==='parent') return pick(n.owner,true);
    if(cmd==='child') return pick(children(n)[0] || n,true);
    if(cmd==='source') return openCode(n);
    if(n.locked) return notice('此元素包含受保护的源码');
    if(cmd==='copy'){
      clipboard={source:value(n)};
      return notice('已复制 '+name(n));
    }
    if(cmd==='delete') return patch([{start:n.start,end:n.end,value:''}],n.owner?.start ?? null);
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
      drop.target?.row.classList.remove('over-'+drop.place);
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
    n?.row.classList.add('over-'+place);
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
  doc.addEventListener('dragstart',e=>{const n=find(e.target);if(n)startDrag(n,e);else e.preventDefault();});
  doc.addEventListener('dragover',e=>{const n=find(e.target);over(e,n,n?.el || doc.body);});
  doc.addEventListener('drop',perform);
  doc.addEventListener('submit',e=>e.preventDefault());
  doc.addEventListener('click',e=>{
    if(!preview && !editing){e.preventDefault();pick(find(e.target));}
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
  function show(data,text,pos,readOnly){
    const scroll=doc.documentElement.scrollTop;
    end();
    editing=null;
    view.inert=false;
    model=data;
    raw=text;
    preview=readOnly;
    active=!!data && !data.blocked;
    style();
    tree.replaceChildren();
    doc.body.replaceChildren();
    for(const a of Array.from(doc.body.attributes)) doc.body.removeAttribute(a.name);
    for(const el of doc.head.querySelectorAll('style')) el.remove();
    rules.remove();
    if(!model){
      view.replaceChildren(node('p','','打开 HTML 页面以使用设计工具。'));
      crumbs.replaceChildren();
      return;
    }
    for(const key of ['lang','dir','data-nb-theme','data-nb-density']){
      const value=model.html[key]?.value;
      if(value)doc.documentElement.setAttribute(key,value);
      else doc.documentElement.removeAttribute(key);
    }
    applyAttrs(doc.body,model.body);
    for(const href of model.links){
      if(typeof href!=='string') continue;
      const el=doc.createElement('style');
      doc.head.append(el);
      asset(href,'css').then(css=>{el.textContent=css || '';});
    }
    for(const {text} of model.styles){
      const el=doc.createElement('style');
      el.textContent=text;
      doc.head.append(el);
    }
    rules.textContent=baseStyle;
    doc.head.append(rules);
    model.nodes.forEach((n,i)=>{
      n.owner=model.nodes[n.parent] || null;
      const dest=n.owner?.el || doc.body;
      if(!n.tag){dest.append(doc.createTextNode(n.value));return;}
      const el=n.el=element(doc,n,asset);
      el.dataset.node=i;
      if(!preview) el.draggable=!n.locked;
      dest.append(el);
      const row=n.row=action(name(n),()=>pick(n,true));
      row.prepend(icon(definitions.get(n.tag)?.icon || 'box'));
      if(n.text?.value || n.locked) row.append(node('small','',n.locked?'只读':n.text.value.slice(0,30)));
      n.depth=(n.owner?.depth ?? -1)+1;
      row.style.setProperty('--level',n.depth);
      row.dataset.index=i;
      draggable(row,n);
      row.ondragover=e=>over(e,n,row);
      row.ondrop=perform;
      tree.append(row);
    });
    if(!preview){
      for(const n of nodes()){
        if(accepts(n.tag,'p') && !n.el.children.length && !n.el.textContent.trim()){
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
    pick(nodes().find(n=>n.start===pos));
    doc.documentElement.scrollTop=scroll;
  }
  return {show,insert,command,draggable,style,finish,invalidate(){active=false;view.inert=true;},locate(pos){
    if(active) pick(nodes().reverse().find(n=>n.start<=pos && pos<n.end),true);
  }};
}
