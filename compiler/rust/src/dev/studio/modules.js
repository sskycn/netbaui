import {node,labelled,post} from './controls.js';
import {escape} from './ranges.js';
import {manifest,changeModule,inspectModules,serializeModules,packModule,unpackModule} from './module-model.js';
import {templates,instantiate} from './module-templates.js';

const list=value=>value.split(/[,\n]/).map(v=>v.trim()).filter(Boolean);
const choices=values=>Object.fromEntries(values.map(v=>[v,v]));

export async function modules(panel,{tree,read,notify,commit,button,details,field,select,download,digest}){
  const original=await read(manifest);
  const config=original?JSON.parse(original.text):{version:1,modules:[]};
  const entries=new Set(tree.files.filter(f=>!f.dir).map(f=>f.entry));
  const uses=await post('work/uses');
  const graph=inspectModules(config,entries,uses);
  const hint=text=>node('p','hint',text);
  const run=fn=>async()=>{notify('');try{await fn();}catch(error){notify(error.message);}};
  const items=config.modules.map(m=>[m.id,m.title+' · '+m.id]);
  const selected=select(panel,'业务模块',{'':'新建模块',...Object.fromEntries(items)},'',edit);
  const form=node('div','');
  panel.append(form);
  function review(next,files=[]){
    const known=new Set([...entries,...files.map(f=>f.entry)]);
    const text=serializeModules(next,known,uses);
    if(text!==original?.text)files.push({entry:manifest,file:original,text});
    if(!files.length)throw Error('配置没有变化');
    commit(files);
  }
  async function install({next,files}){
    const prior=config.modules.find(m=>m.id===next.id);
    if(prior && (prior.version===next.version || prior.version.localeCompare(next.version,'en',{numeric:true})>0))
      throw Error('版本没有增加，请更新版本或另存模块');
    const edits=[],generated={};
    for(const [entry,text] of files){
      const file=await read(entry);
      const owned=next.files.includes(entry);
      const tracked=owned && file && prior?.generated?.[entry]===await digest(file.text);
      if(file && file.text!==text && !tracked)throw Error('保留本地文件，内容冲突 · '+entry);
      if(owned && (!file || tracked))generated[entry]=await digest(text);
      if(file?.text!==text)edits.push({entry,file,text});
    }
    if(prior?.files.some(p=>!next.files.includes(p)))throw Error('新版缺少原模块文件，请先调整文件归属');
    review(changeModule(config,prior?.id,{...next,generated}),edits);
  }
  function edit(id){
    form.replaceChildren();
    const m=config.modules.find(v=>v.id===id);
    const key=field(form,'模块标识',id,()=>{});
    const title=field(form,'模块名称',m?.title,()=>{});
    const options=details(form,'归属、依赖和菜单');
    options.open=!!m;
    const version=field(options,'模块版本',m?.version || '1.0.0',()=>{});
    const entry=select(options,'菜单入口',{'':'无菜单',...choices([...entries].filter(p=>p.startsWith(tree.pages+'/') && p.endsWith('html')))},m?.entry || '',()=>{});
    const group=field(options,'所属分组',m?.group,()=>{});
    const depends=field(options,'前置模块',m?.depends.join(','),()=>{});
    const roles=field(options,'可见角色',m?.roles.join(','),()=>{});
    const files=field(options,'模块文件',m?.files.join('\n'),()=>{},true);
    const file=select(options,'收集文件',{'':'选择页面或文件',...choices([...entries].filter(f=>f.includes('/')))},'',value=>{
      if(!value)return;
      const added=[value,...['.data.js','.boot.js','.bindings.json'].map(k=>value+k).filter(p=>entries.has(p))];
      files.value=[...new Set([...list(files.value),...added])].join('\n');
      if(value.startsWith(tree.pages+'/') && value.endsWith('html') && !entry.value)entry.value=value;
      file.value='';
    });
    options.append(hint('每行一个源码路径。共享文件可不指定归属。依赖和角色用逗号分隔，权限由接口校验。'));
    const values=()=>({...m,id:key.value.trim(),title:title.value.trim(),version:version.value.trim(),entry:entry.value,
      group:group.value.trim(),roles:list(roles.value),depends:list(depends.value),files:list(files.value)});
    options.append(button('审阅模块配置',run(()=>review(changeModule(config,id,values())))));
    if(m){
      const audit=details(form,'查看模块数据与事件');
      audit.ontoggle=run(async()=>{
        if(!audit.open || audit.childElementCount>1)return;
        const {parseModule}=await import('./data-source.js');
        for(const entry of m.files.filter(p=>p.endsWith('.data.js'))){
          const source=await read(entry);
          if(!source){audit.append(hint('缺少文件 · '+entry));continue;}
          try{
            const {model}=parseModule(source.text);
            const actions=model.events.map(e=>e.flow || e.target+' · '+e.on);
            const sources=model.sources.map(o=>o.name+' ('+o.type+')');
            audit.append(hint(entry),node('pre','',[...sources,...actions].join('\n')));
          }catch{audit.append(hint('请在源码中检查自定义控制器 · '+entry));}
        }
        if(audit.childElementCount===1)audit.append(hint('未收集页面数据控制器'));
      });
      const target=field(form,'另存为模块',m.id+'-copy',()=>{});
      form.append(button('复制并审阅',run(async()=>{
        const pack=await packModule(config,id,uses,read);
        await install(unpackModule(config,pack,target.value.trim()));
      })),button('导出模块模板',run(async()=>download(id+'.module.json',await packModule(config,id,uses,read)))));
      const transfer=details(form,'移动文件归属');
      const dest=select(transfer,'移入模块',{'':'共享文件',...Object.fromEntries(items.filter(([key])=>key!==id))},'',()=>{});
      const path=select(transfer,'移动文件',choices(m.files),m.files[0],()=>{});
      transfer.append(button('审阅归属调整',run(()=>{
        if(!path.value || path.value===m.entry)throw Error('请先更换菜单入口');
        const next=structuredClone(config);
        const src=next.modules.find(v=>v.id===id);
        src.files=src.files.filter(f=>f!==path.value);
        if(src.generated)delete src.generated[path.value];
        next.modules.find(v=>v.id===dest.value)?.files.push(path.value);
        review(next);
      })));
    }else{
      const create=details(form,'从模板创建');
      create.open=true;
      const template=select(create,'业务模板',templates,'crud',update);
      const url=field(create,'列表接口','',()=>{});
      const path=field(create,'数组路径','items',()=>{});
      const fields=field(create,'映射字段','id,name',()=>{});
      const policy=hint('');
      function update(kind){
        policy.textContent=({
          crud:'首列为键。新增 POST，更新 PATCH /{键}，删除 DELETE /{键}。',
          tree:'前两列为节点键和父键。',dashboard:'汇总除首列外的数值字段。接口应返回完整集合。',
          approval:'选中记录后 POST 行键、version、mode 和 note。',permissions:'按行键 PATCH /{键}，第二列为角色字段。',
          order:'依次填写单号、商品、数量和单价。POST 单号与 lines 数组。'
        })[kind];
      }
      update(template.value);
      create.append(policy,button('生成模块并审阅',run(async()=>{
        const item=instantiate({...values(),template:template.value,url:url.value.trim(),fields:fields.value.trim(),path:path.value.trim()});
        item.next.group=group.value.trim();
        await install(item);
      })));
      const pack=details(form,'导入或升级');
      const input=node('input','');
      input.type='file';input.accept='.json';
      pack.append(labelled('模块文件包',input),hint('仅导入可信项目。模块标识留空沿用原名。手改文件和不匹配的依赖会阻止导入。'),
        button('检查模块包',run(async()=>{
          const f=input.files[0];
          if(!f || f.size>3*1024*1024)throw Error('请选择 3 MiB 以内的模块包');
          await install(unpackModule(config,JSON.parse(await f.text()),key.value.trim() || undefined));
        })));
    }
  }
  edit('');
  const status=details(panel,'依赖检查 · '+config.modules.length+' 个模块');
  status.open=!!graph.errors.length;
  const summary=graph.sorted.map(id=>id+' → '+([...graph.dependencies.get(id)].join('、') || '无依赖'));
  status.append(node('pre','',[...graph.errors,...summary].join('\n') || '尚未划分模块，现有页面可直接加入。'));
  const unused=tree.files.filter(f=>f.mime && !uses[f.entry]?.length);
  if(unused.length)status.append(hint('未发现静态引用 · '+unused.map(f=>f.entry).join('、')));
  if(items.length)status.append(button('生成菜单片段',run(async()=>{
    const entry=tree.layouts+'/modules.html';
    const file=await read(entry);
    if(file && config.menuDigest!==await digest(file.text))throw Error('保留手写菜单 · '+entry);
    const links=config.modules.filter(m=>m.entry).map(m=>{
      const attrs=m.roles.length?' hidden data-roles="'+m.roles.join(',')+'"':'';
      return '  <a'+attrs+' href="../'+escape(m.entry)+'">'+escape(m.title)+'</a>';
    });
    if(!links.length)throw Error('请先设置菜单入口');
    const text=['<nav aria-label="业务模块">',...links,'</nav>',''].join('\n');
    review({...config,menuDigest:await digest(text)},[{entry,file,text}]);
  })));
}
