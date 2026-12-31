import {node,labelled,post,check} from './controls.js';
const json=JSON.stringify;
async function signature(text){
  const slots=await post('work/fragment',{text});
  const names=Array.from(text.matchAll(/\{\{nb:([\w-]+)\}\}/g),m=>'参数 '+m[1]);
  for(const slot of slots)names.push('插槽 '+slot);
  return [...new Set(names)].sort();
}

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
  files.disabled=true;
  const version=field(panel,'版本','1.0.0',()=>{});
  const users=await post('work/uses');
  const targets=details(panel,'选择性升级 · 另存版本并更新指定使用方');
  const selected=new Set();
  const history=select(panel,'升级历史',{'':'无'},'',()=>{});
  const records=async entry=>(await post('work/history',{entry})).filter(item=>item.version && !item.interrupted);

  async function inspect(){
    const file=files.value;
    if(!file)return;
    targets.replaceChildren(targets.firstChild);
    selected.clear();
    for(const owner of users[file] || []){
      const label=check(owner,false,on=>on?selected.add(owner):selected.delete(owner));
      label.append(owner);
      targets.append(label);
    }
    targets.append(node('p','hint','不选择时更新原文件。选择时仅调整勾选文件内的静态引用。'));
    const prefix='引用页面 · '+(users[file]?.join('、') || '无');
    let summary;
    try{summary=(await signature((await read(file)).text)).join(' · ');}catch(e){summary=e.message;}
    const list=await records(file);
    if(file!==files.value)return;
    history.replaceChildren(...list.map(r=>new Option('升级至 '+r.version+' 前 · '+new Date(Number(r.id.split('-')[0])).toLocaleString(),r.id)));
    info.textContent=prefix+'\n'+summary;
  }
  await inspect();
  files.disabled=false;
  async function undo(latest){
    try{
      const entry=files.value;
      const list=await records(entry);
      const id=latest?list[0]?.id:history.value;
      if(!id)throw Error('暂无已提交的组件升级记录');
      const file=await read(entry);
      const record=await post('work/history',{entry,id});
      if(!file || !record.text || latest && file.digest!==record.digest)throw Error('升级后源码已改变，保留当前文件');
      if(json(await signature(file.text))!==json(await signature(record.text)))throw Error('参数或插槽不兼容');
      commit([{entry,file,text:record.text}]);
    }catch(e){notify(e.message);}
  }
  panel.append(button('恢复上次升级前版本',()=>undo(true)),button('比较并恢复所选版本',()=>undo(false)));
  const pack=node('input','');
  pack.type='file';pack.accept='.json';
  const valid=v=>/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
  panel.append(info,button('导出版本',async()=>{
    try{
      if(!valid(version.value))throw Error('请填写三段式版本号');
      const entry=files.value,text=(await read(entry)).text;
      await signature(text);
      const companion=await read(entry+'.bindings.json');
      const bundle=companion?JSON.parse(companion.text):null;
      const pending=[entry],assets={};
      const add=p=>pending.push(new URL(p,'https://project.invalid/'+entry).pathname.slice(1));
      if(bundle){
        for(const link of bundle.links)add(link.href);
        for(const s of bundle.model.sources)for(const path of [s.module,s.catalog])if(path)add(path);
        const {walkSteps}=await import('./data-source.js');
        for(const e of bundle.model.events)for(const a of walkSteps(bundle.model.events,e))if(a.kind==='call')add(a.target);
        assets[entry+'.bindings.json']=companion.text;
      }
      const visited=new Set();
      for(const p of pending){
        if(visited.has(p))continue;
        visited.add(p);
        if(p!==entry){
          const file=await read(p);
          if(!file || typeof file.text!=='string' || !/\.(?:html|css|m?js|ts)$/.test(p))throw Error('请单独迁移二进制或不支持的依赖 · '+p);
          assets[p]=file.text;
        }
        for(const [dep,owners] of Object.entries(users))if(owners.includes(p))pending.push(dep);
      }
      download(entry.split('/').pop()+'.json',{entry,version:version.value,text,...(Object.keys(assets).length?{files:assets}:{})});
    }catch(e){notify(e.message);}
  }),labelled('导入版本',pack),button('检查兼容性并审阅',async()=>{
    try{
      const file=pack.files[0];
      if(!file || file.size>262144)throw Error('请选择小于 256 KiB 的组件版本');
      const v=JSON.parse(await file.text());
      if(!/^(components|layouts)\/(?:[\w-]+\/)*[\w-]+\.html$/.test(v.entry) || !valid(v.version) || typeof v.text!=='string')throw Error('请检查片段格式');
      const old=await read(v.entry),next=await signature(v.text);
      if(old && json(await signature(old.text))!==json(next))throw Error('参数或插槽不兼容，请在新路径导入');
      info.textContent=v.entry+' · '+v.version+' · 使用方 '+(users[v.entry]?.join('、') || '无');
      const extras=[];
      for(const [entry,text] of Object.entries(v.files || {})){
        if(typeof text!=='string' || entry===v.entry || !(entry===v.entry+'.bindings.json' ||
          /^(?:[\w-]+\/)+[\w.-]+\.(?:html|ts|m?js|css)$/.test(entry)))throw Error('不支持的依赖 · '+entry);
        if(entry===v.entry+'.bindings.json'){
          const {validate}=await import('./data-source.js');
          validate(JSON.parse(text).model);
        }
        const existing=await read(entry);
        if(existing && existing.text!==text)throw Error('依赖已存在且内容不同 · '+entry);
        if(!existing)extras.push({entry,file:null,text});
      }
      if(selected.size){
        if(v.files || await read(v.entry+'.bindings.json'))throw Error('请选择完整导入，避免仅升级部分业务绑定');
        if(v.entry!==files.value)throw Error('请选择与导入文件相同的组件');
        const entry=v.entry.slice(0,-5)+'-v'+v.version.replaceAll('.','-')+'.html';
        const edits=await post('work/retarget',{entry:v.entry,to:entry,owners:[...selected]});
        await commit([{entry,file:null,text:v.text},...edits],v.version);
      }else await commit([{entry:v.entry,file:old,text:v.text},...extras],v.version);
    }catch(e){notify(e.message);}
  }));
}
