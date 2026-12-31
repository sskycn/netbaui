import {node,labelled} from './controls.js';
import {btn,group,input,select,clean} from './data-ui.js';

const actionKinds={set:'设置变量',parallel:'并行读取',request:'调用接口',refresh:'刷新数据',cancel:'取消请求',validate:'表单校验',open:'打开弹窗',close:'关闭弹窗',message:'消息提示',navigate:'跳转页面',call:'JS / TS 函数',if:'条件 IF / ELSE',switch:'多分支 Switch',stop:'提前结束',notify:'发送组件事件',reuse:'复用公共步骤'};

const triggers={click:'点击',input:'输入',change:'选择 / 修改',submit:'提交',load:'页面加载','nb:change':'组件变更','nb:selectionchange':'表格选择'};

export function eventForm(editor,e,sources,events,choices){
  const on=select(editor,'触发事件',{...triggers,other:'自定义组件事件'},e.on && !triggers[e.on]?'other':e.on,update);
  const custom=input(editor,'监听事件名',e.on || 'nb:update');
  function update(){custom.parentElement.hidden=on.value!=='other';}
  update();
  const lock=input(editor,'互斥区域',e.lock,'执行期间锁定的容器 ID');
  const policy=select(editor,'并发策略',{parallel:'Parallel · 并行',latest:'Latest · 保留最新',ignore:'Ignore · 忽略重复',queue:'Queue · 排队'},e.policy || (e.on==='submit'?'ignore':'parallel'));
  const when=select(editor,'执行条件',{'':'始终执行',...choices()},e.when);
  const shared=group('公共步骤');
  const flow=input(shared,'公共步骤名',e.flow,'仅复用执行分支');
  shared.open=!!e.flow;
  editor.append(shared,node('p','hint','步骤依次执行，可拖动排序。支持 $input、$event、$变量.字段 和 $result.字段。'));
  const paths={'':'选择变量或字段',$input:'输入值',$result:'前一步结果',$event:'事件数据'};
  for(const s of sources){
    paths['$'+s.name]=s.name;
    for(const f of s.fields || [])paths['$'+s.name+'.'+f.name]=s.name+'.'+f.name;
  }
  function term(parent,label,value,placeholder){
    const field=input(parent,label,value,placeholder);
    const pick=select(parent,'插入'+label,paths,'',v=>{if(v)field.value=v;pick.value='';});
    return field;
  }
  function branch(parent,title,list=[],depth=0){
    const holder=group(title),steps=[];
    const append=btn('添加'+title+'动作',()=>add());
    holder.append(append);
    parent.append(holder);
    let drag;
    function add(a={}){
      const line=node('div','step-line');
      const kind=select(line,'动作',actionKinds,a.kind,draw);
      const data=node('div','');
      const condition=group('步骤条件');
      const guard=select(condition,'检查变量',{'':'总是执行',...choices()},a.when);
      const test=select(condition,'分支',{yes:'条件成立时',no:'条件不成立时'},a.unless?'no':'yes');
      condition.open=!!a.when;
      let collect;
      function draw(){
        data.replaceChildren();
        const type=kind.value;
        if(type==='if'){
          const logic=select(data,'条件组合',{all:'全部满足 AND',any:'任一满足 OR'},a.any?'any':'all');
          const tests=new Set();
          const extra=btn('添加条件',()=>addTest({}));
          data.append(extra);
          function addTest(t){
            const row=node('div','flow-test');
            const left=term(row,'条件左值',t.value,'$state');
            const op=select(row,'比较方式',{truthy:'成立',empty:'为空',equal:'文本相等',different:'文本不等',less:'小于',greater:'大于'},t.op);
            const right=term(row,'条件右值',t.right,'常量或变量');
            const read=()=>({op:op.value,value:left.value,right:right.value});
            tests.add(read);
            row.append(btn('移除条件',()=>{tests.delete(read);row.remove();}));
            data.insertBefore(row,extra);
          }
          for(const t of a.tests || [{}])addTest(t);
          const yes=branch(data,'成立',a.then,depth+1),no=branch(data,'否则',a.otherwise,depth+1);
          collect=()=>({any:logic.value==='any',tests:[...tests].map(fn=>fn()),then:yes(),otherwise:no()});
        }else if(type==='switch'){
          const value=term(data,'匹配值',a.value,'$status');
          const cases=new Set();
          const extra=btn('添加分支',()=>addCase({}));
          data.append(extra);
          function addCase(c){
            const box=node('div','flow-test');
            const label=input(box,'分支值',c.value);
            const steps=branch(box,'匹配',c.steps,depth+1);
            const read=()=>({value:label.value,steps:steps()});
            cases.add(read);
            box.append(btn('移除分支',()=>{cases.delete(read);box.remove();}));
            data.insertBefore(box,extra);
          }
          for(const c of a.cases || [{}])addCase(c);
          const other=branch(data,'默认',a.otherwise,depth+1);
          collect=()=>({value:value.value,cases:[...cases].map(f=>f()),otherwise:other()});
        }else if(type==='parallel'){
          data.append(node('p','hint','同时刷新所选 GET，全部结束后继续。结果按选择器中的顺序排列。'));
          for(const s of sources.filter(s=>s.type==='api' && s.method==='GET')){
            const box=node('input','');
            box.type='checkbox';box.value=s.name;box.checked=!!a.targets?.includes(s.name);
            data.append(labelled(s.name,box));
          }
          collect=()=>({targets:[...data.querySelectorAll('input:checked')].map(el=>el.value)});
        }else if(type==='reuse'){
          const target=select(data,'公共步骤',Object.fromEntries(events.filter(f=>f!==e && f.flow).map(f=>[f.flow,f.flow])),a.target);
          const arg=term(data,'流程入参',a.value,'可选 · 写入 $result');
          collect=()=>clean({target:target.value,value:arg.value});
        }else{
          const source=['request','refresh','cancel','set'].includes(type);
          const target=source?select(data,'目标数据源',choices(),a.target):['message','navigate','stop'].includes(type)?null:
            input(data,type==='call'?'模块路径':'元素 ID',a.target || (type==='call'?'':e.target));
          const event=type==='notify'?input(data,'发送事件名',a.event || 'nb:update'):null;
          const arg=type==='call'?input(data,'导出函数',a.value):['message','navigate','set','notify'].includes(type)?
            term(data,'动作值',a.value,type==='navigate'?'./detail.html?id={id}':'$input'):null;
          collect=()=>({...clean({target:target?.value,event:event?.value,lifetime:type==='call'?a.lifetime:undefined,error:type==='call'?a.error:undefined}),
            ...(arg?{value:arg.value}:{})});
        }
      }
      draw();
      function move(to){
        const from=steps.indexOf(read);
        if(to<0 || to>=steps.length || from===to)return;
        steps.splice(from,1);
        steps.splice(to,0,read);
        holder.insertBefore(line,steps[to+1]?.line || append);
      }
      const read=()=>({...clean({kind:kind.value,when:guard.value,unless:guard.value && test.value==='no' || undefined}),...collect()});
      read.line=line;
      const handle=btn('拖动排序',()=>{});
      handle.draggable=true;
      handle.ondragstart=event=>{drag=read;event.dataTransfer.setData('text/plain',kind.value);event.stopPropagation();};
      handle.ondragend=()=>{drag=null;};
      line.ondragover=event=>{if(drag)event.preventDefault();};
      line.ondrop=event=>{if(drag){event.preventDefault();event.stopPropagation();drag.move(steps.indexOf(read));drag=null;}};
      read.move=move;
      const tools=node('div','row');
      tools.append(handle,btn('上移',()=>move(steps.indexOf(read)-1)),btn('下移',()=>move(steps.indexOf(read)+1)),btn('移除',()=>{steps.splice(steps.indexOf(read),1);line.remove();}));
      steps.push(read);
      line.append(data,condition,tools);
      holder.insertBefore(line,append);
    }
    for(const a of list)add(a);
    holder.open=!!steps.length;
    if(depth>10)append.disabled=true;
    return ()=>steps.map(read=>read());
  }
  const steps=branch(editor,'执行',e.steps || [{}]),success=branch(editor,'成功',e.success);
  const failure=branch(editor,'失败',e.failure),finish=branch(editor,'最终',e.finally);
  return ()=>clean({target:e.target,on:on.value==='other'?custom.value:on.value,policy:policy.value,lock:lock.value.trim(),when:when.value,flow:flow.value,
    steps:steps(),success:success(),failure:failure(),finally:finish().length?finish():undefined});
}
