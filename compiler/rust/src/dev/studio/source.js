// The textarea normalizes line ends. Keep the original string separately
// and apply only the range which actually changed in its displayed value.
import { action, choose, editHistory, labelled, node, post } from './controls.js';

const $ = name => document.getElementById('source-'+name);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const normalize = text => text.replace(/\r\n?/g,'\n');
const components = {
  'nb-button':['按钮','<nb-button variant="primary">按钮</nb-button>'],
  'nb-card':['卡片','<nb-card title="卡片"><p>正文</p></nb-card>'],
  'nb-badge':['徽标','<nb-badge variant="info">徽标</nb-badge>'],
  'nb-tag':['标签','<nb-tag>标签</nb-tag>'],
  'nb-alert':['提示','<nb-alert variant="info">提示</nb-alert>'],
  'nb-input':['输入框','<nb-input label="名称"></nb-input>'],
  'nb-textarea':['多行输入','<nb-textarea label="备注"></nb-textarea>'],
  'nb-select':['选择框','<nb-select label="类别"><option>选项</option></nb-select>'],
  'nb-checkbox':['复选框','<nb-checkbox label="同意"></nb-checkbox>'],
  'nb-switch':['开关','<nb-switch label="通知"></nb-switch>'],
  'nb-divider':['分隔线','<nb-divider></nb-divider>'],
  'nb-collapse':['折叠面板','<nb-collapse title="详情"><p>正文</p></nb-collapse>'],
  'nb-drawer':['抽屉','<nb-drawer id="info" title="详情"><nb-button close>关闭</nb-button></nb-drawer>'],
  'nb-stack':['堆叠布局','<nb-stack gap="3"><p>正文</p></nb-stack>'],
  'nb-grid':['网格布局','<nb-grid columns="2" gap="3"><p>左侧</p><p>右侧</p></nb-grid>'],
  'nb-dialog':['对话框','<nb-dialog id="info" title="详情"><nb-button close>关闭</nb-button></nb-dialog>'],
  'p':['正文','<p>正文</p>']
};
function splice(text, changes) {
  const bytes=encoder.encode(text);
  const parts=[];
  let cursor=0;
  for (const {start,end,value} of changes.sort((a,b)=>a.start-b.start || a.end-b.end)) {
    if (start<cursor || end<start || end>bytes.length) throw new Error('元素位置已改变，请重新选择');
    parts.push(decoder.decode(bytes.subarray(cursor,start)),value);
    cursor=end;
  }
  return parts.join('')+decoder.decode(bytes.subarray(cursor));
}
function typed(raw, value, newline) {
  const old=normalize(raw);
  let lo=0, tail=0;
  while (lo<old.length && old[lo]===value[lo]) lo++;
  while (tail<Math.min(old.length,value.length)-lo && old.at(-1-tail)===value.at(-1-tail)) tail++;
  const offset=i=>{
    let p=0;
    while (i-->0) {
      if (raw[p]==='\r' && raw[p+1]==='\n') p++;
      p++;
    }
    return p;
  };
  return raw.slice(0,offset(lo))+value.slice(lo,value.length-tail).replaceAll('\n',newline)+raw.slice(offset(old.length-tail));
}
function escape(value) {
  const entities={'&':'amp','<':'lt','>':'gt','"':'quot','{':'#123','}':'#125','@':'#64'};
  return value.replace(/[&<>"{}@]/g,c=>'&'+entities[c]+';');
}

export function openSource(entry,initial,review) {
  const dialog=$('editor'), code=$('code'), fields=$('fields'), list=$('blocks'), sample=$('sample');
  const {revision,digest}=initial;
  let text=initial.text, outline=initial, base=text, index=0, group, timer, pending;
  const newline=text.match(/\r\n?|\n/)?.[0] || '\n';
  const draft=()=>({entry,revision,digest,text});
  const history=editHistory($('undo'),$('redo'),()=>({text,index}),state=>{
    text=state.text;
    code.value=text;
    scan(state.index);
  },Math.min(60,Math.max(2,Math.floor(8*1024*1024/Math.max(1,text.length)))));
  const guard=event=>{
    if (text!==initial.text) {
      event.preventDefault();
      event.returnValue=true;
    }
  };
  window.addEventListener('beforeunload',guard);
  function change(value,owner) {
    if (value===text) return;
    if (!owner || group!==owner) history.remember();
    group=owner;
    text=value;
    if (owner!==code) code.value=value;
    $('status').textContent=text===initial.text?'未修改':'草稿尚未写入';
  }
  function scan(selected,delay=0,after) {
    clearTimeout(timer);
    pending?.abort();
    $('up').disabled=$('down').disabled=$('add').disabled=$('child').disabled=$('append').disabled=true;
    fields.replaceChildren();
    list.replaceChildren();
    sample.replaceChildren();
    const request=new AbortController();
    pending=request;
    timer=setTimeout(async()=>{
      try {
        const result=await post('source/scan',draft(),request.signal);
        if (!request.signal.aborted) {
          group=null;
          base=text;
          outline=result;
          render(selected);
          after?.();
        }
      } catch (error) {
        if (!request.signal.aborted) $('status').textContent=error.message;
      }
    },delay);
  }

  let drag;
  function adjacent(from,to) {
    return Number.isInteger(from) && Math.abs(from-to)===1 && !!outline.blocks[Math.max(from,to)]?.follows;
  }
  function move(from,to) {
    if (!adjacent(from,to)) return;
    if (base!==text) return scan(from,0,()=>move(from,to));
    const bytes=encoder.encode(text);
    const a=outline.blocks[from], b=outline.blocks[to];
    const raw=block=>decoder.decode(bytes.subarray(block.start,block.end));
    index=from;
    change(splice(text,[{...a,value:raw(b)},{...b,value:raw(a)}]));
    scan(to,0,()=>list.children[index]?.focus());
  }
  $('up').onclick=()=>move(index,index-1);
  $('down').onclick=()=>move(index,index+1);

  function render(selected) {
    if (typeof selected==='object') selected=outline.blocks.findIndex(block=>block.start===selected.start);
    index=Math.max(0,Math.min(selected,outline.blocks.length-1));
    $('append').disabled=false;
    $('add').disabled=!outline.blocks.length;
    $('status').textContent=(text===initial.text?'未修改':'草稿尚未写入')+' · 可编辑元素 '+outline.blocks.length;
    list.replaceChildren(...outline.blocks.map((block,i)=>{
      const label=block.text?.value || block.attrs.label?.value || block.attrs.title?.value || block.attrs.placeholder?.value || '';
      const el=action(block.tag+'  '+label.slice(0,48),()=>{
        if (base!==text) return scan(i);
        index=i;
        properties();
      });
      if (adjacent(i,i-1) || adjacent(i,i+1)) {
        el.draggable=true;
        el.ondragstart=event=>{
          drag=i;
          event.dataTransfer.setData('text/plain',block.tag);
          event.dataTransfer.effectAllowed='move';
        };
        el.ondragenter=el.ondragover=event=>{
          if (adjacent(drag,i)) {
            event.preventDefault();
            event.dataTransfer.dropEffect='move';
          }
        };
        el.ondrop=event=>{
          event.preventDefault();
          move(drag,i);
          drag=null;
        };
        el.ondragend=()=>{ drag=null; };
      }
      return el;
    }));
    properties();
  }

  function properties() {
    fields.replaceChildren();
    sample.replaceChildren();
    $('up').disabled=!adjacent(index,index-1);
    $('down').disabled=!adjacent(index,index+1);
    const block=outline.blocks[index];
    $('child').disabled=block?.child==null;
    if (!block) {
      $('append').onclick=()=>insert(outline.insert);
      return;
    }
    Array.from(list.children).forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)));
    const {tag,attrs,at}=block;
    const custom=tag==='nb-use' || tag==='nb-layout';
    const patches=new Map();
    const values=Object.fromEntries(Object.entries(attrs).map(([k,v])=>[k,v?.value]));
    let label=block.text?.value;
    function add(offset) {
      const delta=Array.from(patches.values()).reduce((n,p)=>n+
        (p.end<=offset?encoder.encode(p.value).length-(p.end-p.start):0),0);
      insert(offset+delta);
    }
    $('add').onclick=()=>add(block.start);
    $('child').onclick=()=>add(block.child);
    $('append').onclick=()=>add(outline.insert);
    function refresh(owner) {
      const next=splice(base,[...patches.values()]);
      change(next,owner);
      const cls=Object.hasOwn(components,tag) && tag.startsWith('nb-') ? tag : '';
      const classes=[cls,...['variant','size'].map(key=>values[key] && /^[a-z]+$/.test(values[key]) ? cls+'-'+values[key] : '')];
      const caption=label || values.label || values.title || values.placeholder || '';
      list.children[index].textContent=tag+'  '+caption.slice(0,48);
      const el=node(tag==='nb-button'?'button':'div',classes.join(' '),caption || tag);
      if (tag==='nb-button') el.disabled=values.disabled!=null;
      sample.replaceChildren(el);
    }
    function patch(key,value) {
      const original=attrs[key];
      values[key]=value;
      if (value===original?.value || (value==null && !original)) return patches.delete(key);
      const html=value==null ? '' : value==='' && key!=='alt' && !custom ? key : key+'="'+escape(value)+'"';
      patches.set(key,{start:original?.start ?? at,end:original?.end ?? at,value:(original?'':' ')+html});
    }
    function input(title,value,write) {
      const field=node('input','nb-input nb-input-sm');
      field.value=value || '';
      field.oninput=()=>{ write(field.value); refresh(field); };
      fields.append(labelled(title,field));
    }
    if (block.text && !/[\r\n]/.test(label)) input('元素文本',label,value=>{
      label=value;
      if (value===block.text.value) patches.delete(block);
      else patches.set(block,{...block.text,value:escape(value)});
    });
    function property(key,title) {
      if (attrs[key]===null || /[\r\n]/.test(attrs[key]?.value)) return;
      input(title,values[key],value=>patch(key,custom || key==='alt' ? value : value || null));
    }
    if (custom) {
      for (const key of Object.keys(attrs)) property(key,'参数 '+key);
      refresh();
      return;
    }
    if (['nb-card','nb-dialog','nb-drawer','nb-collapse'].includes(tag) || attrs.title) property('title','组件标题');
    if (tag==='img') property('alt','图片替代文本');
    if (['input','nb-input','nb-textarea'].includes(tag)) property('placeholder','占位文字');
    const control=['nb-input','nb-textarea','nb-select','nb-checkbox','nb-radio','nb-switch'].includes(tag);
    if (control) {
      property('label','字段标签');
      property('help','帮助文字');
    }
    if (tag==='nb-grid') property('columns','网格列数');
    if (tag!=='title') property('aria-label','无障碍名称');
    function select(key,title,options) {
      if (attrs[key]===null) return;
      const valuesByKey={'':'默认',...Object.fromEntries(options.split(' ').map(v=>[v,v]))};
      fields.append(labelled(title,choose(title,valuesByKey,values[key] || '',v=>{patch(key,v || null); refresh();})));
    }
    if (['nb-button','nb-badge','nb-tag','nb-alert'].includes(tag)) {
      select('variant','样式变体',tag==='nb-button'?'primary secondary outline ghost danger':
        tag==='nb-alert'?'success warning danger info':'primary success warning danger info');
    }
    if (['nb-button','nb-input','nb-select','nb-textarea','nb-dialog'].includes(tag)) select('size','组件尺寸','sm md lg');
    if (['nb-stack','nb-grid','nb-flex'].includes(tag)) select('gap','布局间距','1 2 3 4 5 6');
    function toggle(key,title) {
      if (attrs[key]===null) return;
      const field=node('input','');
      field.type='checkbox';
      field.checked=!!attrs[key];
      field.onchange=()=>{patch(key,field.checked?attrs[key]?.value ?? '':null); refresh();};
      fields.append(labelled(title,field));
    }
    if (control || ['nb-button','button','input'].includes(tag)) toggle('disabled','禁用组件');
    if (control) toggle('required','必填字段');
    if (['nb-input','nb-textarea'].includes(tag)) toggle('readonly','只读字段');
    if (['nb-checkbox','nb-radio','nb-switch'].includes(tag)) toggle('checked','默认选中');
    if (tag==='nb-collapse') toggle('open','默认展开');
    if (tag==='nb-button' && attrs.open!==null && attrs.close!==null) {
      const events={'':'无','close':'关闭当前对话框'};
      for (const [id,kind] of outline.targets) events['#'+id]='打开 '+kind+' · '+id;
      const current=attrs.close?'close':values.open?'#'+values.open.replace(/^#/,''):'';
      if (current && !events[current]) events[current]='保留 '+current;
      fields.append(labelled('点击事件',choose('点击事件',events,current,v=>{
        patch('open',v.startsWith('#')?v.slice(1):null);
        patch('close',v==='close'?'':null);
        refresh();
      })));
    }
    refresh();
  }

  function insert(start) {
    const kind=$('kind').value;
    let html=components[kind][1];
    if (kind==='nb-dialog' || kind==='nb-drawer') {
      let id='info', n=1;
      while (text.includes(id)) id='info'+(++n);
      html=html.replace('id="info"','id="'+id+'"');
    }
    change(splice(text,[{start,end:start,value:html+newline}]));
    scan({start});
  }
  $('kind').replaceChildren(...Object.entries(components).map(([k,[v]])=>new Option(v,k)));
  $('title').textContent=entry;
  $('review').onclick=()=>review(draft());
  code.value=text;
  code.oninput=()=>{
    change(typed(text,code.value,newline),code);
    scan(index,180);
  };
  code.onblur=()=>{ group=null; };
  code.ondrop=event=>{ if (drag!=null) event.preventDefault(); };
  const close=()=>{ if (text===initial.text || window.confirm('放弃当前页面未保存的修改？')) dialog.close(); };
  $('close').onclick=close;
  dialog.oncancel=event=>{ event.preventDefault(); close(); };
  dialog.onclose=()=>{
    clearTimeout(timer);
    pending?.abort();
    window.removeEventListener('beforeunload',guard);
    history.clear();
    code.value='';
    fields.replaceChildren();
    list.replaceChildren();
    sample.replaceChildren();
    for (const id of ['undo','redo','up','down','close','add','child','append','review']) $(id).onclick=null;
    code.ondrop=code.oninput=code.onblur=dialog.oncancel=dialog.onclose=null;
  };
  render(0);
  dialog.showModal();
}
