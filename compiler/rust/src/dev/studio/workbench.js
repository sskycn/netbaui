import {action, node, labelled, choose, post} from './controls.js';
import {encoder,decoder,normalize,rawOffset,typed,splice,escape} from './ranges.js';
import {indexStyles} from './styles.js';
import {canvas,previewExample} from './canvas.js';
import {library,pageTemplate,controller} from './library.js';

import {sessions} from './sessions.js';
import {draftStore,changes,mergeBlocks} from './drafts.js';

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
let busy=false,refreshing=false,version=0,scanTimer,draftTimer,drafts;
let restoring=true,paint,loading;
function paintSource(){
  if(code.hidden)return;
  if(paint)return paint();
  loading??=import('./editor.js').then(({editor})=>{
    paint=editor(code,()=>current,notice,['section','article','header','footer','button','input','label','form','aside','main','span','div','nav',...library.map(item=>item.key)],storageKey);
    paint();
  }).catch(fail);
}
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
function fail(e){
  notice(e.message || String(e),'error');
  if(e.diagnostic)locationButton(e.diagnostic);
}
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
  node('p','','拖入容器中间进行嵌套，拖到边缘排序。点击组件可插入到选区或页面末尾。预览临时编译所有草稿，运行打开已保存的应用。'),
  node('p','','草稿保存在本机浏览器的当前来源，可通过版本记录找回。请勿在源码中放置凭据。')],'知道了');

function remember(){
  try{localStorage.setItem('netba-layout',JSON.stringify({...layout,pane,mode}));}catch{}
}
function fit(){
  const box=$('stage');
  if(box.hidden || !box.clientWidth) return;
  const padding=parseFloat(getComputedStyle(box).paddingLeft)*2;
  const scale=parseFloat(layout.zoom)/100 || Math.max(.1,Math.min(1,(box.clientWidth-padding)/layout.width));
  if(mode==='preview')fitPreview(box.clientWidth-padding);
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
    if((kind==='css'||kind==='sheet') && !entry.endsWith('.css')) return;
    if(kind==='image' && !/\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i.test(entry)) return;
    if(tabs.has(entry)){
      const t=tabs.get(entry);
      return kind==='sheet'?{entry,text:t.text,digest:t.digest,managed:t.managed}:t.text;
    }
    if(!assets.has(entry)){
      const next=reading.then(()=>post('work/read',{entry}));
      assets.set(entry,next);
      reading=next.catch(()=>{});
    }
    const data=await assets.get(entry);
    if(kind==='sheet')return {entry,...data};
    return kind==='css'?data.text:data.image;
  }catch{return;}
}
// Wait for the fixed, script-free frame document before attaching listeners.
if(!$('canvas').contentDocument?.querySelector('meta[http-equiv]')){
  await new Promise(resolve=>$('canvas').addEventListener('load',resolve,{once:true}));
}
const art=canvas({
  transfer:async args=>(await import('./transfer.js')).transfer({...args,tabs,tree,relative,ask}),
  edit:(text,pos,files=[],parsed)=>{
    if(current!==documentTab || current.managed)return;
    try{
      const items=[{t:current,text,pos}];
      for(const {sheet,text:next,create} of files){
        const t=tabs.get(sheet.entry) || createTab(sheet.entry,create?null:sheet);
        if(t.text!==sheet.text || t.conflict)throw new Error('关联文件已更改，请刷新后重试');
        items.push({t,text:next,create});
      }
      editsHistory.commit(items);
      if(parsed && current.text===text)current.parsed={text,data:parsed};
    }catch(e){fail(e);scan();}
  },
  select:pos=>{if(documentTab) documentTab.pos=pos;},
  openCode:n=>{
    if(!documentTab) return;
    switchMode('split');
    const bytes=encoder.encode(documentTab.text);
    paint?.reveal();
    code.focus();
    code.setSelectionRange(...[n.start,n.end].map(pos=>normalize(decoder.decode(bytes.subarray(0,pos))).length));
  },
  notice,asset,keyboard,icon,extract,bind:dataEditor,instance:(n,cmd)=>component(n,cmd)
});
let pendingPreview;
function scan(delay=0){
  const id=++version;
  pendingPreview?.abort();
  pendingPreview=null;
  art.invalidate();
  clearTimeout(scanTimer);
  const t=documentTab;
  if(mode==='preview' && t){
    art.show(null);
    pendingPreview=new AbortController();
    renderPreview(t,id,pendingPreview.signal).catch(e=>{if(id===version)fail(e);});
    return;
  }
  if(!t || mode==='code'){
    art.show(null);
    return;
  }
  const render=async()=>{
    if(id!==version)return;
    try{
      const {entry,text}=t;
      const data=t.parsed?.text===text?t.parsed.data:await post('work/scan',{entry,text});
      if(id!==version) return;
      data.key=storageKey;
      data.entry=entry;
      data.source=(sheet,offset)=>{
        if(t.text!==text)return;
        const css=tabs.get(sheet.entry);
        if(sheet.entry && css && css.text!==sheet.text)return;
        const bytes=encoder.encode(sheet.text);
        const line=normalize((sheet.entry?'':decoder.decode(encoder.encode(text).subarray(0,sheet.start)))+decoder.decode(bytes.subarray(0,offset))).split('\n').length;
        jump(sheet.entry || entry,line);
      };
      await indexStyles(data,href=>asset(href,'sheet'),notice);
      if(id!==version)return;
      t.parsed={text,data};
      art.show(data,text,t.pos,mode==='preview' || current!==t || t.managed);
      if(t.reveal!=null){
        art.locate(t.reveal);
        delete t.reveal;
      }
      if(data.blocked)notice('存在不完整标签，请在源码模式中修正','warning');
    }catch(e){if(id===version) fail(e);}
  };
  // Let visual changes publish their rebased spans before dispatch. Start
  // the next parse ahead of the project journal's queued write.
  if(delay)scanTimer=setTimeout(render,delay);
  else queueMicrotask(render);
}
function switchMode(next){
  if(!documentTab && current) next='code';
  if(current && current!==documentTab && next==='design') next='split';
  mode=next;
  // The workbench is visible before the initial draft has been restored.
  // Enable page actions only once there is an actual target.
  $('data-center').disabled=!documentTab || current!==documentTab || current.managed || mode==='preview';
  $('data-debug').disabled=!documentTab;
  $('debug-actions').hidden=mode!=='preview' || !debugData;
  if(mode!=='preview'){debugData=false;multiple=false;$('devices-preview').classList.remove('active');}
  for(const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('active',b.dataset.mode===mode);
  code.hidden=!current || !['split','code'].includes(mode);
  $('source-pane').hidden=$('fold').hidden=code.hidden;
  paintSource();
  $('stage').hidden=!!current && mode==='code';
  $('surface').hidden=!documentTab || mode==='preview';
  $('runtime').hidden=mode!=='preview';
  if(mode!=='preview')$('runtime').replaceChildren();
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
  if(restoring || !drafts)return;
  clearTimeout(draftTimer);
  draftTimer=null;
  return drafts.write(tabs,current?.entry);
}
function storageError(){
  notice('草稿存储失败，已保留最近成功版本。请审阅保存或备份源码。','error');
}
$('versions').onclick=async()=>{
  if(!drafts || !current)return notice('当前没有可用的草稿存储','warning');
  const t=current;
  try{
    await persist();
    const versions=(await drafts.history(t.entry)).filter(Boolean);
    if(current!==t)return;
    const before=t.text,usage=drafts.usage();
    const list=choose('草稿版本',Object.fromEntries(versions.map((v,i)=>[i,new Date(v.time).toLocaleString()+' · '+(v.session?.slice(0,6) || '浏览器')+' · '+(i+1)])),'0',()=>{});
    const diff=node('div','');
    const file=node('input','');
    file.type='file';
    file.accept='.json';
    let selected=versions[0]?.text ?? before;
    list.onchange=()=>{selected=versions[list.value].text;diff.replaceChildren(compare(before,selected));};
    if(versions.length)list.onchange();
    else list.hidden=true;
    file.onchange=async()=>{
      const item=file.files[0];
      if(!item)return;
      try{
        if(item.size>16*1024*1024)throw new Error();
        const data=JSON.parse(await item.text());
        if(data.entry!==t.entry || typeof data.text!=='string' || encoder.encode(data.text).length>4194304)throw new Error();
        selected=data.text;
        list.selectedIndex=-1;
        diff.replaceChildren(compare(before,selected));
      }catch{file.value='';diff.replaceChildren(node('p','','无法导入，请选择此文件的草稿备份'));selected=before;}
    };
    const download=text=>{
      const link=node('a','');
      link.download=basename(t.entry)+'.draft.json';
      link.href=URL.createObjectURL(new Blob([JSON.stringify({entry:t.entry,text})],{type:'application/json'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    };
    const stats=usage?'项目草稿 · '+(usage.used/1048576).toFixed(2)+' / '+usage.capacity/1048576+' MiB · '+usage.count+' / '+usage.limit+' 版 · 活动 '+usage.active:'项目同步失败 · 仅浏览器草稿';
    const ok=await ask('恢复草稿版本',[node('p','',stats),list,button('导出当前内容',()=>download(before)),button('导出选中版本',()=>download(selected)),labelled('导入备份',file),diff],'恢复到编辑器',usage?[['prune','清理本文件历史']]:[],true);
    if(t!==current || before!==t.text)return;
    if(ok==='yes')modify(selected);
    if(ok==='prune' && await ask('清理本文件历史',[node('p','','删除本文件的非活动历史，保留活动冲突版本。建议先导出所需版本。')],'确认清理')){
      if(await drafts.prune(t.entry,usage.stamp))notice('已清理非活动历史，上一代项目索引仍用于异常恢复','build');
    }
  }catch(e){fail(e);}
};
function drawTabs(schedule=true){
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
  const peer=current && !current.conflict && drafts?.peer(current.entry);
  banner.hidden=!current?.conflict && !peer;
  if(!banner.hidden)banner.replaceChildren(peer?'另一个窗口有草稿 · '+peer.session.slice(0,6)+' · v'+peer.version:'文件已在外部修改，草稿已保留。',button('比较与合并',()=>resolveConflict(current,peer).catch(fail)));
  if(schedule && !draftTimer && !restoring)draftTimer=setTimeout(persist,120);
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
  editsHistory.update();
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
  const t={entry,past:[],future:[],base:data?.text ?? '',text:data?.text ?? '',digest:data?.digest ?? null,managed:!!data?.managed};
  if(recovered?.text!=null){
    t.text=recovered.text;
    t.conflict=(recovered.digest!==t.digest || t.managed) && t.text!==t.base;
    if(t.conflict){
      t.digest=recovered.digest;
      t.base=recovered.base ?? '';
    }
  }
  tabs.set(entry,t);
  editsHistory.reopened(entry);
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
  editsHistory.forget(t);
  tabs.delete(t.entry);
  if(t===documentTab)documentTab=null;
  if(t===current || !documentTab) activate(t===current?[...tabs.values()].at(-1):current);
  else drawTabs();
  persist();
}
const editsHistory=changes($('undo'),$('redo'),tabs,()=>current,(typing,primary)=>{
  if(!tabs.has(current?.entry) && primary)activate(primary);
  if(!typing)code.value=current.text;
  // Persist the first edit immediately. drawTabs schedules the trailing
  // snapshot for both canvas gestures and typing. Save and close flush it.
  if(!draftTimer)persist();
  paintSource();
  drawTabs();
  scan(typing?150:0);
  if(!typing && primary && ['library','files'].includes(pane))explorer();
},notice);
function modify(text,pos,typing=false){
  if(!current || current.managed)return;
  editsHistory.commit([{t:current,text,pos}],typing);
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
  if(command && e.shiftKey && key==='f'){e.preventDefault();$('find').click();return;}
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
  if(item.script) info.push(node('p','','插入时生成原生宿主、模块初始化与清理代码。在真实预览中验证。'),node('pre','hint',controller(item,'example-'+item.key)));
  if(item.fields.length) info.push(node('p','','属性 · '+item.fields.join(', ')));
  return ask(item.name+' · 默认示例',info,'插入').then(ok=>{if(ok)art.insert(item);});
}
function explorer(){
  mediaSession?.abort();
  if(!tree) return;
  const titles={assets:'素材资源',files:'项目文件',pages:'页面',library:'组件库',tree:'DOM 结构'};
  $('panel-title').textContent=titles[pane];
  document.body.classList.toggle('tree',pane==='tree');
  for(const b of document.querySelectorAll('[data-pane]')) b.classList.toggle('active',pane===b.dataset.pane && !layout.hideleft);
  $('search').placeholder=pane==='library'?'搜索组件…':'搜索文件或路径…';
  $('refresh').hidden=pane==='library';
  $('sample').hidden=pane!=='library';
  const items=$('items'),q=$('search').value.trim().toLowerCase();
  items.replaceChildren();
  items.onclick=null;
  if(pane==='assets')return mediaPanel(items,q);
  if(pane==='library'){
    const favorites=new Set();
    const key=tree.key+'-favorites';
    try{for(const id of JSON.parse(localStorage.getItem(key) || '[]'))favorites.add(id);}catch{}
    items.onclick=e=>{
      const id=e.target.closest('[data-favorite]')?.dataset.favorite;
      if(!id)return;
      if(favorites.has(id))favorites.delete(id);else favorites.add(id);
      try{localStorage.setItem(key,JSON.stringify([...favorites]));explorer();}
      catch{notice('无法保存收藏','warning');}
    };
    function star(id,name){
      const active=favorites.has(id);
      const b=node('button','favorite',active?'★':'☆');
      b.type='button';
      b.dataset.favorite=id;
      b.setAttribute('aria-pressed',String(active));
      b.setAttribute('aria-label','收藏 '+name);
      return b;
    }
    componentPanel(items,q,star,favorites);
    const groups=new Map();
    for(const item of library){
      if(!(item.name+item.key+item.group).toLowerCase().includes(q)) continue;
      const category=favorites.has(item.key)?'已收藏':item.group;
      let group=groups.get(category);
      if(!group){
        group=node('div','palette');
        groups.set(category,group);
        if(category==='已收藏')items.prepend(node('h3','',category),group);
        else items.append(node('h3','',category),group);
      }
      const b=button(item.name,()=>art.insert(item),item.icon);
      art.draggable(b,item);
      b.title=item.key+' · 点击插入，右键或 Shift + 点击预览';
      if(item.group==='NetbaUI') b.setAttribute('aria-label','NetbaUI '+item.name);
      b.onclick=e=>e.shiftKey || $('sample').ariaPressed==='true'?previewCard(item):art.insert(item);
      b.oncontextmenu=e=>{e.preventDefault();previewCard(item);};
      const pair=node('div','palette-entry');
      pair.append(b,star(item.key,item.name));
      group.append(pair);
    }
    if(!groups.size) items.append(node('p','','没有匹配组件'));
    return;
  }
  const commands=node('div','row');
  commands.append(button(pane==='pages'?'新建页面':'文件',()=>newFile(pane==='pages'),'add'));
  if(pane==='files')commands.append(button('目录',()=>operation('mkdir'),'folder'),button('工程历史',projectHistory));
  const selected=tree.files.find(f=>f.entry===selectedFile);
  if(selected && !selected.managed && (selected.dir || selected.editable || selected.mime)){
    if(isPage(selected.entry) && selected.entry!==tree.pages+'/index.html')commands.append(button('删除页面',()=>operation('remove')));
    if(/^components\/.+\.html$/.test(selected.entry))commands.append(button('删除组件',()=>operation('remove')));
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
      }else if(f.mime)explorer();else openFile(f.entry);
    },f.dir?'folder':isPage(f.entry)?'page':'code');
    b.title=f.entry;
    b.disabled=!f.dir && !f.editable && !f.mime;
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
async function resolveConflict(t,peer){
  const before=t.text;
  const data=peer?await drafts.read(peer):tree.files.some(f=>f.entry===t.entry)?await post('work/read',{entry:t.entry}):null;
  if(current!==t || t.text!==before)return;
  const parts=data && !t.managed && (!peer || data.digest===t.digest)
    ?mergeBlocks(t.base,t.text,data.text):[{ours:t.text,theirs:data?.text || '',at:0}];
  const conflicts=parts.filter(p=>typeof p!=='string');
  const contents=[];
  function region(value,label){
    const input=node('textarea','');
    input.value=value;
    input.setAttribute('aria-label',label);
    contents.push(input);
    return input;
  }
  const read=(value,input)=>typed(value,input.value,t.text.match(/\r\n?|\n/)?.[0] || '\n');
  let result;
  if(!conflicts.length){
    contents.push(node('p','','已合并独立修改，请核对下方结果再保存。'),compare(data?.text,t.text));
    const text=parts.join(''),field=region(text,'合并结果');
    result=()=>read(text,field);
  }else{
    contents.push(node('p','','其余更改已自动合并。左侧为当前草稿，右侧为'+(peer?'另一窗口的草稿。':'磁盘版本。')));
    for(const [i,part] of conflicts.entries()){
      contents.push(node('h3','','冲突 '+(i+1)+' · 原文件第 '+normalize(t.base.slice(0,part.at)).split('\n').length+' 行'),compare(part.ours,part.theirs));
      const field=region(part.ours,'合并结果 '+(i+1));
      let exact=part.ours;
      contents.push(button('使用当前',()=>{field.value=exact=part.ours;}),button('使用对方',()=>{field.value=exact=part.theirs;}));
      part.value=()=>read(exact,field);
    }
    result=()=>parts.map(p=>typeof p==='string'?p:p.value()).join('');
  }
  const ok=await ask('处理冲突 · '+t.entry,contents,data?.managed?'关闭':'保留合并结果',peer?[]:[['reload','放弃草稿并重新载入']],true);
  if(!ok || (data?.managed && ok==='yes') || t!==current || t.text!==before || tabs.get(t.entry)!==t)return;
  if(peer){
    drafts.acknowledge(peer);
    modify(result());
  }else{
    editsHistory.forget(t);
    if(ok==='reload' && !data){tabs.delete(t.entry);activate([...tabs.values()].at(-1));persist();return;}
    t.digest=data?.digest ?? null;
    t.base=data?.text ?? '';
    t.managed=!!data?.managed;
    t.conflict=false;
    if(ok==='reload')t.text=t.base;
    else modify(result());
  }
  activate(t);
  persist();
}
async function refresh(redraw=false){
  if(restoring || refreshing || busy || modal.open || !tree) return;
  refreshing=true;
  try{
    const watched=[...tabs.keys()];
    const updated=await post('work/tree',{watch:watched});
    if(busy || restoring || watched.some(entry=>!tabs.has(entry)))return;
    tree=updated;
    assets.clear();
    for(const t of tabs.values()){
      if(!watched.includes(t.entry))continue;
      const f=tree.files.find(f=>f.entry===t.entry);
      const conflict=(f?.digest ?? null)!==t.digest || !!f?.managed!==!!t.managed;
      if(conflict && !t.conflict) notice('检测到外部更改 · '+t.entry,'warning');
      t.conflict=conflict;
    }
    project=await post('state');
    await drafts.sync();
    drawTabs();
    if(redraw){explorer();scan();}
  }catch(e){fail(e);}finally{refreshing=false;}
}
$('refresh').onclick=()=>refresh(true);
window.addEventListener('focus',()=>{if(!document.hasFocus() || document.activeElement===$('canvas'))return; refresh();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();else persist();});
function report(result){
  for(const w of result.warnings){notice(w.message,'warning');locationButton(w);}
  const {html,css,js,other}=result.totals;
  notice(`构建完成 · ${result.ms} ms · 重建 ${result.rebuilt.length} 页 · HTML ${html} B · CSS ${css} B · JS ${js} B · 其他 ${other} B`,'build');
}
async function review(operation,proposal){
  if(busy) return;
  art.finish();
  const assetOnly=['asset','assets'].includes(operation?.kind);
  const pending=assetOnly?[]:changed();
  if(operation && pending.length)return notice('请先保存所有草稿','warning');
  if(!proposal && !operation && !pending.length)return;
  if(proposal && pending.length)throw Error('请先保存其他草稿，再联合生成');
  const conflict=pending.find(t=>t.conflict);
  if(conflict){activate(conflict);return resolveConflict(conflict);}
  const edits=proposal?proposal.files.map(({entry,file,text})=>({entry,digest:file?.digest ?? null,text})):pending.map(({entry,digest,text})=>({entry,digest,text}));
  const unchanged=()=>proposal?!changed().length:pending.length===changed().length && edits.every(e=>tabs.get(e.entry)?.text===e.text);
  busy=true;
  drawTabs();
  try{
    const written=await persist();
    const sync=await drafts.sync();
    if(!sync.ok)throw new Error('未能核实草稿版本，已阻止写入。请重试或导出草稿。');
    if(written?.ok===false)throw new Error('草稿未能同步，请导出备份或清理空间后重试');
    const shared=pending.find(t=>drafts.peer(t.entry));
    if(shared){activate(shared);return await resolveConflict(shared,drafts.peer(shared.entry));}
    const plan=await post('work/plan',{revision:tree.revision,edits,operation,retire:proposal?.retire,version:proposal?.version,draftStamp:sync.stamp});
    if((proposal || ['remove','restore'].includes(operation?.kind)) && plan.changes.some(c=>drafts.peer(c.file.slice(project.src.length+1))))throw Error('涉及其他窗口草稿，请比较后再保存');
    if(!plan.changes.length && !plan.folders?.length)return notice('内容没有变化');
    const info=[node('p','','已通过暂存构建检查。左侧为原文件，右侧为拟写入内容。')];
    if(proposal?.preserved?.length)info.push(node('p','warning','以下文件含手写代码，将原样保留。请检查调用方 · '+proposal.preserved.join('、')));
    for(const [name,create] of plan.folders || [])info.push(node('h3','',(create?'新建目录 ':'移除空目录 ')+name));
    for(const c of plan.changes){
      info.push(node('h3','',c.file));
      const owners=project.routes.filter(p=>p.dependencies?.includes(c.file.slice(project.src.length+1)));
      if(owners.length)info.push(node('p','','构建依赖 · '+owners.map(p=>p.entry).join('、')));
      if(c.kind==='asset' || /\.(?:png|svg|jpe?g|woff2?|ttf|otf|webp|gif|avif|ico)$/i.test(c.file))info.push(node('p','',c.kind==='remove'?'移除旧位置':(c.before?'替换资源':'新增资源')+' · '+Math.floor(c.after.length*3/4)+' B'));
      else info.push(compare(c.before,c.kind==='remove'?null:c.after));
    }
    if(!await ask('审阅变更',info,'确认写入并构建',[],true))return;
    if(!assetOnly && !unchanged()) throw new Error('草稿已改变，请重新审阅');
    const verified=await drafts.sync();
    if(!assetOnly && !unchanged())throw new Error('草稿已改变，请重新审阅');
    if(!verified.ok || verified.stamp!==sync.stamp)throw new Error('未能确认相同草稿版本，请刷新后重新审阅');
    if(pending.some(t=>drafts.peer(t.entry)))throw new Error('其他窗口新增了草稿，请比较后再保存');
    const result=await post('apply',{id:plan.id});
    if(operation?.kind==='move'){
      for(const [entry,t] of [...tabs]){
        if(entry===operation.from || entry.startsWith(operation.from+'/')){
          editsHistory.forget(t);
          tabs.delete(entry);
          t.entry=operation.to+entry.slice(operation.from.length);
          tabs.set(t.entry,t);
        }
      }
    }
    if(proposal || ['remove','restore'].includes(operation?.kind)){
      for(const c of plan.changes){
        const t=tabs.get(c.file.slice(project.src.length+1));
        if(c.kind==='remove' && t && !dirty(t)){editsHistory.forget(t);tabs.delete(t.entry);}
      }
      if(!tabs.has(current?.entry) || !tabs.has(documentTab?.entry))activate(tabs.get(current?.entry) || [...tabs.values()].at(-1));
    }
    if(proposal || ['remove','restore'].includes(operation?.kind) || operation?.kind==='move'){
      for(const c of plan.changes){
        const t=tabs.get(c.file.slice(project.src.length+1));
        if(!t || dirty(t) || c.kind==='remove')continue;
        const data=await post('work/read',{entry:t.entry});
        if(data.text!==c.after || dirty(t)){t.conflict=true;continue;}
        editsHistory.forget(t);
        Object.assign(t,{text:data.text,base:data.text,digest:data.digest,past:[],future:[],parsed:null});
        if(t===current){code.value=t.text;paintSource();}
      }
      editsHistory.update();
    }
    if(!proposal)for(const e of edits){
      const t=tabs.get(e.entry);
      if(!t)continue;
      const saved=await post('work/read',{entry:e.entry});
      if(saved.text!==e.text){t.conflict=true;continue;}
      t.base=e.text;
      t.digest=saved.digest;
      t.conflict=false;
    }
    selectedFile=operation?.to || current?.entry;
    await persist();
    drafts.published();
    report(result);
  }catch(e){fail(e);}finally{
    busy=false;
    drawTabs();
    // A regular save publishes the already displayed buffers. Replacing
    // their handles after the next click would cancel a drag in progress.
    await refresh(!!operation || !!proposal);
    if(!operation)explorer();
    updateLive();
  }
}
function historyLabel(record){
  return (record.interrupted?'未完成 · ':'')+new Date(Number(record.id.split('-')[0])).toLocaleString()+' · '+record.files.length+' 项 · '+(record.files[0] || '目录');
}
async function projectHistory(){
  try{
    const records=await post('work/history');
    if(!records.length)return notice('还没有工程历史');
    const list=node('select','');
    for(const item of records)list.add(new Option(historyLabel(item),item.id));
    const files=node('pre','');
    list.onchange=()=>{files.textContent=records[list.selectedIndex].files.join('\n');};
    list.onchange();
    if(await ask('工程历史',[labelled('恢复到操作前',list),files,node('p','','只撤销选中的操作。后续手写修改和其他窗口草稿会阻止覆盖。')],'审阅恢复')){
      return review({kind:'restore',id:list.value});
    }
  }catch(e){fail(e);}
}
async function operation(kind){
  const from=selectedFile;
  if(kind==='remove'){
    try{
      const owners=(await post('work/uses'))[from];
      if(owners?.length)throw Error('文件仍由以下文件引用 · '+owners.join('、'));
      const file=await post('work/read',{entry:from});
      return review({kind:'remove',entry:from,digest:file.digest});
    }catch(e){return fail(e);}
  }
  const path=field(kind==='mkdir'?selectedDir()+'new-folder':from);
  const label=({mkdir:'新建目录',copy:'复制',move:'移动',rename:'重命名'})[kind];
  if(!await ask(label,[labelled('目标路径',path),node('p','','相对于 '+project.src+'。可确定的静态引用将列入同一份审阅。')],'审阅'))return;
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
      mode=layout.mode==='preview'?'design':layout.mode || mode;
    }
    saved=JSON.parse(sessionStorage.getItem(storageKey));
  }catch{}
  let browser;
  try{browser=await draftStore(storageKey,storageError);}catch{storageError();}
  drafts=await sessions(storageKey,browser,notice,saved=>{
    if(restoring)return;
    drawTabs(false);
    if(saved)refresh(true);
  });
  saved=drafts.saved ?? saved;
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
  restoring=false;
  persist();
  if(project.error)fail({message:project.error,diagnostic:project.diagnostic});
}
start().catch(fail);

let multiple=false,debugData=false;
$('application').onclick=async()=>{
  if(busy)return;
  try{
    const {application}=await import('./application.js');
    await application({tree,tabs,ask,changed,notice,async commit(files,retire=[],preserved=[],version){
      if(busy || !files.length)return;
      if(files.some(f=>f.file?.managed || f.file?.conflict || (tabs.has(f.entry) && tabs.get(f.entry).text!==f.file?.text)))throw Error('文件已变化或只读，请重新核对');
      return review(undefined,{files,retire,preserved,version});
    }});
  }catch(e){fail(e);}
};
$('data-center').onclick=()=>dataEditor();
async function dataEditor(n,initial){
  const t=current;
  if(!t || t!==documentTab || t.managed || mode==='preview' || busy)return notice('请先打开一个可编辑的页面','warning');
  const before=t.text;
  try{
    const {editData}=await import('./data.js');
    const doc=t.parsed?.text===before?t.parsed.data:await post('work/scan',{entry:t.entry,text:before});
    if(t!==current || t.text!==before || n && !doc.nodes.includes(n))return;
    await editData({tab:t,doc,n,tree,tabs,project,ask,initial,relative,commit({entry,file,html,text,shared}){
      if(t!==current || busy || t.text!==before || t.conflict || file?.conflict)throw new Error('请重新核对当前文件');
      const files=[{entry,file,text}];
      if(shared)files.push(shared);
      if(tabs.size+files.filter(f=>!tabs.has(f.entry)).length>48)throw new Error('请先关闭部分标签页');
      if(files.some(f=>f.file?.managed || f.file?.conflict))throw new Error('关联文件只读或存在冲突');
      const changes=files.map(f=>({t:tabs.get(f.entry) || createTab(f.entry,f.file),text:f.text,create:!f.file}));
      editsHistory.commit([{t,text:html,pos:n?.start},...changes]);
    }});
  }catch(e){fail(e);}
}
for(const [key,action] of [['pause-flow','pause'],['next-step','next'],['resume-flow','resume']]){
  $(key).onclick=()=>{
    const frame=$('runtime').querySelector('iframe');
    if(!frame || !debugData)return;
    frame.contentWindow.postMessage({type:'step-control',action},new URL(frame.src).origin);
    $('pause-flow').disabled=action!=='resume';
  };
}
const filterTrace=row=>{row.hidden=!row.textContent.toLowerCase().includes($('trace-filter').value.toLowerCase());};
$('trace-filter').oninput=()=>{for(const row of $('log').children)if(row.dataset.trace)filterTrace(row);};
$('data-debug').onclick=()=>{
  $('pause-flow').disabled=false;
  $('trace-filter').value='';
  if(!documentTab)return notice('请打开页面','warning');
  debugData=true;
  multiple=false;
  $('output').hidden=false;
  notice('数据调试 · 仅临时构建，切回设计模式结束','build');
  switchMode('preview');
};
window.addEventListener('message',event=>{
  if(!debugData || mode!=='preview' || event.data?.type!=='page-data')return;
  const frame=$('runtime').querySelector('iframe');
  if(!frame || frame.contentWindow!==event.source || new URL(frame.src).origin!==event.origin)return;
  const {kind,target,text}=event.data;
  if(![kind,target,text].every(v=>typeof v==='string'))return;
  const page=documentTab;
  notice((kind+' · '+target+'  '+text).slice(0,2200),kind.endsWith('错误')?'error':'build');
  const row=$('log').firstElementChild;
  if(row){
    row.dataset.trace='true';
    row.prepend(document.createTextNode(new Date().toISOString().slice(11,23)+' '));
    try{if(JSON.parse(text)?.ms>100)row.prepend(document.createTextNode('慢操作 · '));}catch{}
    filterTrace(row);
  }
  if(['表达式','计算错误','状态','依赖','请求','响应','缓存命中'].includes(kind))row?.append(button('编辑数据源',async()=>{
    if(page!==documentTab || page!==current)return;
    switchMode('design');
    await dataEditor(null,{source:target});
  }));
  if(['动作','步骤结果','暂停'].includes(kind)){
    const match=/pageData\.events\[(\d+)\]/.exec(kind==='暂停'?target:text);
    if(match)row?.append(button('编辑事件',async()=>{
      if(page!==documentTab || page!==current)return;
      switchMode('design');
      await dataEditor(null,{event:Number(match[1])});
    }));
  }
  if(kind==='绑定')row?.append(button('编辑绑定',async()=>{
    if(page!==documentTab || page!==current)return;
    switchMode('design');
    const n=page.parsed?.data.nodes.find(item=>item.attrs?.id?.value===target);
    if(n)await dataEditor(n);
  }));
  row?.append(button('定位',async()=>{
    if(page!==documentTab)return;
    try{
      if(kind==='绑定' || kind==='错误' || kind==='组件错误' || kind==='校验错误' || kind.startsWith('执行')){
        const doc=page.parsed?.text===page.text?page.parsed.data:await post('work/scan',{entry:page.entry,text:page.text});
        const n=doc.nodes.find(n=>n.attrs?.id?.value===target);
        if(n && page===documentTab){
          page.reveal=n.start;
          activate(page);
          switchMode('split');
          return;
        }
      }
      const entry=kind.startsWith('接口')?'scripts/api.js':page.entry+'.data.js';
      const source=tabs.get(entry) || await post('work/read',{entry});
      const i=source.text.indexOf(JSON.stringify(target));
      if(page===documentTab)await jump(entry,i<0?1:source.text.slice(0,i).split('\n').length);
    }catch(e){fail(e);}
  }));
});
$('devices-preview').onclick=()=>{
  if(!documentTab)return;
  multiple=mode!=='preview' || !multiple;
  switchMode('preview');
};
function fitPreview(available){
  for(const frame of $('runtime').querySelectorAll('iframe')){
    const [width,height]=multiple?[+frame.width,+frame.height]:[layout.width,layout.height];
    const scale=parseFloat(layout.zoom)/100 || Math.max(.1,Math.min(1,available/width));
    frame.width=width;
    frame.height=height;
    frame.style.transform='scale('+scale+')';
    frame.parentNode.style.width=width*scale+'px';
    frame.parentNode.style.height=height*scale+'px';
  }
}
async function renderPreview(t,id,signal){
  const area=$('runtime');
  area.replaceChildren(node('p','','正在构建临时预览…'));
  $('devices-preview').classList.toggle('active',multiple);
  try{
    const edits=changed().map(({entry,digest,text})=>({entry,digest,text}));
    if(debugData)await (await import('./data.js')).previewEdits(t,tree,tabs,edits,project,signal);
    const result=await post('work/preview',{revision:tree.revision,edits},signal);
    if(id!==version)return;
    const page=result.pages.find(p=>p.entry===t.entry);
    if(!page)throw new Error('请选择可独立构建的页面入口');
    const url=new URL('./'+page.html.split('/').map(encodeURIComponent).join('/'),result.url);
    if(url.origin===location.origin || url.hostname!=='127.0.0.1')throw new Error('预览来源无效');
    area.replaceChildren();
    $('crumbs').textContent='临时构建 · '+edits.length+' 个草稿 · '+page.html;
    $('inspect').replaceChildren(external(url.href,'独立调试草稿 ↗'),node('p','','在新窗口使用浏览器开发者工具调试当前草稿。重新预览会替换本次临时构建。'));
    for(const warning of result.warnings)notice(warning.message,'warning');
    for(const [w,h] of multiple?[[1280,800],[768,1024],[390,844]]:[[layout.width,layout.height]]){
      const box=node('div','device-frame');
      const frame=node('iframe','');
      frame.title='临时预览 '+w;
      frame.setAttribute('sandbox','allow-scripts allow-same-origin');
      frame.referrerPolicy='no-referrer';
      frame.width=w;
      frame.height=h;
      frame.src=url.href;
      box.append(frame);
      if(multiple)area.append(node('h3','',w+' × '+h));
      area.append(box);
    }
    fit();
  }catch(e){
    if(id===version)area.replaceChildren(node('p','',e.message));
    throw e;
  }
}
function relative(entry,target){
  const from=entry.split('/').slice(0,-1),to=target.split('/');
  while(from.length && from[0]===to[0]){from.shift();to.shift();}
  return ('../'.repeat(from.length) || './')+to.join('/');
}
async function extract(n,source,model){
  const t=current,before=t.text;
  try{
    const tools=await import('./components.js');
    const result=await tools.extract({n,source,model,ask,field,relative,key:storageKey});
    if(!result || t!==current || before!==t.text)return;
    const {entry,markup,template}=result;
    if(tree.files.some(f=>f.entry===entry) || tabs.has(entry))throw new Error('组件文件已存在');
    const text=splice(before,[{start:n.start,end:n.end,value:markup}]);
    const exists=p=>tabs.has(p) || tree.files.some(f=>f.entry===p);
    const controller=t.entry+'.data.js',bundle=entry+'.bindings.json';
    if(exists(bundle))throw Error('已有同名组件绑定，请先核对');
    const create=[];
    if(result.ids.length && exists(controller)){
      const src=tabs.get(controller) || await post('work/read',{entry:controller});
      const {componentData}=await import('./transfer.js');
      const unit=componentData(src.text,result,t.entry,relative);
      if(unit){
        unit.links=model.links.filter(l=>/^\.{1,2}\//.test(l.href)).map(l=>({
          href:relative(entry,new URL(l.href,'https://project.invalid/'+t.entry).pathname.slice(1)),media:l.media}));
        unit.styles=[];
        for(const style of model.styles.filter(s=>s.plain)){
          const bytes=encoder.encode(style.text);
          for(const rule of await post('work/css',{text:style.text})){
            const match=/^([.#])([\w-]+)(:hover|:focus|:active|:disabled)?$/.exec(rule.selector);
            if(!match || !(match[1]==='#'?unit.ids:unit.classes).includes(match[2]))continue;
            let css=decoder.decode(bytes.subarray(rule.start,rule.at+1));
            if(/url\s*\(/i.test(css))throw Error('请将引用资源的规则放在独立样式表');
            for(const scope of rule.scope.slice().reverse())css=scope+' { '+css+' }';
            unit.styles.push({plain:true,text:css});
          }
        }
        if(src.conflict || current!==t || before!==t.text || exists(entry) || exists(bundle))throw Error('文件已变化，请重新提取');
        create.push({t:createTab(bundle,null),text:JSON.stringify(unit,null,2)+'\n',create:true});
      }
    }
    const fragment=createTab(entry,null);
    editsHistory.commit([{t,text,pos:n.start},{t:fragment,text:template+(before.includes('\r\n')?'\r\n':'\n'),create:true},...create]);
    result.remember(notice);
    explorer();
  }catch(e){notice(e.message,'warning');}
}
async function component(n,cmd,entry){
  const t=current;
  if(!t || t!==documentTab || t.managed)return notice('请先选择可编辑页面');
  const before=t.text;
  try{
    const {instance}=await import('./components.js');
    const pack=entry+'.bindings.json';
    const data=!n && (tabs.get(pack) || tree.files.some(f=>f.entry===pack) && await post('work/read',{entry:pack}));
    if(data?.conflict)throw Error('请先解决组件绑定冲突');
    const unit=data?JSON.parse(data.text):null;
    const result=await instance({t,n,cmd,entry,unit,ask,field,relative,openFile,tabs,project,key:storageKey});
    if(result==null || current!==t || before!==t.text)return;
    if(n)modify(splice(before,[{start:n.start,end:n.end,value:result}]),n.start);
    else art.insert({...(unit?result:{source:result}),group:'项目组件'});
  }catch(e){notice(e.message,'warning');}
}
function componentPanel(items,q,star,favorites){
  const paths=new Set([...tree.files.map(f=>f.entry),...tabs.keys()]);
  const matches=[...paths].filter(p=>p.startsWith('components/') && p.endsWith('.html') && p.toLowerCase().includes(q));
  if(matches.length)items.append(node('h3','','项目组件'));
  for(const entry of matches.sort((a,b)=>Number(favorites.has(b))-Number(favorites.has(a)))){
    const btn=button(basename(entry),()=>component(null,'insert',entry),'box');
    btn.className='file';
    const pair=node('div','palette-entry');
    pair.append(btn,star(entry,entry));
    items.append(pair);
  }
}
let mediaSession;
async function mediaPanel(items,q){
  const token=mediaSession=new AbortController();
  try{
    const {gallery}=await import('./media.js');
    if(token.signal.aborted)return;
    await gallery({items,q,tree,notice,review,fail,ask,field,signal:token.signal,insert:(f,el)=>{
      if(!documentTab || current!==documentTab)return el?undefined:notice('请先选择页面');
      const url=relative(current.entry,f.entry);
      if(f.mime.startsWith('image/')){
        const set=f.variants?.map(([entry,w])=>relative(current.entry,entry)+' '+w+'w').join(', ');
        const item={source:'<img'+(set?' srcset="'+escape(set)+'" sizes="100vw"':'')+' src="'+escape(url)+'" alt="'+escape(basename(f.entry))+'">',group:'素材'};
        return el?art.draggable(el,item):art.insert(item);
      }
      const item={font:basename(f.entry).split('.')[0],url,source:'<span></span>'};
      return el?art.draggable(el,item):art.insert(item);
    }});
  }catch(e){if(!token.signal.aborted)fail(e);}
}


async function jump(entry,line,column=1,needle=''){
  await openFile(entry);
  if(current?.entry!==entry)return;
  switchMode('code');
  const start=code.value.split('\n',line-1).reduce((sum,s)=>sum+s.length+1,0);
  const pos=needle?code.value.indexOf(needle,start):start+Math.max(0,column-1);
  paint?.reveal();
  code.focus();
  code.setSelectionRange(Math.max(0,pos),Math.max(0,pos)+needle.length);
  code.scrollTop=Math.max(0,(line-4)*parseFloat(getComputedStyle(code).lineHeight));
  cursor();
}
function locationButton({file,line,column}){
  if(!file || !tree || !line)return;
  const path=file.replaceAll('\\','/');
  const source=tree.files.find(f=>f.editable && (f.entry===path || path.endsWith('/'+project.src+'/'+f.entry) || path===project.src+'/'+f.entry));
  if(source)$('log').firstElementChild?.append(button('定位 '+source.entry+' · '+line,()=>jump(source.entry,line,column)));
}
$('find').onclick=async()=>{
  const query=field(code.hidden?'':code.value.slice(code.selectionStart,code.selectionEnd));
  const replace=field('');
  replace.required=false;
  if(!await ask('全局搜索替换',[labelled('查找文本',query),labelled('替换为',replace),node('p','','区分大小写，按字面文本匹配。优先搜索未保存草稿。')],'搜索'))return;
  try{
    const what=query.value;
    const found=(await post('work/search',{text:what})).filter(r=>!tabs.has(r.entry));
    for(const t of tabs.values()){
      const i=t.text.indexOf(what);
      if(i<0)continue;
      found.push({entry:t.entry,count:t.text.split(what).length-1,line:normalize(t.text.slice(0,i)).split('\n').length,managed:t.managed,original:t.text});
    }
    if(!found.length)return notice('没有匹配项');
    const list=found.map(({entry,line,count,managed},i)=>button(entry+' · '+line+' 行 · '+count+' 处'+(managed?' · 只读':''),()=>modal.close('go'+i)));
    const result=await ask('搜索结果 · '+found.length+' 个文件',[node('p','','点击文件定位。将 “'+what+'” 替换为 “'+replace.value+'” 时跳过托管文件，保存前仍需审阅。'),...list],'全部替换到草稿');
    if(!result)return;
    if(result.startsWith('go')){
      const r=found[Number(result.slice(2))];
      return jump(r.entry,r.line,1,what);
    }
    const targets=found.filter(r=>!r.managed);
    if(!targets.length || what===replace.value)return;
    if(tabs.size+targets.filter(r=>!tabs.has(r.entry)).length>48)throw new Error('替换范围过大，请缩小搜索范围');
    const prepared=[];
    for(const r of targets){
      const data=tabs.get(r.entry) || await post('work/read',{entry:r.entry});
      if(data.managed || data.conflict || (r.original!=null?data.text!==r.original:data.digest!==r.digest))throw new Error('文件已改变，请重新搜索');
      prepared.push({entry:r.entry,data,before:data.text,text:data.text.replaceAll(what,()=>replace.value)});
    }
    if(prepared.some(r=>r.data.text!==r.before || tabs.has(r.entry) && tabs.get(r.entry)!==r.data))throw new Error('文件已改变，请重新搜索');
    const edits=prepared.map(({entry,data,text})=>({t:tabs.get(entry) || createTab(entry,data),text}));
    if(!edits.some(e=>e.t===current))activate(edits[0].t);
    editsHistory.commit(edits);
  }catch(e){fail(e);}
};

$('diagnose').onclick=async()=>{
  const btn=$('diagnose');
  btn.disabled=true;
  art.finish();
  $('output').hidden=false;
  const tab=documentTab,original=tab?.text;
  const edits=changed().map(({entry,digest,text})=>({entry,digest,text}));
  let count=0;
  const valid=()=>tab?.text===original && changed().length===edits.length && edits.every(e=>tabs.get(e.entry)?.text===e.text);
  function report(msg,level,where){
    if(level==='warning' && ++count>60)return;
    notice(msg,level);
    if(!where?.file)return;
    const path=where.file.replaceAll('\\','/');
    const entry=[...tabs.keys(),...tree.files.filter(f=>f.editable).map(f=>f.entry)].find(p=>p===path || path.endsWith('/src/'+p) || path==='src/'+p);
    if(!entry)return;
    $('log').firstChild.append(button('定位 '+entry+' · '+(where.line || 1),async()=>{
      if(!valid())return notice('源码已变化，请重新诊断','warning');
      await jump(entry,where.line || 1,where.column || 1);
      if(current?.entry===entry && isPage(entry)){
        current.pos=where.start ?? encoder.encode(current.text.slice(0,rawOffset(current.text,code.selectionStart))).length;
        current.reveal=current.pos;
        switchMode('split');
      }
    }));
  }
  try{
    const {diagnose}=await import('./diagnostics.js');
    notice('正在分析草稿和临时产物…');
    await diagnose({tab,tree,edits,report,valid});
    if(count>60)notice('已显示前 60 条警告，共 '+count+' 条','build');
  }catch(e){fail(e);}finally{btn.disabled=false;}
};
