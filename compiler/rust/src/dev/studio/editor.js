import {node} from './controls.js';

// The textarea always owns the complete text. Coloring and folding are
// disposable projections and are never passed back to the source writer.
const tokens=/<!--.*?-->|\/\/.*|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|<\/?[\w-]+|#[\da-fA-F]{3,8}\b|[\w-]+(?=\s*[:=])|\b(?:function|return|export|import|class|const|let|type|interface|if|else|from|async|await|new|true|false|null)\b/g;
function color(fragment,line){
  if(line.length>8000){fragment.append(line);return;}
  let at=0;
  for(const m of line.matchAll(tokens)){
    const t=m[0];
    const cls=t.startsWith('<!--') || t[0]==='/'?'comment':/^["'#]/.test(t)?'literal':t[0]==='<'?'tag':'word';
    fragment.append(line.slice(at,m.index),node('span',cls,t));
    at=m.index+t.length;
  }
  fragment.append(line.slice(at));
}
export function editor(code,current,notice,tags){
  const numbers=document.getElementById('numbers'),highlight=document.getElementById('highlight');
  const fold=document.getElementById('fold');
  let lines=[],range=null;
  function draw(){
    const height=parseFloat(getComputedStyle(code).lineHeight);
    const start=Math.max(0,Math.floor(code.scrollTop/height)-2);
    const stop=Math.min(lines.length,start+Math.ceil(code.clientHeight/height)+6);
    const fragment=document.createDocumentFragment(),gutter=[];
    for(let i=start;i<stop;i++){
      if(range && i>range.start && i<=range.end)continue;
      gutter.push(i+1);
      color(fragment,lines[i]);
      if(i===range?.start)fragment.append(node('span','comment','  … '+(range.end-range.start)+' 行'));
      fragment.append('\n');
    }
    const y=start*height-code.scrollTop;
    numbers.textContent=gutter.join('\n');
    numbers.style.transform='translateY('+y+'px)';
    highlight.replaceChildren(fragment);
    highlight.style.transform='translate('+-code.scrollLeft+'px,'+y+'px)';
  }
  function refresh(){
    range=null;
    fold.textContent='折叠';
    code.parentNode.classList.remove('folded');
    if(code.hidden)return;
    lines=code.value.split('\n');
    draw();
  }
  code.onscroll=()=>{if(range)refresh();else draw();};
  new ResizeObserver(()=>{if(!code.hidden)draw();}).observe(code);
  code.parentNode.classList.add('colored');
  fold.onclick=()=>{
    if(range){refresh();code.focus();return;}
    const row=i=>code.value.slice(0,i).split('\n').length-1;
    const start=row(code.selectionStart);
    let end=row(code.selectionEnd);
    const indent=line=>line.length-line.trimStart().length;
    if(start===end)while(end+1<lines.length && (!lines[end+1].trim() || indent(lines[end+1])>indent(lines[start])))end++;
    if(end===start)return notice('请选择多行或带缩进的块首行');
    range={start,end};
    fold.textContent='展开';
    code.parentNode.classList.add('folded');
    draw();
  };
  code.onfocus=()=>{if(range)refresh();};
  code.onpointerdown=()=>{if(range)refresh();};
  code.onkeydown=e=>{
    if(code.readOnly || e.isComposing || e.altKey)return;
    const pos=code.selectionStart;
    const head=code.value.slice(0,pos),tail=code.value.slice(code.selectionEnd);
    const line=head.slice(head.lastIndexOf('\n')+1);
    const html=/\.n?b?html?$/.test(current().entry);
    const insert=(value,offset=value.length)=>{
      e.preventDefault();
      code.setRangeText(value,pos,code.selectionEnd,'end');
      code.setSelectionRange(pos+offset,pos+offset);
      code.dispatchEvent(new Event('input'));
    };
    if((e.ctrlKey || e.metaKey) && e.code==='Space'){
      e.preventDefault();
      const prefix=line.match(/[\w-]+$/)?.[0];
      if(!prefix)return;
      const words=html?tags:current().entry.endsWith('.css')?['display','flex-direction','padding','margin','grid-template-columns','background','font-family','align-items','justify-content','var(--nb-color-primary)']:['function','const','document','querySelector','addEventListener','export','import','return','interface','async','await'];
      const match=words.find(w=>w.startsWith(prefix) && w!==prefix);
      if(match)insert(match.slice(prefix.length));
      return;
    }
    if(e.metaKey || e.ctrlKey || e.shiftKey)return;
    if(e.key==='Tab' && !line.trim())insert('  ');
    if(e.key==='Enter'){
      const indent='\n'+line.match(/^\s*/)[0];
      const block=/[{[(]\s*$/.test(line) || html && /<[\w-]+[^>]*>$/.test(line);
      const first=indent+(block?'  ':'');
      insert(first+(block && /^(?:[}\])]|<\/)/.test(tail)?indent:''),first.length);
    }
  };
  code.addEventListener('beforeinput',e=>{
    if(e.data!=='>' || e.isComposing || code.readOnly || !/\.n?b?html?$/.test(current().entry) || code.selectionStart!==code.selectionEnd)return;
    const pos=code.selectionStart;
    const tag=code.value.slice(0,pos).match(/<([a-z][\w-]*)$/i)?.[1];
    if(!tag || code.value[pos-1]==='/' || /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(tag) || code.value.slice(pos).trimStart().startsWith('</'+tag+'>'))return;
    e.preventDefault();
    code.setRangeText('></'+tag+'>',pos,pos);
    code.setSelectionRange(pos+1,pos+1);
    code.dispatchEvent(new Event('input'));
  });
  return refresh;
}
