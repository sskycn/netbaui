import {node,labelled,post} from './controls.js';
const json=JSON.stringify;
async function signature(text){
  const slots=await post('work/fragment',{text});
  const names=Array.from(text.matchAll(/\{\{nb:([\w-]+)\}\}/g),m=>'参数 '+m[1]);
  for(const slot of slots)names.push('插槽 '+slot);
  return [...new Set(names)].sort();
}
// Rollback only the exact imported revision, never a later manual edit.
const previous=new Map();
export async function library(panel,{tree,read,notify,commit,button,details,field,select,download}){
  const options=Object.fromEntries(tree.files.filter(f=>/^(components|layouts)\/[\w/-]+\.html$/.test(f.entry)).map(f=>[f.entry,f.entry]));
  const create=details(panel,'新建项目组件');
  const component=field(create,'组件文件名','',()=>{});
  const param=field(create,'标题参数','title',()=>{});
  const slot=field(create,'插槽名','default',()=>{});
  const trigger=field(create,'操作按钮参数','',()=>{});
  create.append(node('p','hint','选填按钮文字参数。在页面数据面板为实例容器绑定点击动作。'),button('创建并审阅',async()=>{
    try{
      const valid=/^[a-z][a-z0-9-]{0,62}$/;
      const [id,key,outlet,action]=[component,param,slot,trigger].map(input=>input.value.trim());
      if(![id,key,outlet].every(k=>valid.test(k)) || key==='src' || action && (!valid.test(action) || action==='src' || action===key))throw Error('请填写不重复的英文参数名');
      const entry='components/'+id+'.html';
      if(await read(entry))throw Error('同名组件已存在');
      const text='<section class="nb-card nb-card-body">\n  <h2>{{nb:'+key+'}}</h2>\n  <nb-slot'+
        (outlet==='default'?'':' name="'+outlet+'"')+'></nb-slot>\n'+
        (action?'  <button class="nb-button" type="button">{{nb:'+action+'}}</button>\n':'')+'</section>\n';
      await signature(text);
      commit([{entry,file:null,text}]);
    }catch(e){notify(e.message);}
  }));
  const info=node('pre','');
  const files=select(panel,'项目片段',options,Object.keys(options)[0],inspect);
  const version=field(panel,'版本','1.0.0',()=>{});
  const users=await post('work/uses');
  async function inspect(){
    const file=files.value;
    if(!file)return;
    const prefix='引用页面 · '+(users[file]?.join('、') || '无');
    let summary;
    try{summary=(await signature((await read(file)).text)).join(' · ');}catch(e){summary=e.message;}
    if(file===files.value)info.textContent=prefix+'\n'+summary;
  }
  await inspect();
  panel.append(button('恢复上次升级前版本',async()=>{
    try{
      const entry=files.value;
      const record=previous.get(tree.key+'/'+entry);
      if(!record)throw Error('当前窗口没有该组件的升级记录，可导入以前导出的版本');
      const file=await read(entry);
      if(!file || file.text!==record.after)throw Error('升级后源码已改变，保留当前文件');
      commit([{entry,file,text:record.before}]);
    }catch(e){notify(e.message);}
  }));
  const pack=node('input','');
  pack.type='file';pack.accept='.json';
  const valid=v=>/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
  panel.append(info,button('导出版本',async()=>{
    try{
      if(!valid(version.value))throw Error('请填写三段式版本号');
      const entry=files.value,text=(await read(entry)).text;
      await signature(text);
      download(entry.split('/').pop()+'.json',{entry,version:version.value,text});
    }catch(e){notify(e.message);}
  }),labelled('导入版本',pack),button('检查兼容性并审阅',async()=>{
    try{
      const file=pack.files[0];
      if(!file || file.size>262144)throw Error('请选择小于 256 KiB 的组件版本');
      const v=JSON.parse(await file.text());
      if(!/^(components|layouts)\/[\w-]+\.html$/.test(v.entry) || !valid(v.version) || typeof v.text!=='string')throw Error('请检查片段格式');
      const old=await read(v.entry),next=await signature(v.text);
      if(old && json(await signature(old.text))!==json(next))throw Error('参数或插槽不兼容，请在新路径导入');
      info.textContent=v.entry+' · '+v.version+' · 使用方 '+(users[v.entry]?.join('、') || '无');
      if(old && old.text!==v.text){
        const key=tree.key+'/'+v.entry;
        previous.delete(key);
        if(previous.size>=8)previous.delete(previous.keys().next().value);
        previous.set(key,{before:old.text,after:v.text});
      }
      await commit([{entry:v.entry,file:old,text:v.text}]);
    }catch(e){notify(e.message);}
  }));
}
