import {node,action} from './controls.js';

// Handles live above the scaled iframe, outside project layout and styles.
export function handles(frame,commit){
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
        const vertical=prop==='height' || prop==='grid-template-rows';
        const scale=frame.getBoundingClientRect().width/frame.offsetWidth;
        const start=el.getBoundingClientRect();
        const original=el.getAttribute('style');
        const grid=prop.startsWith('grid-');
        const initial=grid?style.getPropertyValue(prop).split(' ').length:
          parseFloat(style.getPropertyValue(prop==='margin' || prop==='padding'?prop+'-left':prop)) || 0;
        const coords=edge?[...el.parentNode.children].filter(n=>n!==el).concat(el.parentNode).flatMap(s=>{
          const r=s.getBoundingClientRect();
          return vertical?[r.top,r.bottom]:[r.left,r.right];
        }):[];
        let props;
        function cancel(){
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
          const diff=(vertical?ev.clientY-e.clientY:ev.clientX-e.clientX)/scale;
          let size=Math.round(initial+diff);
          guide.remove();
          if(!ev.altKey){
            const at=(vertical?start.bottom:start.right)+diff;
            const snap=coords.find(x=>Math.abs(at-x)*scale<=4);
            if(snap!=null){
              size=Math.round(initial+diff+snap-at);
              guide.style.cssText=vertical?'left:0;right:0;height:1px;top:'+snap*scale+'px':'top:0;bottom:0;width:1px;left:'+snap*scale+'px';
              surface.append(guide);
            }else size=4*Math.round(size/4);
          }
          size=Math.max(prop==='margin'?-1024:0,Math.min(8192,size));
          let next=size+'px';
          props={};
          if(grid){
            const tracks=Math.max(1,Math.min(24,initial+Math.round(diff/40)));
            props.display='grid';
            next='repeat('+tracks+', '+(vertical?'auto':'minmax(0, 1fr)')+')';
          }else if(prop==='flex-direction'){
            props.display='flex';
            props['flex-wrap']='wrap';
            next=diff<0?'column':'row';
          }else if(prop==='width')next='min(100%, '+size+'px)';
          props[prop]=next;
          for(const [k,v] of Object.entries(props))el.style.setProperty(k,v);
          position();
          value.textContent=label+' '+next;
          grips.append(value);
        };
        b.onpointerup=()=>{
          cancel();
          if(props)commit(props);
        };
      };
    }
  }
  return attach;
}
