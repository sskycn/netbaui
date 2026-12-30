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
export function editor(code,current,notice,tags,project){
  const numbers=document.getElementById('numbers'),highlight=document.getElementById('highlight');
  const fold=document.getElementById('fold');
  const projection=node('textarea','projection');
  projection.readOnly=true;
  projection.wrap='off';
  projection.hidden=true;
  projection.setAttribute('aria-label','折叠视图，单击或回车进入源码');
  code.after(projection);
  let lines=[],rows=[],offsets=[],ranges=[],pane=code,key='',text;
  const row=i=>code.value.slice(0,i).split('\n').length-1;
  const indent=line=>line.length-line.trimStart().length;
  function block(start){
    let end=start;
    const line=lines[start];
    if(line?.trim())while(end+1<lines.length && (!lines[end+1].trim() || indent(lines[end+1])>indent(line)))end++;
    return end;
  }
  function draw(){
    if(code.hidden)return;
    const height=parseFloat(getComputedStyle(code).lineHeight);
    const start=Math.max(0,Math.floor(pane.scrollTop/height)-2);
    const stop=Math.min(ranges.length?rows.length:lines.length,start+Math.ceil(pane.clientHeight/height)+6);
    const fragment=document.createDocumentFragment(),gutter=document.createDocumentFragment();
    for(let j=start;j<stop;j++){
      const {i,end}=rows[j] || {i:j,end:j};
      const b=node('button','line',String(i+1)+(end>i?' ＋':''));
      b.setAttribute('aria-label',(end>i?'展开第 ':'折叠第 ')+(i+1)+' 行');
      b.onclick=()=>toggle(i);
      gutter.append(b);
      color(fragment,lines[i]);
      if(end>i)fragment.append(node('span','comment','  … '+(end-i)+' 行'));
      fragment.append('\n');
    }
    const y=start*height-pane.scrollTop;
    numbers.replaceChildren(gutter);
    numbers.style.transform='translateY('+y+'px)';
    highlight.replaceChildren(fragment);
    highlight.style.transform='translate('+-pane.scrollLeft+'px,'+y+'px)';
  }
  function projectView(save){
    if(save)try{localStorage.setItem(key,JSON.stringify(ranges));}catch{notice('无法保存折叠偏好','warning');}
    const top=pane.scrollTop;
    pane=ranges.length?projection:code;
    fold.textContent=ranges.length?'展开':'折叠';
    projection.hidden=pane===code;
    code.parentNode.classList.toggle('folded',pane!==code);
    const starts=new Map(ranges.map(r=>[r.start,r.end]));
    rows=[];
    for(let i=0;ranges.length && i<lines.length;i++){
      const end=starts.get(i) ?? i;
      rows.push({i,end});
      i=end;
    }
    projection.value=ranges.length?rows.map(({i,end})=>lines[i]+(end===i?'':'  … '+(end-i)+' 行')).join('\n'):'';
    pane.scrollTop=top;
    draw();
  }
  function refresh(){
    if(code.hidden || !current())return;
    const next=project+'-fold-'+current().entry;
    if(next===key && text===code.value)return draw();
    key=next;
    text=code.value;
    lines=text.split('\n');
    fold.disabled=lines.length>100000;
    offsets=[];
    let pos=0;
    if(!fold.disabled)for(const line of lines){offsets.push(pos);pos+=line.length+1;}
    ranges=[];
    try{
      ranges=JSON.parse(localStorage.getItem(key) || '[]').slice(0,128).filter(r=>
        Number.isInteger(r.start) && Number.isInteger(r.end) && r.start>=0 && r.end>r.start && r.end<lines.length &&
        stamp(r.start,r.end)===r.mark);
    }catch{}
    if(fold.disabled)ranges=[];
    projectView(false);
  }
  // Store offsets and fingerprints only. Never put source lines in preferences.
  function stamp(a,b){
    let hash=0;
    for(const s of [lines[a],lines[b]])for(let j=0;j<s.length;j++)hash=(Math.imul(31,hash)+s.charCodeAt(j))|0;
    return hash;
  }
  function toggle(start,end=block(start)){
    if(fold.disabled)return notice('超长文件仅提供源码视图');
    const old=ranges.findIndex(r=>r.start===start);
    if(old>=0)ranges.splice(old,1);
    else{
      if(end<=start || ranges.length>=128)return notice('请选择多行或带缩进的块首行');
      if(ranges.some(r=>r.start>start && r.start<=end && r.end>end))return notice('折叠区域不能交叉');
      ranges.push({start,end,mark:stamp(start,end)});
    }
    projectView(true);
  }
  function reveal(){
    if(!ranges.length)return;
    ranges=[];
    projectView(true);
  }
  function locate(){
    const map=index=>{
      const before=projection.value.slice(0,index);
      const {i}=rows[before.split('\n').length-1];
      return offsets[i]+Math.min(lines[i].length,before.length-1-before.lastIndexOf('\n'));
    };
    const a=map(projection.selectionStart),b=map(projection.selectionEnd);
    reveal();
    code.focus();
    code.setSelectionRange(a,b);
    code.scrollTop=Math.max(0,(row(a)-4)*parseFloat(getComputedStyle(code).lineHeight));
    code.onclick?.();
  }
  projection.onclick=locate;
  projection.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();locate();}};
  refresh.reveal=reveal;
  code.onscroll=projection.onscroll=draw;
  new ResizeObserver(draw).observe(code);
  code.parentNode.classList.add('colored');
  fold.onclick=()=>{
    if(ranges.length){reveal();code.focus();return;}
    const start=row(code.selectionStart),end=row(code.selectionEnd);
    toggle(start,end>start?end:block(start));
  };
  code.onfocus=reveal;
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
      const attr=html && /<[\w-]+\s[^>]*$/.test(line);
      const words=attr?['class','id','href','src','aria-label','aria-labelledby','type','name','placeholder','variant','disabled','required','alt']:html?[...tags,'nb-use','nb-slot','nb-layout','picture','source','figure','figcaption','details','summary']:current().entry.endsWith('.css')?['display','flex-direction','padding','margin','grid-template-columns','background','font-family','align-items','justify-content','var(--nb-color-primary)']:['function','const','document','querySelector','addEventListener','export','import','return','interface','async','await'];
      const match=words.find(w=>w.startsWith(prefix) && w!==prefix);
      if(match){
        const suffix=match.slice(prefix.length);
        if(attr && !tail.startsWith('=') && !['required','disabled'].includes(match))insert(suffix+'=""',suffix.length+2);
        else insert(suffix);
      }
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
