// Expand first. Every consumer, including the editor preview, sees the same
// physical pages and URL patterns, regardless of declaration order.
import {slug} from './content.js';

export const roles=/^[\w-]+(?:,[\w-]+)*$/;
export function endpoint(value){
  if(!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value))throw Error('请使用同源服务路径，例如 /api/session');
  return value;
}
export function planRoutes(config,entries=[]){
  const routes=[],modules=new Map(),outputs=new Map(),paths=new Map(),dynamic=[];
  function reserve(file,name){
    const key=file.replace(/\.nbhtml$/i,'.html').toLowerCase();
    const owner=outputs.get(key);
    if(owner && owner!==name)throw Error('输出冲突 · '+file+' · '+owner+' / '+name);
    outputs.set(key,name);
  }
  function claim(path,name){
    const key=path.replace(/\/$/,'').toLowerCase(),parts=key.split('/');
    const param=key.includes(':');
    const overlap=other=>parts.length===other.parts.length && parts.every((p,i)=>
      p===other.parts[i] || p.startsWith(':') || other.parts[i].startsWith(':'));
    const match=paths.get(key) || (param?[...paths.values()]:dynamic).find(overlap);
    if(match && match.name!==name)throw Error('路由冲突 · '+path+' · '+match.path+' ('+match.name+')');
    const item={path,name,parts};
    paths.set(key,item);
    if(param)dynamic.push(item);
  }
  const sources=new Set();
  for(const entry of entries){
    if(sources.has(entry))throw Error('同名文件已存在，保留源码 · '+entry);
    sources.add(entry);
    reserve(entry,entry);
    if(!/^pages\/.+\.(?:html|nbhtml|htm)$/i.test(entry))continue;
    const url='/'+entry.slice(6).replace(/\.nbhtml$/,'.html');
    claim(url,entry);
    if(url.endsWith('/index.html'))claim(url.slice(0,-10),entry);
    else claim(url.replace(/\.html?$/,''),entry);
  }
  for(const item of config.routes || []){
    const {name,mode,parent,layout,redirect,load,query}=item;
    if(!name || !slug.test(name) || modules.has(name) || !['static','ssg','ssr','csr'].includes(mode))throw Error('检查路由名、类型或重复项');
    if(parent && !modules.has(parent))throw Error('父路由必须在当前项之前定义');
    const inherited=modules.get(parent);
    const path=(inherited?.path || '')+item.path;
    if(!/^\/(?:[a-z0-9-]+|:[a-z]\w*)(?:\/(?:[a-z0-9-]+|:[a-z]\w*))*$/.test(path))throw Error('路由无效 · '+path);
    const params=path.split('/').filter(k=>k.startsWith(':')).map(k=>k.slice(1));
    if(new Set(params).size!==params.length || query && (!/^[a-z]\w*$/.test(query) || params.includes(query)))throw Error('路径与查询参数须有效且不能同名');
    if(item.roles && !roles.test(item.roles))throw Error('角色用英文逗号分隔');
    if(redirect)endpoint(redirect);
    if(load)endpoint(load);
    if(load && !['csr','ssr'].includes(mode))throw Error('请求数据仅适用于 CSR 或 SSR');
    const layouts=[...inherited?.layouts || [],...layout?[layout]:[]];
    if(layouts.some(l=>!slug.test(l)))throw Error('布局使用英文文件名');
    for(const layout of layouts){
      const entry='layouts/'+layout+'.html';
      if(sources.has(entry))throw Error('布局名称与内置片段冲突 · '+layout);
    }
    const variants=mode==='ssg' && params.length?String(item.values || '').split(',').map(k=>k.trim()):[''];
    if(params.length && (mode==='static' || mode==='ssg' && (params.length!==1 || !variants.every(k=>slug.test(k)))))throw Error('动态静态生成需要单一路径参数及逗号分隔的值');
    if(new Set(variants).size!==variants.length)throw Error('重复的静态路径值 · '+path);
    modules.set(name,{path,layouts});
    for(const id of variants){
      const base=name+(id?'-'+id:''),entry='pages/'+base+(mode==='static'?'.html':'.nbhtml');
      const publicPath=id?path.replace(/:\w+/,id):path;
      const owner=name+' ('+publicPath+')';
      reserve(entry,owner);
      claim(publicPath,owner);
      claim('/'+base+'.html',owner);
      if(mode==='csr'){
        reserve('pages/'+base+'.js',owner);
        reserve('scripts/'+base+'.view.js',owner);
        if(config.template==='inventory' && config.auth)reserve('pages/'+base+'.boot.js',owner);
      }
      if(mode==='ssg')reserve('data/routes/'+base+'.json',owner);
      routes.push({...item,base,entry,id,path:publicPath,layouts,file:base+'.html'});
    }
  }
  return routes;
}
