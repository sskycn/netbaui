// Only normal project sources leave this module. A static document has no boot script.
import {site,escape,slug} from './content.js';
import {inventorySources,menu} from './inventory.js';

export const templates={company:'企业官网',journal:'内容网站',inventory:'进销存管理系统'};
export function defaults(template){
  const admin=template==='inventory';
  return {template,title:admin?'轻仓':template==='company'?'知行工场':'行间笔记',description:'为小团队提供清晰好用的工具，让工作从现场到交付顺畅衔接。',
    origin:'https://example.com',contact:'/contact',pageSize:2,auth:false,login:'/api/login',session:'/api/session',logout:'/api/logout',
    roles:{},routes:[],entry:'index.html'};
}
export function endpoint(value){
  if(!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value))throw Error('请使用同源服务路径，例如 /api/session');
  return value;
}
const pageName=/^[a-z0-9][a-z0-9/-]*\.html$/;
const roles=/^[\w-]+(?:,[\w-]+)*$/;
const head=(title,style)=>`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><link rel="stylesheet" href="./${style}.css"></head>`;

function sessionSource(c){
  return `import {createState} from '@netba/ui/state';

export const user = createState(null);
const controller = new AbortController();
const {signal} = controller;
function failure() {
  document.querySelector('[data-session-error]').hidden = false;
}
function expired() {
  user.set(null);
  location.replace(document.body.dataset.login || './login.html');
}
export function allowed(value) {
  return !value || value.split(',').some(role => user.get()?.roles.includes(role));
}
export async function start(load) {
  try {
    const response = await fetch(${JSON.stringify(c.session)}, {signal, cache:'no-store', credentials:'same-origin'});
    if (response.status === 401) return expired();
    if (!response.ok) throw new Error('Session unavailable');
    const profile = await response.json();
    if (signal.aborted) return;
    if (!Array.isArray(profile.roles)) throw new Error('Expected roles');
    user.set({name:profile.name, roles:profile.roles});
    if (!allowed(document.body.dataset.access)) return failure();
    for (const el of document.querySelectorAll('[data-roles]')) el.hidden = !allowed(el.dataset.roles);
    document.querySelector('[data-user]').textContent = profile.name;
    document.querySelector('[data-logout]').addEventListener('click', async event => {
      event.target.disabled = true;
      try {
        const result = await fetch(${JSON.stringify(c.logout)}, {signal, method:'POST', credentials:'same-origin'});
        if (result.ok || result.status === 401) expired();
        else failure();
      } catch { if (!signal.aborted) failure(); }
      finally { event.target.disabled = false; }
    }, {signal});
    document.querySelector('main').hidden = false;
    if (load) await load();
  } catch { if (!signal.aborted) failure(); }
}
window.addEventListener('app:unauthorized', expired, {signal});
window.addEventListener('unhandledrejection', failure, {signal});
window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    controller.abort();
    user.destroy();
  }
}, {signal});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); }, {signal});
`;
}
function inventory(c,exists){
  const files=inventorySources(exists,c.auth);
  const nav='layouts/inventory.html';
  files[nav]=files[nav].replace('轻仓',()=>escape(c.title));
  files['pages/index.html']=files['pages/index.html'].replace('轻仓',()=>escape(c.title));
  for(const [file,message] of Object.entries({'404':'页面不存在',error:'暂时无法访问'})){
    files['pages/'+file+'.html']=head(message,'ledger')+'<body class="nb-body"><main><h1>'+message+'</h1><a href="./index.html">返回首页</a></main></body></html>';
  }
  if(!c.auth)return files;
  for(const name of ['login','session','logout'])endpoint(c[name]);
  for(const rule of Object.values(c.roles))if(rule && !roles.test(rule))throw Error('角色用英文逗号分隔');
  files['scripts/session.js']=sessionSource(c);
  files['scripts/authorized.js']=`import {createRequest} from '@netba/ui/dist/data/response.js';

const send = createRequest(fetch, location.origin);
export async function request(options) {
  try {
    return await send(options);
  } catch (error) {
    if (error.status === 401) window.dispatchEvent(new Event('app:unauthorized'));
    throw error;
  }
}
`;
  files['pages/login.html']=head('登录','ledger')+`
<body class="nb-body"><main><section class="panel"><h1>登录 · ${escape(c.title)}</h1>
<form method="post" action="${c.login}" class="bar">
<label>用户<input class="nb-input" name="username" autocomplete="username" required></label>
<label>密码<input class="nb-input" type="password" name="password" autocomplete="current-password" required></label>
<button class="nb-button nb-button-primary">登录</button></form></section></main></body></html>\n`;
  const attr=key=>c.roles[key]?' hidden data-roles="'+c.roles[key]+'"':'';
  for(const name of Object.keys(menu)){
    files[nav]=files[nav].replace('<a href="../pages/'+name,'<a'+attr(name)+' href="../pages/'+name);
  }
  files[nav]=files[nav].replace('</header>','<span data-user></span><button class="nb-button" data-logout>退出登录</button></header>')+
    '<p role="alert" hidden data-session-error>访问受限或会话异常，请确认权限后重试。<a href="../pages/login.html">返回登录</a></p>';
  files['pages/ledger.css']+='\n[hidden]{display:none!important} [data-user]{color:white}\n';
  for(const name of ['index.html',...Object.keys(menu).filter(f=>f.endsWith('.html'))]){
    const src='pages/'+name,boot=name+'.boot.js';
    let html=files[src].replace('<body ','<body data-access="'+(c.roles[name] || '')+'" ').replace('<main>','<main hidden>');
    for(const file of Object.keys(menu))html=html.replace('<a href="./'+file,'<a'+attr(file)+' href="./'+file);
    const js=name+'.data.js';
    html=html.replace('<script type="module" src="./'+js+'"></script>','').replace('id="submit"','id="submit"'+attr('post'));
    files[src]=html.replace('</body>','<script type="module" src="./'+boot+'"></script></body>');
    files['pages/'+boot]="import {start} from '../scripts/session.js';\nstart("+(files[src+'.data.js']?"() => import('./"+js+"')":"")+");\n";
  }
  return files;
}

// Only called after comparing both source files with the native CRUD scaffold.
export function integrate(c,slug,original){
  const entry='pages/'+slug+'/index.html',script='scripts/'+slug+'.js';
  const nav='<nb-include src="../../layouts/inventory.html"></nb-include>';
  let page=original.page.replace('</head>','  <link rel="stylesheet" href="../ledger.css">\n</head>').replace('<main',nav+'\n<main');
  if(!c.auth)return {[entry]:page,[script]:original.script};
  page=page.replace('<main ','<main hidden ').replace('<body ','<body data-login="../login.html" data-access="'+(c.roles[slug+'/'] || '')+'" ');
  return {[entry]:page,[script]:`import { request } from './api.js';
import { start } from './generated/${slug}.js';
import { start as authorize, allowed } from './session.js';

authorize(() => {
  const writes = new Set(${JSON.stringify(original.writes)});
  const can = operation => !writes.has(operation) || allowed(${JSON.stringify(c.roles.write || '')});
  const send = async options => {
    try { return await request(options); }
    catch (error) {
      if (error.status === 401) window.dispatchEvent(new Event('app:unauthorized'));
      throw error;
    }
  };
  const view = start(document.getElementById('nb-${slug}-resource'), send, can);
  window.addEventListener('pagehide', event => { if (!event.persisted) view.destroy(); });
});
`};
}

function client(route){
  const params=route.path.split('/').filter(k=>k.startsWith(':')).map(k=>({name:k.slice(1),kind:route.paramType || 'string',required:true}));
  if(route.query)params.push({name:route.query,kind:route.queryType || 'string',value:route.fallback || ''});
  return `import {router} from '@netba/ui/dist/data/routes.js';
const lifetime = new AbortController();
const target = document.querySelector('[data-route]');
const routes = ${JSON.stringify([{'name':route.name,path:route.path,title:route.title,params}])};
let active;
router(routes, async value => {
  active?.abort();
  active = new AbortController();
  const {signal} = active;
  if (value.name === 'notFound') {
    target.textContent = '404 · 页面不存在';
    return;
  }
  try {
    const view = await import('../scripts/${route.name}.view.js');
    if (!signal.aborted) await view.show(target, value.params, signal);
  } catch {
    if (!signal.aborted) target.textContent = '页面加载失败，请稍后重试';
  }
}, lifetime.signal);
window.addEventListener('pagehide', event => {
  if (!event.persisted) { lifetime.abort(); active?.abort(); }
});
`;
}

function routes(c,files){
  const map=[],known=new Map(),patterns=new Set();
  const admin=c.template==='inventory';
  for(const item of c.routes){
    const {name,mode,title,parent,layout,redirect,load,values,query}=item;
    if(!slug.test(name) || known.has(name) || !['static','ssg','ssr','csr'].includes(mode))throw Error('检查路由名、类型或重复项');
    if(parent && !known.has(parent))throw Error('父路由必须在当前项之前定义');
    const inherited=known.get(parent);
    const path=(inherited?.path || '')+item.path;
    if(!/^\/(?:[a-z0-9-]+|:[a-z]\w*)(?:\/(?:[a-z0-9-]+|:[a-z]\w*))*$/.test(path) ||
       patterns.has(path.replace(/:\w+/g,':')))throw Error('路由重复或无效 · '+path);
    patterns.add(path.replace(/:\w+/g,':'));
    if(query && !/^[a-z]\w*$/.test(query))throw Error('请检查查询参数名');
    if(item.roles && !roles.test(item.roles))throw Error('角色用英文逗号分隔');
    if(redirect)endpoint(redirect);
    if(load)endpoint(load);
    const layouts=[...inherited?.layouts || [],...layout?[layout]:[]];
    if(layouts.some(l=>!slug.test(l)))throw Error('布局使用英文文件名');
    const dynamic=path.includes(':');
    const variants=mode==='ssg' && dynamic?values.split(',').map(k=>k.trim()):[''];
    if(mode==='static' && dynamic || mode==='ssg' && dynamic && (!variants.every(k=>slug.test(k)) || path.split(':').length!==2))throw Error('动态静态生成需要单一路径参数及逗号分隔的值');
    if(load && mode!=='csr' && mode!=='ssr')throw Error('请求数据仅适用于 CSR 或 SSR');
    known.set(name,{path,layouts});
    for(const id of variants){
      const base=name+(id?'-'+id:''),file=base+(mode==='static'?'.html':'.nbhtml');
      if(Object.hasOwn(files,'pages/'+file) || Object.hasOwn(files,'pages/'+base+'.html'))throw Error('路由与已有页面冲突 · '+base);
      const titleText=escape(title+(id?' · '+id:''));
      const guard=admin && c.auth && mode==='csr';
      let content=(guard?'<main hidden>':'<main>')+'<h1>'+titleText+'</h1>';
      if(mode==='ssr')content+='<p>@Model.message</p>';
      if(mode==='csr'){
        files['pages/'+base+'.js']=client({...item,path});
        files['scripts/'+base+'.view.js']=`export async function show(target, params, signal) {
${load?`  const url = new URL('${load}', location.origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {signal});
  if (response.status === 401) window.dispatchEvent(new Event('app:unauthorized'));
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  if (!signal.aborted) target.textContent = JSON.stringify(data, null, 2);`:'  target.textContent = JSON.stringify(params, null, 2);'}
}
`;
        if(guard)files['pages/'+base+'.boot.js']="import {start} from '../scripts/session.js';\nstart(() => import('./"+base+".js'));\n";
        content+='<pre data-route aria-live="polite"></pre><script type="module" src="./'+base+(guard?'.boot':'')+'.js"></script>';
      }
      for(const l of layouts)files['layouts/'+l+'.html']??='<section class="layout-'+l+'"><nb-slot></nb-slot></section>\n';
      content=layouts.reduceRight((body,l)=>'<nb-use src="../layouts/'+l+'.html">'+body+'</nb-use>',content+'</main>');
      if(mode==='ssg')files['data/routes/'+base+'.json']=JSON.stringify({id})+'\n';
      const fm=mode==='static'?'':'---\nrender: '+mode+'\n'+(mode==='ssg'?'model: ../data/routes/'+base+'.json\n':'')+'---\n';
      const body=guard?'<body data-access="'+(item.roles || '')+'"><nb-include src="../layouts/inventory.html"></nb-include>':'<body>';
      files['pages/'+file]=fm+head(title+(id?' · '+id:''),admin?'ledger':'site')+'\n'+body+content+'</body></html>\n';
      map.push({name,path:id?path.replace(/:\w+/,id):path,file:base+'.html',mode,parent,redirect,load,query,paramType:item.paramType,queryType:item.queryType,roles:guard?item.roles:undefined});
    }
  }
  return map;
}

export function generate(c,documents,exists){
  if(!Object.hasOwn(templates,c.template) || !c.title?.trim())throw Error('请选择项目并填写应用名');
  if(!/^https?:$/.test(new URL(c.origin).protocol) || new URL(c.origin).origin!==c.origin)throw Error('请使用公开站点源地址，不含路径或凭据');
  endpoint(c.contact);
  const files=c.template==='inventory'?inventory(c,exists):site(c,documents);
  const map=routes(c,files);
  const pages=Object.keys(files).filter(k=>k.startsWith('pages/') && k.endsWith('.html')).map(k=>k.slice(6));
  if(!pageName.test(c.entry) || !pages.includes(c.entry))throw Error('请选择存在的应用入口，例如 index.html');
  for(const file of pages)if(!map.some(r=>r.file===file))map.push({path:'/'+file,file,mode:'static',roles:c.auth?c.roles[file]:undefined});
  if(c.template==='inventory')for(const name of Object.keys(menu).filter(n=>n.endsWith('/'))){
    if(exists('pages/'+name+'index.html'))map.push({path:'/'+name,file:name+'index.html',mode:'static',roles:c.auth?c.roles[name]:undefined});
  }
  files['application.routes.json']=JSON.stringify({entry:c.entry,notFound:'404.html',error:'error.html',routes:map},null,2)+'\n';
  return files;
}
