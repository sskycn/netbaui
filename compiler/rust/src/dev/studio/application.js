import {node,labelled,choose,check as checkbox,post} from './controls.js';
import {generate,templates,defaults,integrate} from './application-source.js';
import {article,starter} from './content.js';
import {menu} from './inventory.js';

function check(title,value,update){
  const label=checkbox(title,value,update);
  label.append(title);
  return label;
}
const button=(text,run)=>{
  const b=node('button','',text);
  b.type='button';b.onclick=run;
  return b;
};
function field(parent,title,value,change,area=false){
  const input=node(area?'textarea':'input','');
  input.value=value ?? '';
  input.setAttribute('aria-label',title);
  input.oninput=()=>change(input.value);
  parent.append(labelled(title,input));
  return input;
}
function select(parent,title,options,value,change){
  const input=choose(title,options,value,change);
  parent.append(labelled(title,input));
  return input;
}
function details(parent,title){
  const group=node('details','');
  group.append(node('summary','',title));
  parent.append(group);
  return group;
}
const hint=text=>node('p','hint',text);
const json=data=>JSON.stringify(data,null,2)+'\n';
async function digest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
function download(name,data){
  const a=node('a','');
  a.href=URL.createObjectURL(new Blob([json(data)],{type:'application/json'}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
const modes={static:'Static · 纯静态',ssg:'SSG · 预生成',csr:'CSR · 客户端',ssr:'SSR · 服务端'};
function routing(panel,config,draw){
  panel.append(hint('路由按父子顺序定义。路径重写、重定向和服务端数据加载由宿主按 application.routes.json 接入。'));
  config.routes.forEach((r,i)=>{
    const box=details(panel,r.name+'　'+r.path+'　'+r.mode.toUpperCase());
    box.open=i===config.routes.length-1;
    for(const [key,title] of Object.entries({name:'模块名',title:'页面标题',path:'匹配路径',parent:'父模块名',layout:'布局名'})){
      field(box,title,r[key],v=>r[key]=v);
    }
    select(box,'渲染方式',modes,r.mode,v=>{r.mode=v;draw();});
    if(r.mode==='ssg')field(box,'路径枚举值',r.values,v=>r.values=v).placeholder='tea,milk';
    if(['ssr','csr'].includes(r.mode))field(box,'数据接口',r.load,v=>r.load=v).placeholder='/api/products';
    if(r.mode==='csr'){
      const types={string:'文本',integer:'整数',boolean:'布尔值'};
      select(box,'路径参数类型',types,r.paramType || 'string',v=>r.paramType=v);
      field(box,'查询参数',r.query,v=>r.query=v);
      select(box,'查询参数类型',types,r.queryType || 'string',v=>r.queryType=v);
      field(box,'默认值',r.fallback,v=>r.fallback=v);
    }
    if(config.auth && r.mode==='csr')field(box,'允许角色',r.roles,v=>r.roles=v).placeholder='admin,operator';
    field(box,'重定向',r.redirect,v=>r.redirect=v);
    box.append(button('从路由表移除',()=>{config.routes.splice(i,1);draw();}));
  });
  panel.append(button('新增路由',()=>{
    const name='view-'+(config.routes.length+1);
    config.routes.push({name,title:'新页面',path:'/'+name,mode:'static',values:''});
    draw();
  }),hint('移除路由保留已有源文件。删除或迁移旧页面前请检查文件引用。'));
}

function delivery(panel,{tree,changed,exists,notify}){
  const key='netba.deliver.'+tree.key;
  let server=false,maximum=true,feeds=exists('sitemap.xml') && exists('feed.xml');
  select(panel,'交付目标',{site:'静态站点 · release-site',server:'服务端清单 · release-server'},'site',v=>server=v==='server');
  panel.append(check('极致压缩',maximum,v=>maximum=v));
  if(feeds)panel.append(check('包含 sitemap.xml、feed.xml',true,v=>feeds=v));
  const history=node('div',''),report=node('div','');
  let entries=[];
  try{entries=JSON.parse(localStorage.getItem(key) || '[]');}catch{}
  const list=()=>history.replaceChildren(...entries.map(r=>hint(r.date+' · '+r.folder+' · '+r.bytes+' B · '+r.ms+' ms')));
  list();
  const run=button('构建并深度校验',async()=>{
    if(changed().length)return notify('请先审阅保存所有源文件');
    run.disabled=true;
    report.replaceChildren(hint('正在构建已保存的工程…'));
    try{
      const r=await post('work/deliver',{revision:tree.revision,server,maximum,feeds,routes:exists('application.routes.json')});
      const bytes=r.files.reduce((sum,f)=>sum+f.bytes,0),prev=entries.find(e=>e.folder===r.folder);
      const delta=prev?' · 相比上次 '+(bytes>prev.bytes?'+':'')+(bytes-prev.bytes)+' B':'';
      const title='深度校验通过 · '+r.folder+' · '+r.ms+' ms · '+bytes+' B'+delta;
      report.replaceChildren(node('h3','',title),hint(r.pages.length+' 页 · '+r.pages.filter(p=>p.scriptFree).length+' 页零 JS · 脚本缩减 '+r.analysis.scriptBytesSaved+' B'));
      for(const [title,info] of Object.entries({'资源大小':r.files.map(f=>f.path+' · '+f.bytes+' B'),'依赖与页面':r.pages,'裁剪与回退':r.analysis.decisions,'阶段耗时与缓存':[r.analysis.stagesMs,r.analysis.cache],'构建警告':r.warnings})){
        details(report,title).append(node('pre','',json(info)));
      }
      report.append(button('下载分析报告',()=>download('build-analysis.json',r)));
      entries=[{date:new Date().toLocaleString(),folder:r.folder,bytes,ms:r.ms},...entries].slice(0,10);
      list();
      try{localStorage.setItem(key,JSON.stringify(entries));}catch{notify('历史记录未写入本机，导出已完成');}
    }catch(e){report.replaceChildren(node('p','error',e.message));}
    finally{run.disabled=false;}
  });
  run.className='primary';
  panel.append(hint('构建使用 netbaui.config.json 的发布路径前缀。预览和草稿位于独立目录。'),run,report,node('h3','','最近交付'),history);
}

async function signature(text){
  const slots=await post('work/fragment',{text});
  const names=Array.from(text.matchAll(/\{\{nb:([\w-]+)\}\}/g),m=>'参数 '+m[1]);
  for(const slot of slots)names.push('插槽 '+slot);
  return [...new Set(names)].sort();
}
async function library(panel,{tree,read,notify,commit}){
  const options=Object.fromEntries(tree.files.filter(f=>/^(components|layouts)\/[\w/-]+\.html$/.test(f.entry)).map(f=>[f.entry,f.entry]));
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
      await commit([{entry:v.entry,file:old,text:v.text}]);
    }catch(e){notify(e.message);}
  }));
}

export async function application({tree,tabs,ask,commit,changed,notice}){
  const path='application.json',snapshot=new Map();
  const exists=entry=>tabs.has(entry) || tree.files.some(f=>f.entry===entry);
  async function read(entry){
    if(!snapshot.has(entry)){
      const tab=tabs.get(entry);
      const file=tab?{...tab}:exists(entry)?await post('work/read',{entry}):null;
      snapshot.set(entry,file);
    }
    return snapshot.get(entry);
  }
  const original=await read(path);
  let config=original?JSON.parse(original.text):defaults('company');
  const docs=new Map();
  for(const f of tree.files.filter(f=>/^content\/[\w-]+\.md$/.test(f.entry)))docs.set(f.entry,(await read(f.entry)).text);
  if(!original && !docs.size){
    const today=new Date().toISOString().slice(0,10);
    for(const [id,name] of [['field','来自现场的三条建议'],['ledger','把库存放到一张表里'],['team','团队协作的第一步']])docs.set('content/'+id+'.md',starter(name,id,today));
  }
  let selected=docs.keys().next().value;
  const root=node('div','data-center'),nav=node('div','data-index'),panel=node('div','data-settings');
  const error=node('p','error');
  error.setAttribute('role','alert');
  const notify=text=>error.textContent=text;
  root.append(nav,panel);
  let page='项目概览',pending;
  const close=()=>document.getElementById('modal').close('apply');
  function stage(files){pending=files;close();}
  function overview(){
    const template=select(panel,'项目模板',templates,config.template,v=>{config=defaults(v);draw();});
    template.disabled=!!original;
    field(panel,'应用名称',config.title,v=>config.title=v);
    field(panel,'应用入口',config.entry,v=>config.entry=v);
    if(config.template!=='inventory'){
      field(panel,'站点地址',config.origin,v=>config.origin=v);
      field(panel,'描述',config.description,v=>config.description=v,true);
      if(config.template==='company')field(panel,'咨询接口',config.contact,v=>config.contact=v);
      field(panel,'每页篇数',config.pageSize,v=>config.pageSize=Number(v));
    }
    panel.append(hint('项目源码 · application.json　公共布局 · layouts/　页面 · pages/'));
    const pages=tree.files.filter(f=>f.entry.startsWith(tree.pages+'/') && /\.n?b?html$/.test(f.entry));
    details(panel,'现有页面 · '+pages.length).append(...pages.map(f=>hint(f.entry)));
    if(config.template==='inventory')panel.append(hint('先用 OpenAPI 向导生成 products、categories、suppliers 后，菜单会自动纳入对应页面。订单由服务端核价、校验库存并按 requestId 去重。'));
  }
  function content(){
    const names=Object.fromEntries([...docs.keys()].map(k=>[k,k]));
    select(panel,'文章文件',names,selected,v=>{selected=v;draw();});
    panel.append(button('新建文章',()=>{
      let n=docs.size+1;
      while(docs.has('content/post-'+n+'.md'))n++;
      selected='content/post-'+n+'.md';
      docs.set(selected,starter('新文章','post-'+n,new Date().toISOString().slice(0,10)));
      draw();
    }));
    if(!selected)return;
    const raw=field(panel,'Markdown',docs.get(selected),v=>{docs.set(selected,v);preview();},true);
    raw.style.height='245px';
    const output=node('article','');
    panel.append(output);
    function preview(){
      try{
        const p=article(raw.value);
        output.replaceChildren(node('h3','',p.title),hint([p.date,p.category,...p.tags].join(' · ')));
        const doc=new DOMParser().parseFromString(p.html,'text/html');
        for(const a of doc.links)a.removeAttribute('href');
        output.append(...doc.body.childNodes);
      }catch(e){output.textContent=e.message;}
    }
    preview();
  }
  function access(){
    panel.append(check('启用服务端会话',config.auth,v=>{config.auth=v;draw();}),hint('仅控制菜单与界面。服务端必须验证每次访问、写入和 CSRF，并设置安全的会话 Cookie。'));
    if(!config.auth)return;
    for(const [key,title] of Object.entries({login:'登录路径',session:'会话路径',logout:'退出路径'}))field(panel,title,config[key],v=>config[key]=v);
    const rules=details(panel,'角色映射 · 留空允许任意已登录用户');
    rules.open=true;
    for(const [id,label] of Object.entries({...menu,post:'过账按钮',write:'资料写入'}))field(rules,label,config.roles[id],v=>config.roles[id]=v).placeholder='admin,operator';
  }
  async function draw(){
    nav.replaceChildren();panel.replaceChildren();notify('');
    const admin=config.template==='inventory';
    const entries={'项目概览':overview,'路由与布局':()=>routing(panel,config,draw),
      [admin?'登录与权限':'内容集合']:admin?access:content,
      '组件版本':()=>library(panel,{tree,read,notify,commit:stage}),
      '构建与交付':()=>delivery(panel,{tree,exists,changed,notify})};
    for(const name of Object.keys(entries)){
      const b=button(name,()=>{page=name;draw();});
      b.classList.toggle('active',name===page);
      nav.append(b);
    }
    panel.append(node('h3','',page));
    try{await entries[page]();}catch(e){notify(e.message);}
  }
  await draw();
  const answer=ask('应用管理',[root,error],'生成并审阅',[],true);
  const primary=document.querySelector('#actions .primary');
  nav.addEventListener('click',()=>{primary.textContent=['组件版本','构建与交付'].includes(page)?'关闭':'生成并审阅';});
  const result=await answer;
  if(result==='apply' && pending)return commit(pending);
  if(result!=='yes' || page==='构建与交付' || page==='组件版本')return;
  if(tree.pages!=='pages' || tree.layouts!=='layouts')throw Error('模板需要 pages 和 layouts 目录');
  const files=generate(config,[...docs.values()],exists);
  const edits=[],preserved=[];
  const hashes={...config.generated};
  const starters=new Map();
  if(config.template==='inventory'){
    const wrappers=await post('work/wrappers');
    for(const name of ['products','categories','suppliers']){
      if(!Object.hasOwn(wrappers,name))continue;
      const original=wrappers[name];
      const wrapper=integrate(config,name,original);
      const [entry,script]=Object.keys(wrapper);
      const page=await read(entry),controller=await read(script);
      if(!page || !controller || (page.text!==original.page && await digest(page.text)!==hashes[entry]) ||
        (controller.text!==original.script && await digest(controller.text)!==hashes[script])){
        preserved.push(entry,script);
        continue;
      }
      starters.set(entry,original.page);
      starters.set(script,original.script);
      Object.assign(files,wrapper);
    }
  }
  const add=async(entry,text,generated=false)=>{
    const file=await read(entry);
    if(file?.text===text)return;
    if(generated && file && file.text!==starters.get(entry) && !(file.starter || entry==='pages/index.html' && (await post('work/read',{entry})).starter && !changed().some(t=>t.entry===entry))){
      if(!Object.hasOwn(hashes,entry))throw Error('同名文件已存在，保留源码 · '+entry);
      if(await digest(file.text)!==hashes[entry]){preserved.push(entry);return;}
    }
    if(generated)hashes[entry]=await digest(text);
    edits.push({entry,file,text});
  };
  for(const [entry,text] of Object.entries(files))await add(entry,text,true);
  if(config.template!=='inventory')for(const [entry,text] of docs)await add(entry,text);
  await add(path,json({...config,generated:hashes}));
  if(preserved.length)notice('保留手写文件，请核对关联变更 · '+preserved.join('、'),'warning');
  if(!edits.length)return notice('应用源码已同步');
  await commit(edits);
}
