import {tracks,resized,flexTrack} from './layout.js';
import {node,action} from './controls.js';

// Handles live above the scaled iframe, outside project layout and styles.
export function handles(frame,commit,getModel,notice){
  const surface=frame.parentNode;
  const grips=node('div','grips');
  surface.append(grips);
  const guide=node('div','guide'),value=node('span','measure');
  let el,gesture;
  function position(){
    if(!el || !el.isConnected)return;
    const r=el.getBoundingClientRect(),s=frame.getBoundingClientRect().width/frame.offsetWidth;
    Object.assign(grips.style,{left:r.left*s+'px',top:r.top*s+'px',width:r.width*s+'px',height:r.height*s+'px'});
  }
  frame.contentWindow.addEventListener('scroll',position,true);
  const watcher=new ResizeObserver(position);
  function attach(target,toolbar){
    gesture?.cancel();
    el=target;
    watcher.disconnect();
    grips.replaceChildren();
    if(!el)return;
    watcher.observe(el);
    watcher.observe(surface);
    position();
    const style=el.ownerDocument.defaultView.getComputedStyle(el);
    for(const [prop,label] of Object.entries({width:'宽度',height:'高度',margin:'外距',padding:'内距',gap:'间隙',
      'grid-template-columns':'列','grid-template-rows':'行','flex-direction':'Flex','flex-basis':'基准'})){
      const edge=['width','height'].includes(prop);
      const b=action(edge?'':label,()=>{});
      b.title='拖动调整'+label+' · Alt 取消吸附';
      b.setAttribute('aria-label','拖动调整'+label);
      b.dataset.handle=prop;
      (edge?grips:toolbar).append(b);
      b.onpointerdown=e=>{
        if(e.button || !e.isPrimary || gesture)return;
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        const model=getModel();
        const drag=model.drag?.[prop];
        const key=typeof drag==='string' && drag?drag:prop;
        const vertical=/height|rows|top|bottom|row-gap/.test(key);
        const scale=frame.getBoundingClientRect().width/frame.offsetWidth;
        const start=el.getBoundingClientRect();
        const original=el.getAttribute('style');
        const grid=prop.startsWith('grid-');
        let raw=model.declared?.(key) || '';
        if(!raw && prop!==key && model.declared?.(prop)){
          const source=document.createElement('div').style;
          source.setProperty(prop,model.declared(prop));
          raw=source.getPropertyValue(key);
          if(!raw)return notice('简写含有表达式，请在精细布局中编辑','warning');
        }
        const track=grid?tracks(raw)[drag || 0]:null;
        const metric=key==='margin' || key==='padding'?key+'-left':key;
        const current=grid?tracks(style.getPropertyValue(prop))[drag || 0]?.value:style.getPropertyValue(metric);
        const initial=parseFloat(current) || 0;
        const flex=grid && flexTrack(el,key,raw,drag || 0,style);
        if(grid && (!track || !current) || el.style.getPropertyValue(metric) ||
          !grid && !raw && ['padding','margin','gap'].includes(key) && /\s/.test(style.getPropertyValue(key))){
          return notice('请在精细布局中选择独立边、轨道或直接编辑源声明','warning');
        }
        const coords=edge?[...el.parentNode.children].filter(n=>n!==el).concat(el.parentNode).flatMap(s=>{
          const r=s.getBoundingClientRect();
          if (!r.width || !r.height) return [];
          const low=vertical?r.top:r.left,high=vertical?r.bottom:r.right;
          // Cache center lines and matching sibling sizes once per gesture.
          return [low,high,(low+high)/2,(vertical?start.top:start.left)+high-low];
        }):[];
        let props,raf,pending;
        function cancel(){
          cancelAnimationFrame(raf);
          b.onpointerup=b.onpointermove=b.onlostpointercapture=null;
          if(original==null)el.removeAttribute('style');else el.setAttribute('style',original);
          value.remove();
          guide.remove();
          gesture=null;
          position();
        }
        gesture={cancel};
        b.onlostpointercapture=cancel;
        b.onpointermove=ev=>{
          pending=ev;
          if(!raf)raf=requestAnimationFrame(update);
        };
        function update(){
          raf=null;
          const ev=pending;
          pending=null;
          const diff=(vertical?ev.clientY-e.clientY:ev.clientX-e.clientX)/scale;
          let size=Math.round(initial+diff);
          guide.remove();
          if(!ev.altKey){
            const at=(vertical?start.bottom:start.right)+diff;
            const snap=coords.reduce((best,x)=>Math.abs(at-x)*scale<=4 && (best==null || Math.abs(at-x)<Math.abs(at-best))?x:best,undefined);
            if(snap!=null){
              size=Math.round(initial+diff+snap-at);
              guide.style.cssText=vertical?'left:0;right:0;height:1px;top:'+snap*scale+'px':'top:0;bottom:0;width:1px;left:'+snap*scale+'px';
              surface.append(guide);
            }else if(!edge || !raw || /px$/.test(raw))size=4*Math.round(size/4);
          }
          size=Math.max(prop==='margin'?-1024:0,Math.min(8192,size));
          let next=flex?flex(size):resized(track?.value || raw,size,initial,el,vertical);
          props={};
          if(prop==='flex-direction'){
            if(!style.display.includes('flex'))props.display='flex';
            next=diff<0?'column':'row';
          }else if(!next){
            cancel();
            return notice('原值包含表达式或复合单位，请使用精细布局','warning');
          }else if(prop==='width' && !raw)next='min(100%, '+size+'px)';
          props[key]=grid?track.set(next):next;
          for(const [k,v] of Object.entries(props))el.style.setProperty(k,v);
          position();
          value.textContent=(track?label+' '+((drag || 0)+1):key)+' · '+next;
          value.style.left=Math.max(0,Math.min(el.clientWidth/2,ev.clientX-surface.getBoundingClientRect().left-grips.offsetLeft))+'px';
          grips.append(value);
        }
        b.onpointerup=()=>{
          cancelAnimationFrame(raf);
          if(pending)update();
          if(!gesture)return;
          cancel();
          if(props)commit(props);
        };
      };
    }
  }
  attach.position=position;
  return attach;
}
