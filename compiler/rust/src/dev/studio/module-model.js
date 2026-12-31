// Ownership is independent of layout on disk. Existing projects opt in one
// page at a time. The compiler still follows the actual source imports.
export const manifest='modules.json';
export const validId=value=>typeof value==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);
const revision=/^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const validPath=p=>typeof p==='string' && /^(?:[\w-]+\/)+[\w.-]+$/.test(p) && !p.includes('/.');
const ordered=keys=>[...new Set(keys)].sort();
const fail=text=>{throw Error(text);};

export function inspectModules(config,entries,uses={}){
  if(config.version!==1 || !Array.isArray(config.modules))fail('不兼容的模块配置');
  const byId=new Map(),owners=new Map(),dependencies=new Map(),errors=[];
  for(const m of config.modules){
    if(!validId(m.id) || byId.has(m.id) || !revision.test(m.version) || typeof m.title!=='string' || !m.title.trim() ||
      ![m.files,m.depends,m.roles].every(list=>Array.isArray(list) && list.every(v=>typeof v==='string')) ||
      !m.roles.every(role=>/^[\w-]+$/.test(role)))fail('请检查模块标识、版本和角色 · '+m.id);
    byId.set(m.id,m);
    dependencies.set(m.id,new Set(m.depends));
    if(m.entry && (!m.files.includes(m.entry) || !/\.(nb)?html$/.test(m.entry)))errors.push('入口未归属 · '+m.entry);
    for(const file of m.files){
      if(!validPath(file) || !entries.has(file))errors.push('缺少文件 · '+file);
      if(owners.has(file))errors.push('文件重复归属 · '+file);
      owners.set(file,m.id);
    }
  }
  for(const [file,parents] of Object.entries(uses)){
    const target=owners.get(file);
    if(!target)continue;
    for(const source of parents){
      const owner=owners.get(source);
      if(owner && owner!==target)dependencies.get(owner).add(target);
    }
  }
  const sorted=[],done=new Set(),stack=new Set();
  function visit(id){
    if(done.has(id))return;
    if(stack.has(id)){errors.push('模块循环依赖 · '+[...stack,id].join(' → '));return;}
    if(!byId.has(id)){errors.push('缺少模块 · '+id);return;}
    stack.add(id);
    for(const dep of dependencies.get(id))visit(dep);
    stack.delete(id);
    done.add(id);
    sorted.push(id);
  }
  for(const id of byId.keys())visit(id);
  return {owners,dependencies,sorted,errors};
}

export function serializeModules(config,entries,uses){
  const report=inspectModules(config,entries,uses);
  if(report.errors.length)fail(report.errors.join('\n'));
  return JSON.stringify({...config,modules:config.modules.map(m=>({...m,
    files:ordered(m.files),depends:ordered(m.depends),roles:ordered(m.roles)}))
    .sort((a,b)=>a.id<b.id?-1:a.id===b.id?0:1)},null,2)+'\n';
}

export function changeModule(config,previous,next){
  if(config.modules.some(m=>m.id===next.id && m.id!==previous))fail('同名模块已存在 · '+next.id);
  let modules=config.modules.map(m=>m.id===previous?next:previous?
    {...m,depends:m.depends.map(id=>id===previous?next.id:id)}:m);
  if(!previous)modules=[...modules,next];
  return {...config,modules};
}

// A portable module has its own folder. Preserve relative imports within
// that folder. Shared modules keep their names, versions and physical paths.
export async function packModule(config,id,uses,read){
  const item=config.modules.find(m=>m.id===id);
  if(!item)fail('请选择模块');
  const owners=new Map(config.modules.flatMap(m=>m.files.map(p=>[p,m])));
  const forward=new Map();
  for(const [file,parents] of Object.entries(uses))for(const parent of parents){
    if(!forward.has(parent))forward.set(parent,[]);
    forward.get(parent).push(file);
  }
  const wanted=new Set(item.files),depends=new Set(item.depends),files=[];
  for(const entry of wanted){
    const source=await read(entry);
    if(!source || source.conflict || source.managed || typeof source.text!=='string' || !portable(entry))fail('请单独迁移资源或托管文件 · '+entry);
    files.push({entry,text:source.text});
    const links=forward.get(entry) || [];
    if(entry.startsWith('components/') && entry.endsWith('.html') && await read(entry+'.bindings.json'))wanted.add(entry+'.bindings.json');
    for(const path of links){
      const owner=owners.get(path);
      if(owner && owner.id!==id)depends.add(owner.id);
      else wanted.add(path);
    }
  }
  return {format:1,module:{...item,depends:ordered(depends)},requires:ordered(depends).map(id=>{
    const dep=config.modules.find(m=>m.id===id);
    if(!dep)fail('缺少模块 · '+id);
    return {id,version:dep.version};
  }),files:files.sort((a,b)=>a.entry.localeCompare(b.entry))};
}
const portable=entry=>validPath(entry) && (/\.(?:m?js|ts|css|(?:nb)?html)$/.test(entry) || /^components\/.+\.html\.bindings\.json$/.test(entry));

export function unpackModule(config,pack,id=pack?.module?.id){
  if(pack?.format!==1 || !validId(id) || !validId(pack.module?.id) || !Array.isArray(pack.files) || !pack.files.length ||
    !Array.isArray(pack.requires))fail('请检查模块包格式');
  for(const {id,version} of pack.requires){
    if(!config.modules.some(m=>m.id===id && m.version===version))fail('依赖版本不匹配 · '+id+' '+version);
  }
  const original=pack.module;
  const rewrite=path=>{
    if(!portable(path))fail('不可移植的模块文件 · '+path);
    if(id===original.id || !original.files.includes(path))return path;
    const parts=path.split('/');
    if(parts[1]!==original.id || parts.length<3)fail('复制前请使用独立模块子目录 · '+path);
    parts[1]=id;
    return parts.join('/');
  };
  const files=new Map();
  for(const {entry,text} of pack.files){
    const path=rewrite(entry);
    if(files.has(path) || typeof text!=='string' || text.includes('\0'))fail('模块文件重复或无效 · '+entry);
    files.set(path,text);
  }
  const next={...original,id,entry:original.entry?rewrite(original.entry):'',files:original.files.map(rewrite)};
  if(!next.files.every(p=>files.has(p)))fail('模块缺少源码');
  return {next,files};
}
