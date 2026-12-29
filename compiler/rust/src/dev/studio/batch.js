// The draft stays in memory. Only a reviewed server plan can write the project.
import { action, check, kinds, node, post } from './controls.js';
import { designPage, designHistory } from './designer.js';
import { simulate } from './preview.js';

const $ = name => document.getElementById('batch-' + name);
const route = op => op.method + ' ' + op.path;
const matches = (id,op) => id === op.id || id === route(op);
const owns = (page,op) => page.operations.some(id => matches(id,op));
const hint = text => node('p','muted',text);

function field(label, value, placeholder, change) {
  const input = node('input','nb-input nb-input-sm');
  input.value = value ?? '';
  input.placeholder = placeholder || '';
  input.oninput = () => change(input.value);
  const wrap = node('label','batch-label',label);
  wrap.append(input);
  return wrap;
}

function moveControls(items, item, name, rerender) {
  const index = items.indexOf(item);
  const wrap = node('div','order-controls');
  for (const direction of [-1,1]) {
    const target = index + direction;
    const button = action(direction < 0 ? '↑' : '↓',()=>{
      items.splice(index,1);
      items.splice(target,0,item);
      rerender();
    });
    button.disabled = !items[target];
    button.setAttribute('aria-label',(direction < 0 ? '上移 ' : '下移 ')+name);
    wrap.append(button);
  }
  return wrap;
}

export function createBatch(getProject, save) {
  let draft, baseline, source, page, controller;
  const catalogs = new WeakMap();
  const designs = new WeakMap();
  const manual = new WeakMap();
  const batch = () => draft?.batch;
  const sources = () => batch()?.sources || [];
  const catalog = () => catalogs.get(source);
  const groups = () => catalog()?.groups || [];
  const groupFor = (s,p) => catalogs.get(s)?.groups.find(g=>g.operations.some(op=>owns(p,op)));
  const title = (p,s=source) => p.title || getProject().pages[p.slug]?.title ||
    groupFor(s,p)?.title || p.slug || '未命名页面';
  const automatic = s => !Array.isArray(s.pages);
  function pages(s) {
    if (!automatic(s)) return s.pages;
    const c = catalogs.get(s);
    if (!c) return [];
    // Match the CLI's slug order for discovery. Explicit pages keep their order.
    return c.groups.flatMap((g,i)=>{
      const existing = c.saved.filter(p => p.group===i);
      if (existing.length) return existing;
      const operations = g.operations.filter(op=>op.selected).map(op=>op.id);
      return operations.length ? [{slug:g.slug,title:g.title,operations}] : [];
    }).sort((a,b)=>a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  }
  const manifestChanged = () => draft && JSON.stringify(batch()) !== baseline;
  const designed = () => sources().flatMap(s=>s.pages || []).filter(p=>designs.has(p));
  function designDraft(p) {
    const entry=designs.get(p);
    if (entry && entry.baseline!==JSON.stringify(getProject().pages[p.slug])) {
      throw new Error(p.slug+' · 项目页面已改变。请先核对单页修改，再放弃这一页的设计草稿并重新打开。');
    }
    return entry?.model;
  }
  const dirty = () => manifestChanged() || !!designed().length;
  const current = () => !$('stage').hidden;
  function status(text = '', error = false) {
    $('status').hidden = !text;
    $('status').textContent = text;
    $('status').classList.toggle('problem',error);
  }
  function ready() {
    const blocked = !draft || !!controller;
    const empty = !sources().length;
    $('stage').setAttribute('aria-busy',String(!!controller));
    $('reload').disabled = !!controller;
    $('input').disabled = $('base').disabled = blocked;
    $('add').disabled = $('menu').disabled = blocked;
    $('all').disabled = blocked || empty || sources().some(s=>!s.input.trim());
    $('save').disabled = blocked || empty || !manifestChanged();
    $('read').disabled = blocked || !source?.input.trim();
    $('new').disabled = blocked || !source || automatic(source);
    $('mode').disabled = blocked || !source;
    $('suggest').disabled = blocked || !groups().length || automatic(source);
    $('search').disabled = blocked || !groups().length;
    if (current()) document.getElementById('review').disabled = blocked || empty;
  }

  function summary() {
    const all = sources().flatMap(s=>pages(s).map(p=>({s,p})));
    const count = all.reduce((n,{p})=>n+p.operations.length,0);
    $('count').textContent = all.length+' 个页面 · '+count+' 项操作';
    if (designed().length) $('count').textContent+=' · '+designed().length+' 份设计草稿';
    $('state').textContent = !draft ? '未载入' : dirty() ? '未保存' : draft.manifestHash ? '已载入' : '新清单';
    $('state').classList.toggle('pending',!!dirty());
    if ($('json').open) $('json').querySelector('pre').textContent = JSON.stringify(batch(),null,2);
    $('nav').replaceChildren();
    if (batch()?.menu) {
      for (const {s,p} of all) {
        if (p.menu === false) continue;
        const button = action('',()=>{
          activate(s,p);
          ($('page').querySelector('select') || $('mode')).focus();
        });
        button.className = 'nav-entry';
        button.append(node('span','',p.menuTitle || title(p,s)),node('code','', '/'+p.slug+'/'));
        button.setAttribute('aria-pressed',String(page===p));
        $('nav').append(button);
      }
    }
    $('nav').hidden = !$('nav').childElementCount;
    $('menu-hint').textContent = !getProject().layout ? '当前布局需手动添加导航链接。' :
      batch()?.menu ? '按来源和页面顺序追加缺失的链接，保留已有菜单。' : '不会添加或删除菜单入口。';
    ready();
  }
  function listSources() {
    $('sources').replaceChildren();
    for (const s of sources()) {
      const name = s.input || '新来源';
      const row = node('div','source-row');
      const button = action('',()=>{
        activate(s);
        $('sources').children[sources().indexOf(s)].firstChild.focus();
      });
      button.className='source-pick';
      button.title=name;
      button.setAttribute('aria-pressed',String(s===source));
      button.append(node('span','',name),node('small','',automatic(s)?'自动':s.pages.length+' 页'));
      row.append(button,moveControls(sources(),s,name,()=>{
        listSources();
        summary();
        $('sources').children[sources().indexOf(s)].firstChild.focus();
      }));
      $('sources').append(row);
    }
  }
  function activate(s, selected) {
    source=s;
    page = s && !automatic(s) ? selected || s.pages[0] : null;
    $('source').hidden = !s;
    $('input').value = s?.input || '';
    $('base').value = s?.base || '';
    $('mode').value = s && automatic(s) ? 'auto' : 'manual';
    $('menu').checked = !!batch()?.menu;
    $('search').value = '';
    render();
  }
  function render() {
    listSources();
    summary();
    operations();
    inspector();
  }

  function pageFor(group) {
    const candidates = source.pages.filter(p=>group.operations.some(op=>owns(p,op)));
    if (page && (!page.operations.length || candidates.includes(page))) return page;
    return candidates[0] || source.pages.find(p=>p.slug===group.slug) || addPage(group.slug);
  }
  function addPage(name) {
    const occupied = new Set(sources().flatMap(s=>pages(s).map(p=>p.slug)));
    let slug=name;
    for (let n=2;occupied.has(slug);n++) slug=name.slice(0,42)+'-'+n;
    const p = {slug,operations:[]};
    source.pages.push(p);
    return p;
  }
  function toggleGroup(group,items,on) {
    if (on) {
      const target=pageFor(group);
      for (const op of items) {
        if (!source.pages.some(p=>owns(p,op))) target.operations.push(op.id);
      }
      page=target;
    } else {
      for (const p of source.pages) {
        p.operations=p.operations.filter(id=>!items.some(op=>matches(id,op)));
      }
    }
  }

  function operations() {
    const box=$('groups');
    box.replaceChildren();
    const doc = catalog();
    $('format').textContent = doc ? doc.format+' · '+doc.groups.length+' 个资源' : '';
    const warnings=doc?.warnings || [];
    $('warnings').hidden = !warnings.length;
    $('warnings').querySelector('summary').textContent='解析提示 · '+warnings.length+' 项';
    $('warnings').querySelector('ul').replaceChildren(...warnings.map(s=>node('li','',s)));
    if (!doc) {
      const empty = node('div','batch-empty');
      empty.append(node('strong','',source?.input?'按需读取接口':'添加接口文档'),
        hint(source?.input ? '读取后可按资源选择操作。查看变更时会重新读取所有来源。' :
          '在来源中填写项目内的 JSON、YAML 路径或文档 URL。'));
      if (source?.input) empty.append(action('读取当前来源',()=>read([source])));
      box.append(empty);
      return;
    }
    const query=$('search').value.trim().toLowerCase();
    const selected=pages(source);
    const auto=automatic(source);
    const used = op=>selected.find(p=>owns(p,op));
    for (const g of doc.groups) {
      const items = g.operations.filter(op=>[g.title,g.slug,op.id,op.label,route(op),kinds[op.kind]].some(s=>s.toLowerCase().includes(query)));
      if (!items.length) continue;
      const resource=node('section','resource');
      const header=node('div','line');
      const count=items.filter(used).length;
      const toggle=check('选择资源 '+g.title,count===items.length,on=>{
        toggleGroup(g,items,on);
        refresh(toggle.firstChild);
      });
      toggle.firstChild.indeterminate=count>0 && count<items.length;
      toggle.firstChild.disabled=auto;
      toggle.append(node('strong','',g.title));
      header.append(toggle,node('span','muted',count+' / '+items.length));
      resource.append(header);
      for (const op of items) {
        const owner=used(op);
        const line=check('选择 '+op.id,!!owner,on=>{
          if (!on) page=owner;
          toggleGroup(g,[op],on);
          refresh(line.firstChild);
        });
        line.firstChild.disabled=auto;
        line.className='batch-operation';
        const info=node('span','op-info');
        info.append(node('code','route',op.path),node('span','muted',op.id===route(op)?op.label:op.id));
        line.title = op.label+' · '+route(op);
        line.append(node('b','method '+op.method,op.method),info,node('span','op-kind',kinds[op.kind]));
        resource.append(line);
      }
      box.append(resource);
    }
    if (!box.childElementCount) box.append(hint(!doc.groups.length?'没有可生成的接口，请检查解析提示。':'没有匹配的接口。'));
    function refresh(input) {
      const index=Array.from(box.querySelectorAll('input')).indexOf(input);
      const scroll=box.scrollTop;
      render();
      box.scrollTop=scroll;
      box.querySelectorAll('input')[index]?.focus({preventScroll:true});
    }
  }

  async function design(p) {
    if (controller) return;
    const task=controller=new AbortController();
    busy(true);
    status('正在读取页面配置…');
    try {
      let {page:model,notes,endpoints}=await post('batch/design',{
        source:{...source,pages:[p]},design:designDraft(p)
      },task.signal);
      if (task.signal.aborted) return;
      status(notes.map(n=>n.message).join('\n'));
      const el=id=>document.getElementById('design-'+id);
      const dialog=el('dialog');
      let view;
      const redraw=()=>{
        view?.destroy();
        view=simulate(model,el('preview'),el('trace'));
      };
      el('name').textContent=model.title+' · /'+p.slug+'/';
      el('title').textContent=model.title;
      const original=JSON.stringify(model);
      let validDesign;
      const history=designHistory(el('undo'),el('redo'),()=>model,draft=>{
        model=draft;
        render();
      });
      function render() {
        validDesign=designPage($('designer'),model,()=>{
          history.changed();
          redraw();
        },null,endpoints);
        redraw();
      }
      render();
      el('cancel').onclick=()=>dialog.close();
      const validation=new AbortController();
      el('done').onclick=async()=>{
        if (!validDesign()) return;
        const snapshot=JSON.stringify(model);
        if (model.dictionaries?.length) {
          el('done').disabled=true;
          try {
            await post('batch/validate',model,validation.signal);
          } catch (error) {
            if (!validation.signal.aborted) validDesign(error.message);
            return;
          } finally {
            el('done').disabled=false;
          }
          if (!dialog.open || validation.signal.aborted || snapshot!==JSON.stringify(model)) return;
        }
        if (snapshot!==original) designs.set(p,{model,baseline:JSON.stringify(getProject().pages[p.slug])});
        dialog.close();
        summary();
        inspector();
        status(designs.has(p)?'页面设计已保留在草稿中。点击「查看变更」一起同步。':'');
      };
      dialog.onclose=()=>{
        validation.abort();
        history.destroy();
        view?.destroy();
        el('preview').replaceChildren();
        $('designer').oninput=null;
        $('designer').replaceChildren();
        dialog.onclose=el('cancel').onclick=el('done').onclick=null;
        $('design')?.focus({preventScroll:true});
      };
      dialog.showModal();
    } catch (e) {
      if (!task.signal.aborted) status(e.message,true);
    } finally {
      if (controller===task) { controller=null; busy(false); }
    }
  }

  function inspector() {
    const box=$('page');
    box.replaceChildren();
    if (!source) return;
    if (automatic(source)) {
      box.append(hint('首次选择列表、详情、新增和编辑。已有页面保留原选择，新增操作需要手动启用。'));
      for (const p of pages(source)) box.append(node('div','source-line',title(p)+' · '+p.operations.length+' 项'));
      return;
    }
    if (!page) {
      box.append(hint('勾选接口会按资源创建页面。也可以先新建页面，再指定操作。'));
      return;
    }
    const p=page;
    const select=node('select','nb-select nb-select-sm');
    select.setAttribute('aria-label','当前页面');
    const option = item => title(item)+' · '+item.operations.length+' 项';
    for (const [i,item] of source.pages.entries()) select.add(new Option(option(item),String(i)));
    select.selectedIndex=source.pages.indexOf(p);
    select.onchange=()=>{
      page=source.pages[select.selectedIndex];
      inspector();
      summary();
      box.querySelector('select').focus();
    };
    const row=node('div','line');
    const order=()=>moveControls(source.pages,p,'页面 '+title(p),()=>{
      inspector();
      summary();
      box.querySelector('select').focus();
    });
    row.append(select,order());
    box.append(row);
    const designButton=action(designs.has(p)?'继续设计页面':'设计页面',()=>design(p));
    designButton.id='batch-design';
    designButton.className='nb-button nb-button-sm nb-button-outline';
    designButton.disabled=!p.operations.length || !source.input;
    box.append(designButton);
    if (designs.has(p)) box.append(action('放弃此页设计草稿',()=>{
      designs.delete(p);
      summary();
      inspector();
      status('已放弃设计草稿。项目中的配置未改变。');
      $('design').focus();
    }));
    const group=groupFor(source,p);
    const old=getProject().pages[p.slug];
    const input=(key,label,placeholder,optional=true)=>field(label,p[key],placeholder,value=>{
      if (optional && value==='') delete p[key];
      else p[key]=value;
      select.selectedOptions[0].text=option(p);
      if (key==='title' || key==='slug') row.lastChild.replaceWith(order());
      summary();
    });
    box.append(input('title','页面标题',old?.title || group?.title || '沿用资源名称'),input('slug','页面标识','小写字母、数字、短横线',false));
    if (batch().menu) {
      const include=check('新增菜单入口',p.menu!==false,on=>{
        if (on) delete p.menu;
        else p.menu=false;
        inspector();
        summary();
        box.querySelector('[type=checkbox]').focus();
      });
      include.append('新增菜单入口');
      box.append(include);
      if (p.menu!==false) box.append(input('menuTitle','菜单名称',p.title || old?.title || group?.title || '沿用页面标题'));
    }
    const advanced=node('details','mapping-grid');
    advanced.append(node('summary','','列表与分页映射'));
    const grid=node('div','grid');
    for (const [key,label] of Object.entries({rowKey:'行键',rows:'列表路径',total:'总数路径',pageKey:'页码参数',sizeKey:'每页条数参数',paging:'分页模式（zero / offset / cursor）',hasMore:'是否还有数据路径',nextCursor:'下一页游标路径',previousCursor:'上一页游标路径'})) {
      grid.append(input(key,label,old?.[key] || group?.[key] || '自动推断',false));
    }
    advanced.append(grid,hint('留空会写入空路径。重置后使用项目设置或文档推断值。'),action('重置映射',()=>{
      for (const key of ['rowKey','rows','total','pageKey','sizeKey','paging','hasMore','nextCursor','previousCursor']) delete p[key];
      inspector(); summary();
      box.querySelector('details summary').focus();
    }));
    box.append(advanced);
    const chosen=node('div','chosen');
    chosen.append(node('strong','','已选接口 · '+p.operations.length));
    if (!p.operations.length) chosen.append(node('p','warning','请添加操作，或移除此空页面。'));
    for (const [i,id] of p.operations.entries()) {
      const item=node('div','line');
      const missing=catalog() && !groups().some(g=>g.operations.some(op=>matches(id,op)));
      item.append(node('code',missing?'problem':'',id+(missing?' · 未匹配':'')));
      const remove=action('×',()=>{
        p.operations.splice(i,1);
        render();
        const buttons=box.querySelectorAll('.chosen button');
        (buttons[Math.min(i,buttons.length-1)] || box.querySelector('select')).focus();
      });
      remove.setAttribute('aria-label','移除接口 '+id);
      item.append(remove);
      chosen.append(item);
    }
    const form=node('form','line');
    const selector=node('input','nb-input nb-input-sm');
    selector.setAttribute('aria-label','操作选择器');
    selector.placeholder='operationId 或 GET /path';
    selector.required=true;
    const add=node('button','text','添加');
    form.append(selector,add);
    form.onsubmit=e=>{
      e.preventDefault();
      const id=selector.value.trim();
      if (!id || p.operations.includes(id)) return;
      p.operations.push(id);
      render();
      box.querySelector('form input').focus();
    };
    const remove=action('移除页面配置',()=>{
      source.pages.splice(source.pages.indexOf(p),1);
      activate(source);
      $('new').focus();
      status('已从草稿移除页面，现有文件和菜单将保留。');
    });
    remove.classList.add('remove-page');
    box.append(chosen,form,remove);
  }

  function busy(value) {
    for (const el of [$('source'),$('sources'),$('nav'),$('page'),$('groups')]) el.inert=value;
    ready();
  }
  async function load() {
    controller?.abort();
    const task=controller=new AbortController();
    busy(true);
    status('正在读取清单…');
    try {
      const loaded=await post('batch',{},task.signal);
      if (task.signal.aborted) return;
      draft=loaded;
      if (!draft.manifestHash) sources().push({input:'',pages:[]});
      baseline=JSON.stringify(batch());
      activate(sources()[0]);
      status();
    } catch (e) {
      if (!task.signal.aborted) status(e.message,true);
    } finally {
      if (controller===task) { controller=null; busy(false); }
    }
  }
  async function read(list) {
    if (controller) return;
    const task=controller=new AbortController();
    busy(true);
    const errors=[];
    try {
      for (const [index,s] of list.entries()) {
        status('正在读取接口 '+(index+1)+' / '+list.length+' · '+s.input);
        try {
          const doc=await post('batch/source',s,task.signal);
          if (task.signal.aborted) return;
          catalogs.set(s,doc);
        } catch (e) {
          if (task.signal.aborted) return;
          catalogs.delete(s);
          errors.push((s.input || '新来源')+' · '+e.message);
        }
      }
      status(errors.join('\n'),errors.length>0);
      render();
    } finally {
      if (controller===task) { controller=null; busy(false); }
    }
  }

  $('reload').onclick=()=>{
    if (!dirty() || window.confirm('重新载入将放弃尚未保存的清单和页面设计。继续吗？')) load();
  };
  $('add').onclick=()=>{
    const s={input:'',pages:[]};
    sources().push(s);
    activate(s);
    $('input').focus();
  };
  $('remove').onclick=()=>{
    sources().splice(sources().indexOf(source),1);
    activate(sources()[0]);
    $('add').focus();
    status('已从草稿移除来源，现有文件和菜单将保留。');
  };
  $('input').oninput=()=>{
    source.input=$('input').value.trim();
    catalogs.delete(source);
    $('search').value='';
    render();
    status();
  };
  $('base').oninput=()=>{
    if ($('base').value.trim()) source.base=$('base').value.trim();
    else delete source.base;
    summary();
  };
  $('source').onsubmit=e=>{ e.preventDefault(); read([source]); };
  $('all').onclick=()=>read(sources());
  $('save').onclick=save;
  $('menu').onchange=()=>{
    batch().menu=$('menu').checked;
    summary();
    inspector();
  };
  $('mode').onchange=()=>{
    if ($('mode').value==='auto') {
      manual.set(source,source.pages);
      delete source.pages;
    } else {
      const selection=manual.get(source);
      source.pages=selection?.length ? selection : pages(source).map(({operations,slug})=>({slug,operations:[...operations]}));
    }
    activate(source);
  };
  $('search').oninput=operations;
  $('suggest').title='按资源选择列表、详情、新增和编辑，保留已选接口';
  $('suggest').onclick=()=>{
    for (const group of groups()) {
      const selected=group.operations.filter(op=>op.selected);
      if (selected.length) toggleGroup(group,selected,true);
    }
    render();
  };
  $('new').onclick=()=>{
    page=addPage('new-page');
    render();
    $('page').querySelector('input').focus();
  };
  $('json').ontoggle=summary;
  const stop=()=>{
    if (controller) status();
    controller?.abort();
    controller=null;
    busy(false);
  };
  return {
    enter() { if (!draft) load(); else ready(); },
    stop,
    ready,
    async review(configOnly) {
      for (const [i,s] of sources().entries()) {
        if (!s.input.trim()) throw new Error('请填写第 '+(i+1)+' 个来源的文档路径或 URL。');
        if (automatic(s)) continue;
        if (!s.pages.length) throw new Error(s.input+' · 请选择页面操作，或改用自动发现。');
        for (const p of s.pages) {
          if (!p.slug.trim() || !p.operations.length) throw new Error(s.input+' · 请为每个页面填写标识并至少选择一个操作。');
        }
      }
      const edits=configOnly ? [] : designed().map(p=>({...designDraft(p),slug:p.slug}));
      return post('batch/plan',{...draft,configOnly,designs:edits});
    },
    updateCatalogs(plan) {
      // Preview already read these documents. Reflect new routes without
      // another network request or changing any selector in the draft.
      sources().forEach((s,i)=>catalogs.set(s,plan.catalogs[i]));
      render();
    },
    async applied(configOnly) {
      const currentDraft=await post('batch');
      const snapshot=JSON.stringify(currentDraft.batch);
      if (snapshot!==JSON.stringify(batch())) {
        status('清单已被其他编辑器更新，请重新载入。',true);
        return;
      }
      draft.manifestHash=currentDraft.manifestHash;
      draft.revision=currentDraft.revision;
      baseline=snapshot;
      if (!configOnly) for (const p of designed()) designs.delete(p);
      status(designed().length?'仅已保存清单。页面设计仍在草稿中，请查看变更并应用同步。':'');
      render();
    },
    projectChanged() {
      if (draft) draft.revision=getProject().revision;
    }
  };
}
