import {action, node, labelled, choose, post, editHistory} from './controls.js';
import {encoder,decoder,normalize,rawOffset,typed} from './ranges.js';
import {canvas,previewExample} from './canvas.js';
import {library,pageTemplate} from './library.js';

const $=id=>document.getElementById(id);
const code=$('code');
const paths={
  folder:'M2 5h7l2 3h11v12H2z',add:'M12 4v16M4 12h16',save:'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',
  undo:'M9 5l-6 6 6 6M3 11h11q7 0 7 8',redo:'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  desktop:'M2 4h20v13H2zM12 17v4m-4 0h8',tablet:'M4 3h16v18H4zM11 18h2',phone:'M6 2h12v20H6zM11 19h2',
  play:'M6 4l13 8-13 8z',box:'M12 2l10 5v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10',
  files:'M8 3h9l4 4v10H8zM4 7H3v14h13v-1',page:'M5 2h10l4 4v16H5zM9 11h6m-6 4h5',
  blocks:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17h7m-3.5-3.5v7',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  settings:'M3 6h4m4 0h10M3 17h10m4 0h4M7 4h4v4H7zM13 15h4v4h-4z',
  help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 2m0 3v.1',
  refresh:'M21 5v6h-6M3 19v-6h6M4 9a8 8 0 0 1 16-1M20 15a8 8 0 0 1-16 1',
  left:'M3 4h18v16H3zM9 4v16',right:'M3 4h18v16H3zM15 4v16',
  search:'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0M15 15l6 6',corner:'M5 4v12h15m-5-5 5 5-5 5',
  design:'M4 4h16v16H4zM4 10h16m-10 0v10',code:'M7 6l-5 6 5 6M17 6l5 6-5 6M14 4l-4 16',
  split:'M3 4h18v16H3zM12 4v16',edges:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
  open:'M14 3h7v7M21 3 10 14M10 5H4v15h15v-6',terminal:'M4 5l7 7-7 7M13 19h7',
  close:'M6 6l12 12M18 6 6 18',menu:'M3 5h18M3 12h18M3 19h18',image:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1',
  grid:'M3 4h18v16H3zM9 4v16m6-16v16M3 12h18',form:'M3 4h18v6H3zM3 14h18v6H3zM6 7h1',
  footer:'M3 6h18M3 11h18v8H3z',type:'M4 7V4h16v3M12 4v16m-4 0h8',text:'M3 5h18M3 10h13M3 15h18M3 20h9',
  button:'M5 6h14q3 0 3 3v6q0 3-3 3H5q-3 0-3-3V9q0-3 3-3M9 12h6',check:'M3 3h18v18H3zM7 12l3 3 7-7',
  link:'M9 15l6-6M7 11l-3 3a4 4 0 0 0 6 6l3-3m4-4 3-3a4 4 0 0 0-6-6l-3 3'
};
function icon(key){
  const make=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const svg=make('svg'),p=make('path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  for(const [k,v] of Object.entries({d:paths[key],fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linejoin':'round','stroke-linecap':'round'})) p.setAttribute(k,v);
  svg.append(p);
  return svg;
}
for(const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));
const button=(label,run,key)=>{
  const b=action(label,run);
  if(key)b.prepend(icon(key));
  b.type='button';
  return b;
};
const basename=entry=>entry.split('/').pop();
const isPage=entry=>/\.(?:nbhtml|html?)$/i.test(entry);
const dirty=t=>t.digest===null || t.text!==t.base;
const tabs=new Map(),folded=new Set();
const changed=()=>[...tabs.values()].filter(dirty);
const narrow=()=>innerWidth<=850;
let project,tree,current,documentTab,storageKey,mode='design',pane='library',selectedFile;
let layout={width:1280,height:800,zoom:'0',left:244,right:272,edges:false};
let busy=false,refreshing=false,version=0,scanTimer,draftTimer;
let errors=0,warnings=0;
function notice(msg,level='info'){
  $('status').textContent=msg;
  if(level==='info') return;
  if(level==='error') errors++;
  if(level==='warning') warnings++;
  $('issues').textContent=`错误 ${errors}　警告 ${warnings}`;
  $('log').prepend(node('div',level,new Date().toLocaleTimeString()+'  '+msg));
  if($('log').childElementCount>80) $('log').lastChild.remove();
  if(level==='error') $('output').hidden=false;
}
function fail(e){notice(e.message || String(e),'error');}
$('console').onclick=$('issues').onclick=()=>$('output').hidden=!$('output').hidden;
$('hide-log').onclick=()=>$('output').hidden=true;
$('clear').onclick=()=>{errors=warnings=0;$('log').replaceChildren();$('issues').textContent='错误 0　警告 0';};
$('clear').click();
const modal=$('modal');
function ask(title,content,yes='确定',more=[],wide=false){
  if(modal.open) return Promise.resolve(null);
  modal.classList.toggle('wide',wide);
  modal.querySelector('h2').textContent=title;
  $('content').replaceChildren(...content);
  modal.querySelector('button').onclick=()=>modal.close('');
  const ok=button(yes);
  ok.className='primary';
  ok.type='submit';
  $('actions').replaceChildren(...more.map(([key,text])=>button(text,()=>modal.close(key))),ok);
  modal.querySelector('form').onsubmit=e=>{e.preventDefault();modal.close('yes');};
  modal.returnValue='';
  modal.showModal();
  $('content').querySelector('input,textarea')?.focus();
  return new Promise(resolve=>{modal.onclose=()=>resolve(modal.returnValue);});
}
function field(value){
  const input=node('input','');
  input.value=value;
  input.required=true;
  return input;
}
function external(href,label){
  const a=node('a','',label);
  a.href=href;a.target='_blank';a.rel='noopener';
  return a;
}
$('project').onclick=()=>{
  const url=document.querySelector('[name=manager]').content;
  const links=[external('/','主题、OpenAPI、CRUD 和静态页面 ↗')];
  if(url) links.unshift(external(url,'新建、打开或停止项目 ↗'));
  else links.push(node('p','','当前为单项目 dev 会话。使用 netbaui-rs studio 目录 启动多项目管理器。'));
  ask('项目 · '+project.name,links,'完成');
};
$('help').onclick=()=>ask('工作台快捷键',[
  node('p','','⌘ / Ctrl + S　审阅并保存全部草稿。⌘ / Ctrl + Z 撤销，Shift + Z 重做。'),
  node('p','','点击选中，双击编辑文本，Esc 选择父级，Enter 选择子级。Alt + ↑ / ↓ 排序，⌘ / Ctrl + C / V 复制粘贴，Delete 删除。'),
  node('p','','拖入容器中间进行嵌套，拖到边缘排序。点击组件可插入到选区或页面末尾。预览只显示静态结构，运行打开已保存的应用。'),
  node('p','','草稿仅用于当前浏览器标签页刷新恢复。请勿在源码中放置凭据。')],'知道了');

function remember(){
  try{localStorage.setItem('netba-layout',JSON.stringify({...layout,pane,mode}));}catch{}
}
function fit(){
  const box=$('stage');
  if(box.hidden || !box.clientWidth) return;
  const padding=parseFloat(getComputedStyle(box).paddingLeft)*2;
  const scale=parseFloat(layout.zoom)/100 || Math.max(.1,Math.min(1,(box.clientWidth-padding)/layout.width));
  $('dimensions').textContent=layout.width+' × '+layout.height;
  $('zoom').options[0].text='适应 '+Math.round(scale*100)+'%';
  $('surface').style.width=layout.width*scale+'px';
  $('surface').style.height=layout.height*scale+'px';
  Object.assign($('canvas').style,{width:layout.width+'px',height:layout.height+'px',transform:'scale('+scale+')'});
}
function layoutView(){
  for(const side of ['left','right']){
    document.body.classList.toggle('hide-'+side,!!layout['hide'+side]);
    document.body.style.setProperty('--'+side,layout[side]+'px');
  }
  for(const el of document.querySelectorAll('[data-width]')) el.classList.toggle('active',+el.dataset.width===layout.width);
  $('zoom').value=layout.zoom;
  $('edges').classList.toggle('active',layout.edges);
  for(const el of document.querySelectorAll('[data-pane]')) el.classList.toggle('active',pane===el.dataset.pane && !layout.hideleft);
  fit();
}
function updateLayout(changes){
  Object.assign(layout,changes);
  remember();
  layoutView();
}
for(const el of document.querySelectorAll('[data-width]')) el.onclick=()=>updateLayout({width:+el.dataset.width,height:({1280:800,768:1024,390:844})[el.dataset.width]});
$('dimensions').onclick=async()=>{
  const fields=[field(layout.width),field(layout.height)];
  for(const el of fields) Object.assign(el,{type:'number',min:240,max:4096});
  if(await ask('自定义预览尺寸',[labelled('宽度',fields[0]),labelled('高度',fields[1])])) updateLayout({width:+fields[0].value,height:+fields[1].value});
};
$('zoom').onchange=e=>updateLayout({zoom:e.target.value});
$('edges').onclick=()=>{updateLayout({edges:!layout.edges});art.style();};
for(const side of ['left','right']){
  $('collapse-'+side).onclick=()=>updateLayout({['hide'+side]:true});
  const bar=document.querySelector('[data-side='+side+']');
  const resize=x=>updateLayout({[side]:Math.max(190,Math.min(420,x))});
  bar.onpointerdown=e=>{bar.setPointerCapture(e.pointerId);document.body.classList.add('dragging');};
  bar.onpointermove=e=>{
    if(bar.hasPointerCapture(e.pointerId)) resize(side==='left'?e.clientX-60:innerWidth-e.clientX);
  };
  bar.onlostpointercapture=()=>document.body.classList.remove('dragging');
  bar.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')resize(layout[side]+(e.key==='ArrowLeft'?-12:12)*(side==='left'?1:-1));};
}
$('properties').onclick=()=>updateLayout({hideright:!layout.hideright,...(narrow()?{hideleft:true}:{})});
new ResizeObserver(fit).observe($('stage'));

const assets=new Map();
let reading=Promise.resolve();
async function asset(url,kind){
  try{
    const base=new URL(documentTab.entry,'https://local.invalid/');
    const u=new URL(url,base);
    if(u.origin!==base.origin) return;
    const entry=decodeURIComponent(u.pathname.slice(1));
    if(kind==='css' && !entry.endsWith('.css')) return;
    if(kind==='image' && !/\.(?:png|jpe?g|webp|avif|gif)$/.test(entry)) return;
    if(tabs.has(entry)) return tabs.get(entry).text;
    if(!assets.has(entry)){
      const next=reading.then(()=>post('work/read',{entry}));
      assets.set(entry,next);
      reading=next.catch(()=>{});
    }
    const data=await assets.get(entry);
    return kind==='css'?data.text:data.image;
  }catch{return;}
}
// Wait for the fixed, script-free frame document before attaching listeners.
if(!$('canvas').contentDocument?.querySelector('meta[http-equiv]')){
  await new Promise(resolve=>$('canvas').addEventListener('load',resolve,{once:true}));
}
const art=canvas({
  edit:(text,pos)=>{if(current===documentTab && !current.managed) modify(text,pos);},
  select:pos=>{if(documentTab) documentTab.pos=pos;},
  openCode:n=>{
    if(!documentTab) return;
    switchMode('split');
    const bytes=encoder.encode(documentTab.text);
    code.focus();
    code.setSelectionRange(...[n.start,n.end].map(pos=>normalize(decoder.decode(bytes.subarray(0,pos))).length));
  },
  notice,asset,keyboard,icon
});
function scan(delay=0){
  const id=++version;
  art.invalidate();
  clearTimeout(scanTimer);
  const t=documentTab;
  if(!t || mode==='code'){
    art.show(null);
    return;
  }
  scanTimer=setTimeout(async()=>{
    try{
      const {entry,text}=t;
      const data=t.parsed?.text===text?t.parsed.data:await post('work/scan',{entry,text});
      if(id!==version) return;
      t.parsed={text,data};
      art.show(data,text,t.pos,mode==='preview' || current!==t || t.managed);
      if(data.blocked)notice('存在不完整标签，请在源码模式中修正','warning');
    }catch(e){if(id===version) fail(e);}
  },delay);
}
function switchMode(next){
  if(!documentTab && current) next='code';
  if(current && current!==documentTab && next==='design') next='split';
  mode=next;
  for(const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('active',b.dataset.mode===mode);
  code.hidden=!current || !['split','code'].includes(mode);
  $('stage').hidden=!!current && mode==='code';
  $('surface').hidden=!documentTab;
  $('welcome').hidden=!!current;
  $('crumbs').hidden=mode==='code';
  updateLive();
  remember();
  scan();
  fit();
}
for(const el of document.querySelectorAll('[data-mode]')) el.onclick=()=>switchMode(el.dataset.mode==='preview' && mode==='preview'?'design':el.dataset.mode);
function updateLive(){
  const route=project.routes.find(r=>r.entry===documentTab?.entry);
  $('live').hidden=!route;
  if(route) $('live').href=new URL('./'+route.html.split('/').map(encodeURIComponent).join('/'),project.url);
}

function persist(){
  if(!storageKey) return;
  clearTimeout(draftTimer);
  try{
    const items=[...tabs.values()].map(t=>({entry:t.entry,...(dirty(t)?{text:t.text,digest:t.digest}:{})}));
    sessionStorage.setItem(storageKey,JSON.stringify({items,active:current?.entry}));
  }catch{
    try{sessionStorage.removeItem(storageKey);}catch{}
    notice('浏览器草稿空间不足，请及时保存','warning');
  }
}
function drawTabs(){
  const list=$('tabs');
  const scroll=list.scrollLeft;
  list.replaceChildren();
  for(const t of tabs.values()){
    const tab=node('div','tab'+(t===current?' current':'')+(t.conflict?' conflicted':''));
    const name=button(basename(t.entry)+(t.conflict?' !':dirty(t)?' •':''),()=>activate(t),'code');
    name.title=t.entry;
    const close=button('',()=>closeTab(t),'close');
    close.setAttribute('aria-label','关闭 '+t.entry);
    tab.append(name,close);
    list.append(tab);
  }
  list.scrollLeft=scroll;
  $('dirty').textContent=changed().length?changed().length+' 个文件未保存':'已保存';
  $('save').disabled=busy || !changed().length;
  const banner=$('conflict');
  banner.hidden=!current?.conflict;
  if(!banner.hidden) banner.replaceChildren('文件已在外部修改，草稿已保留。',button('比较与合并',()=>resolveConflict(current).catch(fail)));
  clearTimeout(draftTimer);
  draftTimer=setTimeout(persist,260);
}
function activate(t){
  if(current && current!==t) current.parsed=null;
  current=t;
  if(!t) documentTab=null;
  else if(isPage(t.entry)) documentTab=t;
  else if(!tabs.has(documentTab?.entry)) documentTab=[...tabs.values()].find(p=>isPage(p.entry));
  selectedFile=t?.entry;
  code.value=t?.text || '';
  code.readOnly=!t || t.managed;
  if(t) t.history.connect();
  else $('undo').disabled=$('redo').disabled=true;
  drawTabs();
  $('tabs').querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  const view=t && t!==documentTab ? (mode==='split' || t.entry.endsWith('.css')?'split':'code') : mode;
  switchMode(view);
  explorer();
  if(t?.managed) notice('托管文件只读，请在项目工具中修改');
  else if(t) notice(tree ? project.src+'/'+t.entry:'');
}
function createTab(entry,data,recovered){
  if(tabs.size>=48) throw new Error('请先关闭部分标签页');
  const t={entry,base:data?.text ?? '',text:data?.text ?? '',digest:data?.digest ?? null,managed:!!data?.managed};
  if(recovered?.text!=null){
    t.text=recovered.text;
    t.conflict=(recovered.digest!==t.digest || t.managed) && t.text!==t.base;
  }
  t.history=editHistory($('undo'),$('redo'),()=>({text:t.text,pos:t.pos}),saved=>{
    Object.assign(t,saved);
    t.group=0;
    code.value=t.text;
    drawTabs();
    scan();
  },Math.max(2,Math.min(60,Math.floor(6000000/Math.max(t.text.length,1)))));
  tabs.set(entry,t);
  return t;
}
async function openFile(entry){
  try{
    const data=tabs.has(entry)?null:await post('work/read',{entry});
    activate(tabs.get(entry) || createTab(entry,data));
    if(narrow())updateLayout({hideleft:true});
  }catch(e){fail(e);}
}
async function closeTab(t){
  if(dirty(t) && !await ask('放弃未保存的更改？',[node('p','',t.entry)],'放弃草稿')) return;
  tabs.delete(t.entry);
  if(t===documentTab)documentTab=null;
  if(t===current || !documentTab) activate(t===current?[...tabs.values()].at(-1):current);
  else drawTabs();
  persist();
}
function modify(text,pos,typing=false){
  if(!current || current.managed || text===current.text) return;
  const now=Date.now();
  if(!typing || !current.group || now-current.group>550) current.history.remember();
  current.group=typing?now:0;
  current.text=text;
  current.pos=pos;
  if(!typing) code.value=text;
  drawTabs();
  scan(typing?180:0);
}
code.oninput=()=>{
  const nl=current.text.match(/\r\n?|\n/)?.[0] || '\n';
  modify(typed(current.text,code.value,nl),current.pos,true);
};
function cursor(){
  const before=code.value.slice(0,code.selectionStart);
  $('cursor').textContent='行 '+before.split('\n').length+'　列 '+(before.length-before.lastIndexOf('\n'));
  if(current===documentTab && mode==='split'){
    art.locate(encoder.encode(current.text.slice(0,rawOffset(current.text,code.selectionStart))).length);
  }
}
code.onclick=code.onkeyup=cursor;
function keyboard(e){
  if(modal.open || e.isComposing || busy) return;
  const command=e.metaKey || e.ctrlKey;
  const key=e.key.toLowerCase();
  const field=e.target.matches?.('input,select,textarea,[contenteditable]') && e.target!==code;
  if(command && key==='s'){e.preventDefault();save();return;}
  if(field || !current) return;
  if(command && (key==='z' || key==='y')){
    e.preventDefault();
    $(e.shiftKey || key==='y'?'redo':'undo').click();
    return;
  }
  if(e.target===code || mode==='code' || mode==='preview') return;
  const cmd=command?({c:'copy',v:'paste'})[key]:e.altKey?({arrowup:'up',arrowdown:'down'})[key]:
    ({escape:'parent',enter:'child',delete:'delete',backspace:'delete'})[key];
  if(cmd && !(key==='enter' && e.target.closest?.('button,a'))){e.preventDefault();art.command(cmd);}
}
document.addEventListener('keydown',keyboard);
window.addEventListener('pagehide',persist);
window.addEventListener('beforeunload',e=>{
  persist();
  if(changed().length){e.preventDefault();e.returnValue='';}
});

function previewCard(item){
  const sample=node('pre','hint',item.source.replace(/data:image[^"]+/g,'…'));
  sample.style.whiteSpace='pre-wrap';
  const frame=$('canvas').cloneNode(false);
  frame.removeAttribute('id');
  frame.title='组件示例';
  frame.removeAttribute('style');
  frame.onload=async()=>{
    try{
      const data=await post('work/scan',{entry:'example.html',text:item.source});
      if(frame.isConnected) previewExample(frame,data);
    }catch(e){fail(e);}
  };
  const info=[frame,sample,node('p','','原生事件 · '+item.events.join(' / '))];
  if(item.script) info.push(node('p','','只插入 HTML 宿主。按需将以下示例合入项目模块，卸载时释放控制器。'),node('pre','hint',item.script));
  if(item.fields.length) info.push(node('p','','属性 · '+item.fields.join(', ')));
  return ask(item.name+' · 默认示例',info,'插入').then(ok=>{if(ok)art.insert(item);});
}
function explorer(){
  if(!tree) return;
  const titles={files:'项目文件',pages:'页面',library:'组件库',tree:'DOM 结构'};
  $('panel-title').textContent=titles[pane];
  document.body.classList.toggle('tree',pane==='tree');
  for(const b of document.querySelectorAll('[data-pane]')) b.classList.toggle('active',pane===b.dataset.pane && !layout.hideleft);
  $('search').placeholder=pane==='library'?'搜索组件…':'搜索文件或路径…';
  $('refresh').hidden=pane==='library';
  $('sample').hidden=pane!=='library';
  const items=$('items'),q=$('search').value.trim().toLowerCase();
  items.replaceChildren();
  if(pane==='library'){
    const groups=new Map();
    for(const item of library){
      if(!(item.name+item.key+item.group).toLowerCase().includes(q)) continue;
      let group=groups.get(item.group);
      if(!group){
        group=node('div','palette');
        groups.set(item.group,group);
        items.append(node('h3','',item.group),group);
      }
      const b=button(item.name,()=>art.insert(item),item.icon);
      art.draggable(b,item);
      b.title=item.key+' · 点击插入，右键或 Shift + 点击预览';
      if(item.group==='NetbaUI') b.setAttribute('aria-label','NetbaUI '+item.name);
      b.onclick=e=>e.shiftKey || $('sample').ariaPressed==='true'?previewCard(item):art.insert(item);
      b.oncontextmenu=e=>{e.preventDefault();previewCard(item);};
      group.append(b);
    }
    if(!groups.size) items.append(node('p','','没有匹配组件'));
    return;
  }
  const commands=node('div','row');
  commands.append(button(pane==='pages'?'新建页面':'文件',()=>newFile(pane==='pages'),'add'));
  if(pane==='files')commands.append(button('目录',()=>operation('mkdir'),'folder'));
  const selected=tree.files.find(f=>f.entry===selectedFile);
  if(selected && !selected.managed && (selected.dir || selected.editable)){
    for(const [k,v] of Object.entries({copy:'复制',move:'移动',rename:'重命名'})) commands.append(button(v,()=>operation(k)));
  }
  items.append(commands);
  const files=tree.files.concat([...tabs.values()].filter(t=>t.digest===null && !tree.files.some(f=>f.entry===t.entry)).map(t=>({entry:t.entry,editable:true})));
  for(const f of files){
    if(pane==='pages' && (f.dir || !f.entry.startsWith(tree.pages+'/') || !isPage(f.entry))) continue;
    if(q && !f.entry.toLowerCase().includes(q)) continue;
    if(!q && pane==='files' && [...folded].some(p=>f.entry.startsWith(p+'/'))) continue;
    const name=q?f.entry:pane==='pages'?f.entry.slice(tree.pages.length+1):basename(f.entry);
    const b=button(name,()=>{
      selectedFile=f.entry;
      if(f.dir){
        if(folded.has(f.entry))folded.delete(f.entry);else folded.add(f.entry);
        explorer();
      }else openFile(f.entry);
    },f.dir?'folder':isPage(f.entry)?'page':'code');
    b.title=f.entry;
    b.disabled=!f.dir && !f.editable;
    b.className='file'+(f.entry===selectedFile?' active':'');
    b.style.setProperty('--level',q || pane==='pages'?0:f.entry.split('/').length-1);
    if(f.managed || f.dir)b.append(node('small','',f.dir?folded.has(f.entry)?'›':'⌄':'托管'));
    items.append(b);
  }
}
$('sample').onclick=()=>{$('sample').ariaPressed=String($('sample').ariaPressed!=='true');};
$('search').oninput=explorer;
for(const el of document.querySelectorAll('[data-pane]')) el.onclick=()=>{
  const next=el.dataset.pane;
  updateLayout({hideleft:pane===next && !layout.hideleft,...(narrow()?{hideright:true}:{})});
  pane=next;
  $('search').value='';
  explorer();
  remember();
};
function selectedDir(){
  return tree.files.find(f=>f.entry===selectedFile)?.dir?selectedFile+'/':(selectedFile?.slice(0,selectedFile.lastIndexOf('/')+1) || '');
}
async function newFile(page=false){
  if(!tree)return;
  const path=field((page || pane!=='files'?tree.pages+'/':selectedDir())+'untitled.html');
  const template=choose('模板',{'blank':'空白页面','home':'响应式首页','empty':'空白文件'},'blank',()=>{});
  const ok=await ask('新建文件',[labelled('相对路径',path),labelled('模板',template),node('p','','相对于 '+project.src+'，支持 HTML、NBHTML、CSS、JS 和 TS。')],'新建');
  if(!ok)return;
  const entry=path.value.trim();
  if(!/^[^\\:?#<>|"*]+$/.test(entry) || entry.split('/').some(p=>!p || p.startsWith('.')) ||
    (!isPage(entry) && !/\.(?:css|m?[jt]s)$/i.test(entry))) return notice('文件路径或扩展名无效','error');
  if(tabs.has(entry) || tree.files.some(f=>f.entry===entry))return notice('文件已存在','error');
  const text=isPage(entry) && template.value!=='empty'?pageTemplate(template.value==='home'):'';
  const t=createTab(entry,null,{text,digest:null});
  if(isPage(entry))mode='design';
  activate(t);
  if(isPage(entry)){pane='library';$('search').value='';explorer();}
}
$('new').onclick=()=>newFile();
$('start').onclick=()=>newFile(true);
function compare(before,after){
  const box=node('div','compare');
  box.append(node('pre','',before??'（新文件）'),node('pre','',after??'（移除）'));
  return box;
}
async function resolveConflict(t){
  const data=tree.files.some(f=>f.entry===t.entry)?await post('work/read',{entry:t.entry}):null;
  const merge=node('textarea','');
  merge.value=t.text;
  merge.setAttribute('aria-label','合并结果');
  const ok=await ask('处理冲突 · '+t.entry,[node('p','','左侧是当前磁盘版本，右侧是草稿。可在下方合并，再审阅保存。'),
    compare(data?.text,t.text),merge],data?.managed?'关闭':'保留合并结果',[['reload','放弃草稿并重新载入']],true);
  if(!ok || (data?.managed && ok==='yes')) return;
  if(ok==='reload' && !data){tabs.delete(t.entry);activate([...tabs.values()].at(-1));return;}
  t.digest=data?.digest ?? null;
  t.base=data?.text ?? '';
  t.managed=!!data?.managed;
  t.conflict=false;
  if(ok==='reload'){
    t.text=t.base;
    t.history.clear();
  }else modify(typed(t.text,merge.value,t.text.match(/\r\n?|\n/)?.[0] || '\n'));
  activate(t);
}
async function refresh(redraw=false){
  if(refreshing || busy || modal.open || !tree) return;
  refreshing=true;
  try{
    const updated=await post('work/tree',{watch:[...tabs.keys()]});
    if(busy)return;
    tree=updated;
    assets.clear();
    for(const t of tabs.values()){
      const f=tree.files.find(f=>f.entry===t.entry);
      const conflict=(f?.digest ?? null)!==t.digest || !!f?.managed!==!!t.managed;
      if(conflict && !t.conflict) notice('检测到外部更改 · '+t.entry,'warning');
      t.conflict=conflict;
    }
    project=await post('state');
    drawTabs();
    if(redraw){explorer();scan();}
  }catch(e){fail(e);}finally{refreshing=false;}
}
$('refresh').onclick=()=>refresh(true);
window.addEventListener('focus',()=>{if(!document.hasFocus() || document.activeElement===$('canvas'))return; refresh();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
function report(result){
  for(const w of result.warnings)notice(w.message,'warning');
  const {html,css,js,other}=result.totals;
  notice(`构建完成 · ${result.ms} ms · 重建 ${result.rebuilt.length} 页 · HTML ${html} B · CSS ${css} B · JS ${js} B · 其他 ${other} B`,'build');
}
async function review(operation){
  if(busy) return;
  art.finish();
  const pending=changed();
  if(operation && pending.length)return notice('请先保存所有草稿','warning');
  if(!operation && !pending.length)return;
  const conflict=pending.find(t=>t.conflict);
  if(conflict){activate(conflict);return resolveConflict(conflict);}
  const edits=pending.map(({entry,digest,text})=>({entry,digest,text}));
  busy=true;
  drawTabs();
  try{
    const plan=await post('work/plan',{revision:tree.revision,edits,operation});
    const info=[node('p','','已通过暂存构建检查。左侧为原文件，右侧为拟写入内容。')];
    for(const [name,create] of plan.folders || [])info.push(node('h3','',(create?'新建目录 ':'移除空目录 ')+name));
    for(const c of plan.changes)info.push(node('h3','',c.file),compare(c.before,c.kind==='remove'?null:c.after));
    if(!await ask('审阅变更',info,'确认写入并构建',[],true))return;
    if(edits.some(e=>tabs.get(e.entry)?.text!==e.text)) throw new Error('草稿已改变，请重新审阅');
    const result=await post('apply',{id:plan.id});
    if(operation?.kind==='move'){
      for(const [entry,t] of [...tabs]){
        if(entry===operation.from || entry.startsWith(operation.from+'/')){
          tabs.delete(entry);
          t.entry=operation.to+entry.slice(operation.from.length);
          tabs.set(t.entry,t);
        }
      }
    }
    for(const e of edits){
      const t=tabs.get(e.entry);
      if(!t)continue;
      const saved=await post('work/read',{entry:e.entry});
      if(saved.text!==e.text){t.conflict=true;continue;}
      t.base=e.text;
      t.digest=saved.digest;
      t.conflict=false;
    }
    selectedFile=operation?.to || current?.entry;
    persist();
    report(result);
  }catch(e){fail(e);}finally{
    busy=false;
    drawTabs();
    await refresh(true);
    updateLive();
  }
}
async function operation(kind){
  const from=selectedFile;
  const path=field(kind==='mkdir'?selectedDir()+'new-folder':from);
  const label=({mkdir:'新建目录',copy:'复制',move:'移动',rename:'重命名'})[kind];
  if(!await ask(label,[labelled('目标路径',path),node('p','','相对于 '+project.src+'。不会自动改写导入路径。')],'审阅'))return;
  const to=path.value.trim();
  return review(kind==='mkdir'?{kind,to}:{kind:kind==='rename'?'move':kind,from,to});
}
function save(){review().catch(fail);}
$('save').onclick=save;
$('build').onclick=async()=>{
  if(busy)return;
  if(changed().length && !await ask('仅构建已保存的文件？',[node('p','','当前草稿不会写入。')],'继续构建'))return;
  busy=true;
  try{
    $('output').hidden=false;
    report(await post('work/build'));
  }catch(e){fail(e);}finally{busy=false;await refresh();}
};
async function start(){
  project=await post('state');
  tree=await post('work/tree');
  $('project').append(' · '+project.name);
  document.title=project.name+' · NetbaUI Studio';
  storageKey='netba-drafts-'+tree.key;
  let saved;
  try{
    const stored=JSON.parse(localStorage.getItem('netba-layout'));
    if(stored){
      layout={...layout,...stored};
      pane=layout.pane || pane;
      mode=layout.mode || mode;
    }
    saved=JSON.parse(sessionStorage.getItem(storageKey));
  }catch{}
  if(narrow())layout.hideleft=layout.hideright=true;
  layoutView();
  if(saved){
    for(const item of saved.items){
      const file=tree.files.find(f=>f.entry===item.entry);
      if(!file && item.text==null) continue;
      const data=file?await post('work/read',{entry:item.entry}).catch(()=>null):null;
      createTab(item.entry,data,item);
    }
    activate(tabs.get(saved.active) || [...tabs.values()].at(-1));
    if(changed().length)notice('已恢复 '+changed().length+' 份未保存草稿','build');
  }else{
    const first=project.routes.find(r=>r.html==='index.html') || project.routes[0];
    if(first)await openFile(first.entry);
    else activate(null);
  }
  if(project.error)notice(project.error,'error');
}
start().catch(fail);
