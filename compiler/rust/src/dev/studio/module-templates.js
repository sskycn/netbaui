import {emit,tableLabels} from './data-source.js';
import {escape} from './ranges.js';
import {validId} from './module-model.js';

export const templates={crud:'标准 CRUD',order:'主从单据',approval:'审批处理',tree:'树形分类',permissions:'角色分配',dashboard:'指标看板'};

// The template emits the same editable data declarations as the inspector.
// API semantics (including authorization and concurrency) stay with the host.
export function instantiate({id,title,template,url,fields,path,roles=[],depends=[]}){
  if(!validId(id) || !title?.trim() || !Object.hasOwn(templates,template))throw Error('请填写模块标识和名称');
  if(!/^\/(?!\/)[\w./-]+$/.test(url) || url.includes('..'))throw Error('请填写同源接口路径');
  const names=fields.split(',').map(k=>k.trim());
  if(names.length<2 || new Set(names).size!==names.length || !names.every(k=>/^[a-zA-Z][\w-]*$/.test(k)))throw Error('请填写不同字段，首列为行键');
  const [key,second]=names;
  const sources=[],bindings=[],events=[];
  const state=(name,value)=>sources.push({type:'state',name,value});
  const bind=(target,kind,source,extra={})=>bindings.push({target,kind,source,...extra});
  const event=(target,steps,on='click')=>events.push({target,on,policy:'ignore',lock:'workspace',steps,success:[],failure:[]});
  const button=(id,label)=>'<button class="nb-button" type="button" id="'+id+'">'+label+'</button>';
  const write=(name,method,body,one=false)=>{
    sources.push({type:'api',name,url:url+(one?'/{key}':''),method,manual:true,body,
      ...(one?{params:{key:'$selected.'+key}}:{})});
    return [{kind:'request',target:name},{kind:'refresh',target:'records'}];
  };
  sources.push({type:'api',name:'records',url,method:'GET',...(path?{path}:{})});
  bind('retry','retry','records');
  bind('empty','empty','records');
  event('refresh',[{kind:'refresh',target:'records'}]);
  const lines=['<h1>'+escape(title)+'</h1>',button('refresh','刷新'),button('retry','重新读取'),'<p id="empty">暂无数据</p>'];
  if(template==='dashboard'){
    for(const [i,k] of names.slice(1).entries()){
      const target='metric'+i;
      lines.push('<p>'+k+'　<output id="'+target+'"></output></p>');
      sources.push({type:'derived',name:target,from:'records',compute:'sum',select:k,exact:true,invalid:'error',precision:2});
      bind(target,'text',target);
    }
  }
  const tree=template==='tree',select=['crud','approval','permissions'].includes(template);
  if(select)state('selected',null);
  lines.push('<div style="overflow:auto"><table class="nb-table" aria-label="查询结果" id="grid"></table></div>');
  bind('grid',tree?'treeTable':'table','records',{key:fields,rowKey:key,labels:tableLabels,
    ...(tree?{parentKey:second}:{}),...(select?{selection:'selected',record:true}:{})});
  if(template==='crud'){
    state('draft',{});
    const fields=names.slice(1);
    lines.push('<form id="edit">'+fields.map(k=>'<label>'+k+'<input class="nb-input" name="'+k+'" required></label>').join('')+'</form>');
    bind('edit','form','draft',{writeBack:true});
    event('grid',[{kind:'set',target:'draft',value:'$selected'}],'nb:selectionchange');
    const body=Object.fromEntries(fields.map(k=>[k,'$draft.'+k]));
    lines.push(button('create','新增'),button('save','更新选中行'),button('remove','删除选中行'),
      '<dialog id="confirm"><p>确认删除选中记录？</p>'+button('cancel','取消')+button('accept','确认删除')+'</dialog>');
    event('create',[{kind:'validate',target:'edit'},...write('insert','POST',body)]);
    event('save',[{kind:'validate',target:'edit'},...write('patch','PATCH',body,true)]);
    event('remove',[{kind:'open',target:'confirm'}]);
    event('cancel',[{kind:'close',target:'confirm'}]);
    event('accept',[...write('drop','DELETE',undefined,true),{kind:'close',target:'confirm'}]);
  }else if(template==='order'){
    if(names.length<4)throw Error('主从表需行键、商品、数量、单价字段');
    const [,item,qty,price]=names;
    if([item,qty,price].includes('amount'))throw Error('amount 用于金额小计');
    state('lines',[]);
    lines.push('<form id="edit"><label>单号<input class="nb-input" required id="number"></label>',
      '<table class="nb-table" id="lines" aria-label="单据明细"></table></form>',button('save','提交单据'));
    state('number','');
    bind('number','value','number');
    bind('lines','details','lines',{incremental:true,columns:[
      {name:item,kind:'string',required:true,unique:true},{name:qty,kind:'integer',min:1,required:true},
      {name:price,kind:'decimal',min:0,required:true},
      {name:'amount',kind:'decimal',op:'multiply',left:qty,right:price,total:true,precision:2}]});
    event('save',[{kind:'validate',target:'edit'},...write('post','POST',{[key]:'$number',lines:'$lines'})]);
  }else if(template==='approval' || template==='permissions'){
    const grant=template==='permissions';
    state('value','');
    lines.push('<label>'+(grant?'角色':'处理意见')+'<input class="nb-input" id="value"></label>');
    bind('value','value','value');
    for(const [name,label] of grant?[['assign','分配角色']]:[['approve','通过'],['reject','驳回']]){
      lines.push(button(name,label));
      const body=grant?{[second]:'$value',previous:'$selected.'+second}:{mode:name,note:'$value',version:'$selected.version'};
      event(name,write(name,grant?'PATCH':'POST',{[key]:'$selected.'+key,...body},grant));
    }
  }
  if(select)for(const e of events)if(!['grid','refresh','create','cancel'].includes(e.target))e.when='selected';
  const entry='pages/'+id+'/index.html';
  const html=['<!doctype html>','<html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+'</title></head>',
    '<body class="nb-body"><main id="workspace" class="nb-container">',...lines,
    '</main><script type="module" src="./index.html.data.js"></script></body></html>',''].join('\n');
  const files=new Map([[entry,html],[entry+'.data.js',emit({sources,bindings,events})]]);
  return {next:{id,title,template,entry,version:'1.0.0',roles,depends,files:[...files.keys()]},files};
}
