import {node,labelled,choose,check as checkbox,post} from './controls.js';
import {generate,templates,defaults,integrate} from './application-source.js';
import {starter} from './content.js';
import {library} from './component-versions.js';
import {planRoutes} from './route-plan.js';
import {convert} from './values.js';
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
function routing(panel,config,draw,collection){
  const preview=node('div','route-preview');
  preview.setAttribute('aria-live','polite');
  function update(){
    try{
      for(const r of config.routes)if(r.query && r.fallback && r.mode==='csr')convert(r.fallback,{name:r.query,kind:r.queryType});
      const builtins=Object.keys(collection);
      const rows=planRoutes(config,builtins);
      preview.replaceChildren(...rows.map(route=>{
        const row=node('p','hint',route.path+' → '+route.file+' · '+route.mode.toUpperCase()+(route.layouts.length?' · '+route.layouts.join(' / '):''));
        return row;
      }));
    }catch(e){preview.replaceChildren(node('p','error',e.message));}
  }
  const outline=node('div','');
  const groups=new Map();
  panel.append(preview,outline);
  outline.oninput=update;
  update();
  panel.append(hint('路由按父子顺序定义。路径重写、重定向和服务端数据加载由宿主按 application.routes.json 接入。'));
  config.routes.forEach((r,i)=>{
    const box=details(groups.get(r.parent) || outline,r.name+'　'+r.path+'　'+r.mode.toUpperCase());
    const children=config.routes.filter(child=>child.parent===r.name && child.parent);
    let previousFile=r.name+'.html';
    groups.set(r.name,box);
    box.open=i===config.routes.length-1 || children.length>0;
    for(const [key,title] of Object.entries({name:'模块名',title:'页面标题',description:'页面描述',path:'匹配路径',layout:'布局名'})){
      field(box,title,r[key],v=>{
        if(key==='name'){
          for(const child of children)child.parent=v;
          const next=v+'.html';
          if(config.entry===previousFile)config.entry=next;
          if(config.links)config.links=config.links.split('\n').map(line=>line.endsWith(' '+previousFile)?line.slice(0,-previousFile.length)+next:line).join('\n');
          previousFile=next;
        }
        r[key]=v;
      });
    }
    select(box,'父模块名',{'':'根路由',...Object.fromEntries(config.routes.slice(0,i).map(p=>[p.name,p.name]))},r.parent,v=>{r.parent=v;draw();});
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
    if(config.auth)field(box,'允许角色',r.roles,v=>r.roles=v).placeholder='admin,operator';
    field(box,'重定向',r.redirect,v=>r.redirect=v);
    box.append(button('复制路由',()=>{
      const name=nextName();
      config.routes.push({...r,name,path:'/'+name,title:r.title+' · 副本'});
      draw();
    }),button('从路由表移除',()=>{
      if(config.routes.some(p=>p.parent===r.name))return preview.replaceChildren(node('p','error','请先调整子路由'));
      config.routes.splice(i,1);draw();
    }));
  });
  function nextName(){
    let i=config.routes.length+1;
    while(groups.has('view-'+i))i++;
    return 'view-'+i;
  }
  panel.append(button('新增路由',()=>{
    const name=nextName();
    config.routes.push({name,title:'新页面',path:'/'+name,mode:'static',values:''});
    draw();
  }),hint('生成前校验展开路径。已停用且摘要一致的生成文件会列入移除审阅，手工修改的文件保留。'));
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
      const {buildConfig,...r}=await post('work/deliver',{revision:tree.revision,server,maximum,feeds,routes:exists('application.routes.json')});
      const bytes=r.files.reduce((sum,f)=>sum+f.bytes,0),prev=entries.find(e=>e.folder===r.folder);
      const delta=prev?' · 相比上次 '+(bytes>prev.bytes?'+':'')+(bytes-prev.bytes)+' B':'';
      const title='深度校验通过 · '+r.folder+' · '+r.ms+' ms · '+bytes+' B'+delta;
      report.replaceChildren(node('h3','',title),hint(r.pages.length+' 页 · '+r.pages.filter(p=>p.scriptFree).length+' 页零 JS · 脚本缩减 '+r.analysis.scriptBytesSaved+' B'));
      for(const [title,info] of Object.entries({'资源大小':r.files.map(f=>f.path+' · '+f.bytes+' B'),'依赖与页面':r.pages,'裁剪与回退':r.analysis.decisions,'阶段耗时与缓存':[r.analysis.stagesMs,r.analysis.cache],'构建警告':r.warnings})){
        details(report,title).append(node('pre','',json(info)));
      }
      report.append(button('下载分析报告',()=>download('build-analysis.json',r)),
        button('下载发布配置',()=>download('netbaui.release.json',buildConfig)),
        hint('放在项目配置旁，执行 netbaui-rs publish --config netbaui.release.json'));
      entries=[{date:new Date().toLocaleString(),folder:r.folder,bytes,ms:r.ms},...entries].slice(0,10);
      list();
      try{localStorage.setItem(key,JSON.stringify(entries));}catch{notify('历史记录未写入本机，导出已完成');}
    }catch(e){report.replaceChildren(node('p','error',e.message));}
    finally{run.disabled=false;}
  });
  run.className='primary';
  panel.append(hint('构建使用 netbaui.config.json 的发布路径前缀。预览和草稿位于独立目录。'),run,report,node('h3','','最近交付'),history);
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
  for(const f of tree.files.filter(f=>/^content\/[^/]+\.md$/.test(f.entry)))docs.set(f.entry,(await read(f.entry)).text);
  if(!original && !docs.size){
    const today=new Date().toISOString().slice(0,10);
    for(const [id,name] of [['field','来自现场的三条建议'],['ledger','把库存放到一张表里'],['team','团队协作的第一步']])docs.set('content/'+id+'.md',starter(name,id,today));
  }
  let selected=docs.keys().next().value;
  const root=node('div','data-center'),nav=node('div','data-index');
  let panel;
  const error=node('p','error');
  error.setAttribute('role','alert');
  const notify=text=>error.textContent=text;
  root.append(nav);
  let page='项目概览',pending;
  const close=()=>document.getElementById('modal').close('apply');
  function stage(files,version){pending={files,version};close();}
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
      const theme=details(panel,'站点外观与导航');
      field(theme,'品牌色',config.accent || '#08675b',v=>config.accent=v).type='color';
      field(theme,'页眉名称',config.brand || config.title,v=>config.brand=v);
      field(theme,'页脚文字',config.footer || config.title,v=>config.footer=v);
      field(theme,'导航附加项',config.links || '',v=>config.links=v,true).placeholder='每行一项，如 服务 service.html';
    }
    panel.append(hint('项目源码 · application.json　公共布局 · layouts/　页面 · pages/'));
    const pages=tree.files.filter(f=>f.entry.startsWith(tree.pages+'/') && /\.(?:nb)?html$/.test(f.entry));
    details(panel,'现有页面 · '+pages.length).append(...pages.map(f=>hint(f.entry)));
    if(config.template==='inventory')panel.append(hint('先用 OpenAPI 向导生成 products、categories、suppliers 后，菜单会自动纳入对应页面。订单由服务端核价、校验库存并按 requestId 去重。'));
  }
  let cancelPreview;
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
    const front=/^(\uFEFF?---\r?\n)([\s\S]*?)(?=^---\r?$)/m;
    const flag=/^draft:[ \t]*true[ \t]*\r?$/m;
    const header=()=>front.exec(docs.get(selected));
    const draft=check('文章草稿 · 不发布',flag.test(header()?.[2] || ''),enabled=>{
      const source=docs.get(selected),match=header();
      if(!match || match.index!==0)return notify('请检查 Front Matter');
      const head=match[2].replace(/^draft:[^\n]*\n/g,'');
      const newline=match[1].endsWith('\r\n')?'\r\n':'\n';
      docs.set(selected,match[1]+head+(enabled?'draft: true'+newline:'')+source.slice(match[0].length));
      draw();
    });
    panel.append(draft);
    const raw=field(panel,'Markdown',docs.get(selected),v=>{
      docs.set(selected,v);
      draft.querySelector('input').checked=flag.test(header()?.[2] || '');
      schedule();
    },true);
    raw.style.height='245px';
    const output=node('article','');
    panel.append(output);
    // Keep at most one preview in flight. The same worker stages saves.
    let timer,active,serial=0;
    cancelPreview=()=>{clearTimeout(timer);active?.abort();};
    function schedule(){
      clearTimeout(timer);
      const id=++serial;
      timer=setTimeout(()=>preview(id),90);
    }
    async function preview(id){
      if(active || !raw.isConnected)return;
      active=new AbortController();
      const {signal}=active;
      try{
        const p=await post('work/content',{source:raw.value},signal);
        if(signal.aborted || id!==serial)return;
        output.replaceChildren(node('h3','',p.title),hint([p.date,p.category,...p.tags].join(' · ')));
        const doc=new DOMParser().parseFromString(p.html,'text/html');
        for(const a of doc.links)a.removeAttribute('href');
        output.append(...doc.body.childNodes);
      }catch(e){if(!signal.aborted && id===serial)output.textContent=e.message;}
      finally{
        active=null;
        if(!signal.aborted && id!==serial)schedule();
      }
    }
    schedule();
  }
  function access(){
    panel.append(check('启用服务端会话',config.auth,v=>{config.auth=v;draw();}),hint('仅控制菜单与界面。服务端必须验证每次访问、写入和 CSRF，并设置安全的会话 Cookie。'));
    if(!config.auth)return;
    for(const [key,title] of Object.entries({login:'登录路径',session:'会话路径',logout:'退出路径'}))field(panel,title,config[key],v=>config[key]=v);
    const rules=details(panel,'角色映射 · 留空允许任意已登录用户');
    rules.open=true;
    for(const [id,label] of Object.entries({...menu,post:'过账按钮',write:'资料写入'}))field(rules,label,config.roles[id],v=>config.roles[id]=v).placeholder='admin,operator';
  }
  const collection=()=>config.template==='inventory'?{}:post('work/content',{config,documents:[...docs.values()]});
  let revision=0;
  async function draw(){
    cancelPreview?.();
    const current=++revision;
    // Each asynchronous view owns its DOM until the next navigation.
    panel=node('div','data-settings');
    root.replaceChildren(nav,panel);
    nav.replaceChildren();notify('');
    const active=fn=>(...args)=>{if(current===revision)return fn(...args);};
    const tools={tree,read,notify:active(notify),commit:active(stage),button,details,field,select,download};
    const admin=config.template==='inventory';
    const entries={'项目概览':overview,'路由与布局':async()=>{
        const articles=await collection();
        if(current===revision)routing(panel,config,draw,generate({...config,routes:[],entry:'index.html'},articles,exists));
      },
      [admin?'登录与权限':'内容集合']:admin?access:content,
      '业务模块':async()=>{
        const {modules}=await import('./modules.js');
        if(current===revision)await modules(panel,{...tools,digest});
      },
      '组件版本':()=>library(panel,tools),
      '构建与交付':()=>delivery(panel,{tree,exists,changed,notify:active(notify)})};
    for(const name of Object.keys(entries)){
      const b=button(name,()=>{page=name;draw();});
      b.classList.toggle('active',name===page);
      nav.append(b);
    }
    panel.append(node('h3','',page));
    try{await entries[page]();}catch(e){if(current===revision)notify(e.message);}
  }
  await draw();
  const answer=ask('应用管理',[root,error],'生成并审阅',[],true);
  const primary=document.querySelector('#actions .primary');
  nav.addEventListener('click',()=>{primary.textContent=['组件版本','构建与交付','业务模块'].includes(page)?'关闭':'生成并审阅';});
  const result=await answer;
  revision++;
  cancelPreview?.();
  if(result==='apply' && pending)return commit(pending.files,[],[],pending.version);
  if(result!=='yes' || page==='构建与交付' || page==='组件版本' || page==='业务模块')return;
  if(tree.pages!=='pages' || tree.layouts!=='layouts')throw Error('模板需要 pages 和 layouts 目录');
  const articles=await collection();
  if(config.template!=='inventory')config.collection=Object.keys(articles).sort();
  const external=tree.files.filter(f=>!f.dir && /^pages\/.+\.(?:html|nbhtml)$/i.test(f.entry) &&
    !Object.hasOwn(config.generated || {},f.entry) && !(config.template==='inventory' && /^pages\/(products|categories|suppliers)\/index\.html$/.test(f.entry)));
  const authored=[];
  for(const {entry} of external){
    if(entry==='pages/index.html' && (await post('work/read',{entry})).starter && !changed().some(t=>t.entry===entry))continue;
    authored.push(entry);
  }
  const files=generate(config,articles,exists,authored);
  const edits=[],preserved=[],retire=[];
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
  for(const entry of Object.keys(hashes)){
    if(Object.hasOwn(files,entry) || preserved.includes(entry))continue;
    const old=await read(entry);
    if(old && (old.managed || await digest(old.text)!==hashes[entry])){
      throw Error('已废弃文件包含手写修改，请先迁移或核对后移除 · '+entry);
    }
    if(old)retire.push(entry);
    delete hashes[entry];
  }
  await add(path,json({...config,generated:hashes}));
  if(preserved.length)notice('保留手写文件，请核对关联变更 · '+preserved.join('、'),'warning');
  if(!edits.length)return notice('应用源码已同步');
  await commit(edits,retire,preserved);
}
