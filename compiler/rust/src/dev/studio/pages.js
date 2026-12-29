import { node, action } from './controls.js';

const $ = name => document.getElementById('page-' + name);
const names = { heading:'小标题', text:'正文', card:'卡片', note:'提示', badge:'徽标' };
const entities = { '&':'amp', '<':'lt', '>':'gt', '"':'quot', '{':'#123', '}':'#125' };
const escape = text => text.replace(/[&<>"{}]/g, c=>'&'+entities[c]+';');
const decode = text => text.replace(/&(amp|lt|gt|quot|#123|#125);/g, (_,name)=>
  Object.keys(entities).find(key=>entities[key]===name));

// Store plain data only. The source view is a reversible projection of the
// same small set of elements as the server's generator.
export function openPages(project, review) {
  const dialog = document.getElementById('pages-editor');
  const preview = $('preview');
  const palette = project.palette.map(([kind,tag,classes])=>({
    kind, tag, classes, open:'<'+tag+(classes?' class="'+classes+'"':'')+'>', close:'</'+tag+'>'
  }));
  const describe = kind => palette.find(block=>block.kind===kind);
  const code = blocks => blocks.map(({kind,text})=>{
    const {open,close}=describe(kind);
    return open+escape(text)+close;
  }).join('\n');
  const parse = source => source.trim().split('\n').map((line,i)=>{
    line = line.trim();
    const match = palette.find(p=>line.startsWith(p.open) && line.endsWith(p.close));
    const value = match && line.slice(match.open.length,-match.close.length);
    if (!value?.trim() || /[<>]|&(?!(?:amp|lt|gt|quot|#123|#125);)/.test(value) || decode(value).length>500) {
      throw new Error('请检查第 '+(i+1)+' 行的标签、样式或文本。');
    }
    return { kind:match.kind,text:decode(value) };
  });

  let draft, index, saved, drag, invalid, source;
  const undo = [], redo = [];
  const snapshot = () => ({draft:structuredClone(draft), index, source, invalid});
  function remember() {
    if (undo.length>=60) undo.shift();
    undo.push(snapshot());
    redo.length=0;
  }
  function restore(from,to) {
    if (!from.length) return;
    to.push(snapshot());
    selectSnapshot(from.pop());
  }
  function selectSnapshot(previous) {
    draft=previous.draft;
    index=previous.index;
    $('code').value=previous.source;
    invalid=previous.invalid;
    draw(true);
  }
  const drafts = new Map();
  function start(slug) {
    if (draft) drafts.set(saved, snapshot());
    saved=slug;
    undo.length=redo.length=0;
    if (drafts.has(slug)) {
      selectSnapshot(drafts.get(slug));
      return;
    }
    draft=slug ? structuredClone(project.documents[slug]) : {
      slug:'', title:'新页面', grid:false, blocks:[{kind:'text',text:'在这里输入正文'}]
    };
    index=0;
    invalid='';
    draw();
  }
  function readCode() {
    invalid='';
    try {
      const blocks=parse($('code').value);
      if (blocks.length>60) throw new Error('最多支持 60 个内容块。');
      draft.blocks=blocks;
      index=Math.min(index,blocks.length-1);
    } catch (error) { invalid=error.message; }
    draw(true);
  }
  function add(kind,at=draft.blocks.length) {
    if (invalid || draft.blocks.length>=60) return;
    remember();
    draft.blocks.splice(at,0,{kind,text:names[kind]});
    index=at;
    draw();
    $('text').focus();
    $('text').select();
  }
  function move(from,to) {
    if (invalid || from===to) return;
    remember();
    draft.blocks.splice(to,0,draft.blocks.splice(from,1)[0]);
    index=to;
    draw();
    preview.children[index].focus();
  }
  function draggable(el,data) {
    el.draggable=true;
    el.ondragstart=event=>{
      drag=data;
      event.dataTransfer.setData('text/plain',el.textContent);
    };
    el.ondragend=()=>{ drag=null; };
  }
  function draw(keepSource=false) {
    const {blocks,slug,title,grid}=draft;
    const blocked=!!invalid;
    $('undo').disabled=!undo.length;
    $('redo').disabled=!redo.length;
    $('slug').disabled=!!saved;
    $('slug').value=slug;
    $('title').value=title;
    $('layout').value=grid?'grid':'stack';
    $('target').textContent=slug ? new URL(project.url).pathname+slug+'.html' : '输入静态页标识，审阅后写入项目';
    $('name').textContent=title;
    $('text').value=blocks[index].text;
    $('text').disabled=blocked;
    $('delete').disabled=blocked || blocks.length===1;
    $('up').disabled=blocked || index===0;
    $('down').disabled=blocked || index===blocks.length-1;
    for (const button of $('palette').children) button.disabled=blocked || blocks.length>=60;
    $('review').disabled=blocked || !$('slug').validity.valid || !title.trim() || blocks.some(b=>!b.text.trim());
    $('code').setAttribute('aria-invalid',String(blocked));
    document.getElementById('code-error').textContent=invalid;
    if (!keepSource) $('code').value=code(blocks);
    source=$('code').value;
    preview.className=grid?'nb-grid nb-grid-auto':'nb-stack';
    preview.replaceChildren(...blocks.map(({kind,text},i)=>{
      const {tag,classes}=describe(kind);
      const el=node(tag,classes,text);
      el.tabIndex=0;
      el.setAttribute('role','button');
      el.setAttribute('aria-pressed',String(index===i));
      el.onclick=()=>{ index=i; draw(true); $('text').focus(); };
      el.onkeydown=event=>{
        if (event.key==='Enter' || event.key===' ') { event.preventDefault(); el.click(); }
      };
      draggable(el,{index:i});
      return el;
    }));
  }
  $('palette').replaceChildren(...palette.map(({kind})=>{
    const button=action('+ '+names[kind],()=>add(kind));
    button.className='nb-button nb-button-sm nb-button-outline';
    draggable(button,{kind});
    return button;
  }));
  preview.ondragover=event=>{ if (drag) event.preventDefault(); };
  preview.ondrop=event=>{
    event.preventDefault();
    if (!drag) return;
    const at=[...preview.children].indexOf(event.target);
    if (drag.kind) add(drag.kind,at<0?draft.blocks.length:at);
    else move(drag.index,at<0?draft.blocks.length-1:at);
    drag=null;
  };
  $('choice').replaceChildren(new Option('＋ 新建页面',''),...Object.values(project.documents).map(p=>
    new Option(p.title+' · '+p.slug+'.html',p.slug)));
  $('choice').onchange=()=>start($('choice').value);
  $('choice').value='';
  $('width').onclick=()=> $('width').setAttribute('aria-pressed',String($('paper').classList.toggle('mobile')));
  $('close').onclick=()=>dialog.close();
  $('up').onclick=()=>move(index,index-1);
  $('down').onclick=()=>move(index,index+1);
  $('delete').onclick=()=>{
    remember();
    draft.blocks.splice(index,1);
    index=Math.min(index,draft.blocks.length-1);
    draw();
    preview.children[index].focus();
  };
  $('undo').onclick=()=>restore(undo,redo);
  $('redo').onclick=()=>restore(redo,undo);
  for (const key of ['slug','title','layout','text']) $(key).oninput=()=>{
    remember();
    if (key==='text') draft.blocks[index].text=$(key).value;
    else if (key==='layout') draft.grid=$(key).value==='grid';
    else draft[key]=$(key).value;
    draw(!!invalid);
  };
  $('code').oninput=()=>{
    remember();
    readCode();
  };
  $('review').onclick=()=>review(structuredClone(draft));
  start('');
  dialog.showModal();
}
