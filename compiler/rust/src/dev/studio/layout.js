import {action,node,labelled,choose} from './controls.js';

// Split only at top-level whitespace. Leave line names, functions and the
// other tracks byte-for-byte intact. Variable track counts need source edits.
export function tracks(value){
  if(!value || /\/\*|["'\\]|(?:subgrid|masonry|auto-fit|auto-fill|none)\b/.test(value))return [];
  const result=[];
  let start=0,depth=0;
  for(let i=0;i<=value.length;i++){
    const c=value[i];
    if(c==='(' || c==='[')depth++;
    if(c===')' || c===']')depth--;
    if(depth<0)return [];
    if(!depth && (!c || /\s/.test(c))){
      const token=value.slice(start,i);
      if(token && !token.startsWith('[')){
        const repeat=/^repeat\(\s*(\d+)\s*,\s*(.*)\)$/i.exec(token);
        if(repeat){
          const count=Number(repeat[1]);
          if(count>32 || !count || /repeat\(|\[/.test(repeat[2]))return [];
          const nested=tracks(repeat[2]);
          if(!nested.length || nested.length*count>64)return [];
          const expanded=Array.from({length:count},()=>nested.map(n=>n.value)).flat();
          expanded.forEach((v,j)=>result.push({value:v,set(next){
            const copy=expanded.slice();
            copy[j]=next;
            return value.slice(0,i-token.length)+copy.join(' ')+value.slice(i);
          }}));
        }else{
          const lo=start;
          result.push({value:token,set:next=>value.slice(0,lo)+next+value.slice(i)});
        }
      }
      start=i+1;
    }
  }
  return depth || result.length>64?[]:result;
}
const sideNames={top:'上',right:'右',bottom:'下',left:'左'};
function align(parent,computed,apply){
  const grid=node('div','align-grid');
  const vertical=computed.flexDirection.startsWith('column') && !computed.display.includes('grid');
  const reverse=computed.flexDirection.endsWith('reverse') && !computed.display.includes('grid');
  const axis=['start','center','end'];
  for(const [y,v] of ['上','中','下'].entries())for(const [x,h] of ['左','中','右'].entries()){
    const col=computed.direction==='rtl'?2-x:x;
    const main=vertical?y:col;
    const b=action('',()=>apply({'justify-content':reverse?['flex-end','center','flex-start'][main]:axis[main],'align-items':axis[vertical?col:y]}));
    b.title=(x===1 && y===1?'居中':h+v)+'对齐';
    b.setAttribute('aria-label',b.title);
    b.style.justifyContent=axis[x];
    b.style.alignItems=axis[y];
    b.append(node('span',''));
    grid.append(b);
  }
  parent.append(grid);
}
export function layoutPanel(panel,n,doc,computed,get,apply,details,input,notice){
  const more=details('精细布局');
  panel.append(more);
  function fill(){
    if(!more.open || more.childElementCount>1)return;
    const set=(k,v)=>apply({[k]:v});
    if(['flex','inline-flex','grid','inline-grid'].includes(computed.display)){
      align(more,computed,apply);
      const row=node('div','row');
      for(const [v,label] of [['space-between','两端分布'],['space-evenly','均匀分布']])row.append(action(label,()=>set('justify-content',v)));
      more.append(row);
    }
    for(const [prop,name] of [['width','宽'],['height','高']]){
      const options={'':'选择尺寸',fixed:'固定',auto:'自适应',fill:'填充'};
      more.append(labelled(name+'度模式',choose(name+'度模式',options,'',value=>{
        if(value)set(prop,value==='fixed'?computed[prop]:value==='auto'?'auto':'100%');
      })));
    }
    const drag=doc.drag || (doc.drag={});
    for(const [prop,title] of [['margin','外边距'],['padding','内边距'],['gap','间距']]){
      const options=prop==='gap'?{'row-gap':'行间距','column-gap':'列间距'}:
        Object.fromEntries(Object.entries(sideNames).map(([key,value])=>[prop+'-'+key,title+value]));
      more.append(labelled('拖动'+title,choose('拖动'+title,{'':'联动',...options},drag[prop] || '',v=>{drag[prop]=v;})));
      for(const [key,label] of Object.entries(options)){
        const line=input(label,get(key),v=>set(key,v));
        line.querySelector('input').placeholder=computed.getPropertyValue(key);
        more.append(line);
      }
    }
    for(const [prop,label] of [['grid-template-columns','列'],['grid-template-rows','行']]){
      const list=tracks(get(prop));
      if(list.length){
        const options=Object.fromEntries(list.map((v,i)=>[i,(i+1)+' · '+v.value]));
        more.append(labelled('拖动'+label,choose('拖动'+label,options,String(drag[prop] || 0),v=>{drag[prop]=+v;})));
        list.forEach((track,i)=>more.append(input('第 '+(i+1)+' '+label,track.value,v=>{
          if(!v.trim())return notice('需要完整的轨道值','warning');
          set(prop,track.set(v));
        })));
      }
    }
    for(const [prop,label,options] of [
      ['grid-column','跨列',['span 2','1 / -1']],['grid-row','跨行',['span 2','1 / 3']],
      ['grid-template-areas','区域模板',['"hero hero" "nav main"']],['grid-area','网格区域'],
      ['flex-grow','伸展比例'],['flex-shrink','收缩比例'],['flex-basis','弹性基准'],['align-self','自身对齐',['start','center','end','stretch']]
    ])more.append(input(label,get(prop),v=>set(prop,v),options));
  }
  more.addEventListener('toggle',fill);
  fill();
}

// Convert a pointer delta back into the declared unit. Expressions and
// variables stay untouched unless edited explicitly in the inspector.
export function resized(original,px,initial,el,vertical){
  if(/^min\(100%, \d+px\)$/.test(original))return 'min(100%, '+px+'px)';
  if(!original || original==='auto' || original==='0')return px+'px';
  const m=/^(-?(?:\d+\.?\d*|\.\d+))(px|%|rem|em|vh|vw|fr)$/.exec(original);
  if(!m)return null;
  if(m[2]==='px')return px+'px';
  const view=el.ownerDocument.defaultView;
  const factor=initial && +m[1]?initial/+m[1]:({em:parseFloat(view.getComputedStyle(el).fontSize),
    rem:parseFloat(view.getComputedStyle(el.ownerDocument.documentElement).fontSize),vh:view.innerHeight/100,
    vw:view.innerWidth/100,'%':(vertical?el.parentElement.clientHeight:el.parentElement.clientWidth)/100})[m[2]];
  return factor?Number((px/factor).toFixed(3))+m[2]:null;
}

// Start with the definite grid's remaining space and flex share. Verify
// against the layout engine, which also resolves intrinsic minima, spans,
// implicit tracks and the special case where the sum of factors is < 1.
export function flexTrack(el,prop,raw,index,style){
  const declared=tracks(raw),track=declared[index];
  const parse=v=>/^(minmax\([^,]+,\s*)?(\d*\.?\d+)fr(\)?)$/i.exec(v);
  const m=track && parse(track.value);
  if(!m)return;
  const sizes=tracks(style.getPropertyValue(prop)).map(t=>parseFloat(t.value));
  const row=prop.endsWith('rows'),axis=row?'height':'width';
  const sides=row?['top','bottom']:['left','right'];
  const px=k=>parseFloat(style.getPropertyValue(k)) || 0;
  let space=px(axis)-Math.max(0,sizes.length-1)*px(row?'row-gap':'column-gap');
  if(style.boxSizing==='border-box')for(const side of sides)space-=px('padding-'+side)+px('border-'+side+'-width');
  let other=0;
  for(const [i,size] of sizes.entries()){
    if(i===index)continue;
    const ratio=parse(declared[i]?.value || '');
    if(ratio)other+=Number(ratio[2]);
    else space-=size;
  }
  const format=f=>(m[1] || '')+Number(f.toFixed(6))+'fr'+m[3];
  return target=>{
    let best=track.value,error=Math.abs(sizes[index]-target);
    const check=f=>{
      const value=format(f);
      el.style.setProperty(prop,track.set(value));
      const used=parseFloat(tracks(style.getPropertyValue(prop))[index]?.value);
      const diff=Math.abs(used-target);
      if(diff<error){error=diff;best=value;}
      return used;
    };
    if(error>.25 && space>0 && target<space)check(Math.max(target/space,target*other/(space-target)));
    if(error>.25){
      let lo=0,hi=Math.max(1,Number(m[2]),other);
      while(hi<4096 && check(hi)<target && error>.25)hi*=2;
      for(let i=0;i<17 && error>.25;i++){
        const mid=(hi+lo)/2;
        if(check(mid)<target)lo=mid;else hi=mid;
      }
    }
    return best;
  };
}
