import { action, check, choose, labelled, node, post } from './controls.js';
import { designPage, designHistory } from './designer.js';
import { createBatch } from './batch.js';
import { selection } from './contract.js';
import { defaults, themeEditor } from './theme.js';
import { preview, destroyPreview } from './preview.js';

const $ = id => document.getElementById(id);
const batch = createBatch(()=>project,()=>review(true));
const batching = () => !$('batch-stage').hidden;
let project, page, theme, sample, selected, plan, untouched;
let loading = 0, importing, sourceLink, editingSlug, updates = [], linked = [];
let stalePage = false, apiHistory;
let endpoints = [];

function message(text, problem = false) {
  $('status').hidden = !text;
  $('status').textContent = text;
  $('status').classList.toggle('problem',problem);
}
function textField(model, key, label, change = edited) {
  const el = node('input','nb-input nb-input-sm');
  el.setAttribute('aria-label',label);
  el.value = model[key] ?? '';
  el.oninput = () => { model[key] = el.value; change(); };
  return el;
}
function selectedPage() {
  return selection(page,page.operations.filter(op => selected.has(op)).map(op => op.id));
}
function redraw() {
  preview(selectedPage());
}
function edited() {
  untouched = false;
  $('include-page').checked = true;
  apiHistory.changed();
  redraw();
  ready();
}
function ready() {
  if (batching()) return batch.ready();
  const local = $('scope').value === 'page';
  $('attach').parentElement.hidden = local;
  $('local-note').hidden = !local;
  if (local && $('include-theme').checked) $('include-page').checked = true;
  $('review').disabled = !!importing || !$('include-page').checked && !$('include-theme').checked;
  $('menu').disabled = !project.layout || !$('include-page').checked;
  $('attach').disabled = !$('include-theme').checked;
}
function renderDesigner() {
  designPage($('designer'),page,edited,selected,endpoints);
}

function display(model, enabled, chosen) {
  stalePage = false;
  page = model;
  selected = chosen;
  $('source').title = $('source').textContent = page.source;
  $('sync').hidden = sample;
  $('sync').textContent = sourceLink ? '同步更新' : '重新选文件同步';
  $('mode').textContent = sample ? '示例数据' : '模拟数据';
  $('include-page').checked = enabled;
  $('scope').value = page.theme ? 'page' : 'project';
  renderTheme();
  $('menu').checked = !!project.layout && !Object.hasOwn(project.pages,page.slug);
  $('designer').replaceChildren();
  $('mapping').replaceChildren();
  apiHistory?.destroy();
  apiHistory=designHistory($('api-undo'),$('api-redo'),
    ()=>({page,selected,untouched,include:$('include-page').checked}),draft=>{
      // Page and selection must be cloned together to retain object identity.
      // A page theme has a separate history and stays attached to its editor.
      if (page.theme) draft.page.theme=page.theme;
      else delete draft.page.theme;
      ({page,selected,untouched}=draft);
      $('include-page').checked=draft.include;
      renderMapping();
    });
  renderMapping();
}
function renderMapping() {
  const info = node('details','');
  info.open=!!$('mapping').querySelector('details[open]');
  const grid = node('div','grid');
  const list = page.operations.some(op => op.kind === 'list');
  const describe = () => [page.title || '页面',page.rows || '根数组',page.total].filter(Boolean).join(' · ');
  const summary = node('summary','',describe());
  for (const [key,label] of Object.entries({ title:'页面标题',slug:'页面标识',base:'API 基址',
    ...(list && { rowKey:'行键',rows:'列表路径',total:'总数路径',pageKey:'页码参数',sizeKey:'每页条数参数',hasMore:'是否还有数据路径' }) })) {
    const input = textField(page,key,label,() => { summary.textContent = describe(); edited(); });
    if (['rowKey','pageKey','sizeKey'].includes(key)) input.onchange = renderDesigner;
    if (key === 'base') input.placeholder = '同源，如 /api';
    grid.append(labelled(label,input));
  }
  if (list) {
    const mode = choose('分页模式',{'':'页码从 1 开始或本地分页',zero:'页码从 0 开始',offset:'偏移量',cursor:'游标'},page.paging || '',v=>{
      page.paging=v;
      if (v!=='cursor') {
        delete page.nextCursor;
        delete page.previousCursor;
        for (const field of paths.querySelectorAll('input')) field.value='';
      }
      paths.hidden=v!=='cursor';
      edited();
    });
    const paths=node('div','grid');
    for (const [key,label] of [['nextCursor','下一页游标路径'],['previousCursor','上一页游标路径']]) {
      paths.append(labelled(label,textField(page,key,label)));
    }
    paths.hidden=page.paging!=='cursor';
    grid.append(labelled('分页模式',mode),paths);
  }
  info.append(summary,grid);
  $('mapping').replaceChildren(info);
  renderDesigner();
  ready();
  redraw();
}

function showUpdates(entries = [], related = []) {
  updates = entries;
  linked = [];
  $('updates').hidden = !entries.length;
  $('updates').querySelector('summary').textContent = '接口变化 · ' + entries.length + ' 项';
  $('updates').querySelector('ul').replaceChildren(...entries.map(line => node('li','',line)));
  $('updates').open = entries.length > 0;
  $('linked').hidden = !related.length;
  $('linked').replaceChildren(node('strong','','同时更新关联页面'));
  for (const { draft, label, notes } of related) {
    const toggle = check(label,false,enabled => {
      linked = linked.filter(item => item.draft !== draft);
      if (enabled) linked.push({draft,notes});
    });
    toggle.append(label);
    toggle.firstChild.disabled = !draft;
    const details = node('details','');
    details.append(node('summary','',draft ? notes.length + ' 项变化' : '需单独核对'),notes.join('\n'));
    $('linked').append(toggle,details);
  }
}

function relatedPages(current, matches) {
  if (!current.sourceUrl) return [];
  const related = [];
  for (const [old,match] of matches) {
    if (old.slug === current.slug || old.sourceUrl !== current.sourceUrl || old.digest === current.digest) continue;
    const label = old.title + ' · ' + old.slug;
    if (!match.review?.enabled.length) {
      related.push({label, notes:[match.error || '没有可同步的已选操作']});
    } else {
      const notes = match.review.changes;
      related.push({label, draft:selection(match.page,match.review.enabled), notes:notes.length ? notes : ['仅更新文档摘要']});
    }
  }
  return related;
}

function urlForm(open) {
  $('url-form').hidden = !open;
  $('from-url').setAttribute('aria-expanded',String(open));
  $('sync-url').parentElement.hidden = !editingSlug;
  $('sync-url').checked = false;
  if (open) $('doc-url').focus();
}

function busy(value) {
  $('read-url').disabled = $('sync').disabled = value;
  $('api').setAttribute('aria-busy',String(value));
  if (value) $('review').disabled = true;
  else if (page) ready();
}

async function readDocument({file,url,example = false,initial = false,sync = false}) {
  const ticket = ++loading;
  importing?.abort();
  const controller = new AbortController();
  importing = controller;
  busy(true);
  $('warnings').textContent = '';
  $('import-status').textContent = url ? '正在从 URL 读取文档…' : '正在解析接口文档…';
  try {
    if (file?.size > 4*1024*1024) throw new Error('接口文档不能超过 4 MiB');
    let remote;
    if (url) {
      try { remote = new URL(url); } catch { throw new Error('请输入有效的 HTTP 或 HTTPS 文档地址'); }
      if (!['https:','http:'].includes(remote.protocol) || remote.username || remote.password || url.includes('#'))
        throw new Error('仅支持 HTTP 或 HTTPS 文档地址，请去掉用户名、密码和片段');
    }
    if (example) file = await (await fetch('./example.json',{signal:controller.signal})).blob();
    const {groups,warnings,format,digest,endpoints:lists} = await post('document',remote ? {url:remote.href} : file,controller.signal);
    if (ticket !== loading) return;
    if (!groups.length) throw new Error(['没有可生成的接口', ...warnings.slice(0,15)].join('\n'));
    const source = remote ? remote.host + remote.pathname : example ? 'team.json' : file.name;
    const temporary = remote?.href.includes('?');
    if (temporary) warnings.unshift('带有查询参数，文档 URL 不会写入项目。下次请重新输入。');
    for (const model of groups) {
      Object.assign(model,{source,digest});
      if (remote && !temporary) model.sourceUrl = remote.href;
    }
    const previous = sync ? selectedPage() : null;
    const eligible = Object.values(project.pages).filter(old => !example && (old.sourceUrl
      ? old.sourceUrl === groups[0].sourceUrl : !remote && old.source === source));
    const originals = previous ? [previous,...eligible] : eligible;
    const results = originals.length ? await post('reconcile',{groups,previous:originals},controller.signal) : [];
    if (ticket !== loading) return;
    const matches = new Map(eligible.map((old,i) => [old,results[i + (previous ? 1 : 0)]]));
    if (previous && results[0].error) throw new Error(results[0].error);
    const target = previous ? groups[results[0].index] : groups[0];
    function selectGroup(group, current) {
      const saved = Object.hasOwn(project.pages,group.slug) && project.pages[group.slug];
      const match = current ? results[0] : matches.get(saved);
      const old = current || (groups[match?.index] === group ? saved : null);
      const model = structuredClone(old ? match.page : group);
      if (old && !remote && !old.sourceUrl && old.source.endsWith('/' + source)) model.source = old.source;
      const changes = old ? match.review.changes : [];
      const selected = new Set(model.operations.filter(op => old ? match.review.enabled.includes(op.id) : op.kind !== 'delete'));
      const same = old && old.digest === digest;
      const notes = warnings.slice(0,50);
      if (!old && saved) notes.unshift('页面标识已被占用，请更改标识或在项目页面中同步。');
      if (current && !selected.size) throw new Error('没有匹配的操作，请重新导入后选择。');
      sourceLink = remote?.href;
      endpoints=lists;
      sample = example;
      untouched = initial;
      if (!current) editingSlug = old?.slug;
      $('saved').value = editingSlug || '';
      $('warnings').textContent = notes.join('\n');
      $('import-status').textContent = same ? format + ' · 文档未变化' : old ?
        format + ' · 已载入新版，审阅后写入' : format + ' · ' + groups.length + ' 个资源';
      showUpdates(same ? [] : changes,relatedPages(model,matches));
      display(model,true,selected);
    }
    selectGroup(target,previous);
    $('group').replaceChildren(...groups.map((g,i) => new Option(g.title + ' · ' + g.operations[0].path,String(i))));
    $('group').value = String(groups.indexOf(target));
    $('group-label').hidden = groups.length === 1;
    $('group').onchange = () => selectGroup(groups[Number($('group').value)]);
    $('doc-url').value = temporary ? '' : remote?.href || '';
    urlForm(false);
    message(project.error,!!project.error);
  } catch (error) {
    if (ticket !== loading) return;
    $('import-status').textContent = '';
    $('warnings').textContent = (sync ? '同步失败' : '导入失败') + '，保留原草稿\n' + error.message;
  } finally {
    if (ticket === loading) { importing = null; busy(false); }
  }
}

function saved() {
  const slug = $('saved').value;
  if (!slug) return;
  ++loading;
  importing?.abort();
  importing = null;
  busy(false);
  sample = false;
  untouched = false;
  $('warnings').textContent = '';
  $('import-status').textContent = '';
  $('group-label').hidden = true;
  const old = structuredClone(project.pages[slug]);
  if (old.digest!==page?.digest) endpoints=[];
  editingSlug = slug;
  sourceLink = old.sourceUrl;
  $('doc-url').value = sourceLink || '';
  urlForm(false);
  showUpdates();
  display(old,true,new Set(old.operations));
}
function loadPages() {
  const pages = Object.values(project.pages);
  $('saved-label').hidden = !pages.length;
  $('saved').replaceChildren(new Option('选择已生成页面',''),...pages.map(p => new Option(p.title + ' · ' + p.slug,p.slug)));
  $('app').href = project.url;
  $('project').textContent = project.name;
  $('build').textContent = project.error ? '构建失败' : 'DEV';
  $('layout').textContent = project.layout ? '共享布局 · ' + project.layout : '独立页面 · 请手动接入导航';
}
// Query live output separately so browsing cannot discard an unsaved design.
const catalog = $('catalog');
const query = $('catalog-query');
const results = $('catalog-results');
const total = $('catalog-total');
const issue = $('catalog-error');
let browsing;
$('close-catalog').onclick = () => catalog.close();
catalog.onclose = () => {
  if (catalog.open) return;
  browsing?.abort();
  query.oninput = null;
  results.replaceChildren();
};
$('browse-pages').onclick = async () => {
  browsing?.abort();
  browsing = new AbortController();
  const {signal} = browsing;
  query.value = '';
  issue.hidden = true;
  total.textContent = '正在读取页面…';
  $('browse-pages').focus();
  catalog.showModal();
  try {
    const state = await post('state',{},signal);
    if (signal.aborted || !catalog.open) return;
    if (state.error) {
      issue.textContent = '构建失败，保留上次成功的预览。'+state.error;
      issue.hidden = false;
    }
    const titles = new Map();
    for (const p of Object.values(state.pages)) titles.set(p.slug+'/index.html','接口页面 · '+p.title);
    for (const p of Object.values(state.documents)) titles.set(p.slug+'.html','静态编辑器 · '+p.title);
    const rows = state.routes.map(({entry,html,render,scriptFree})=>{
      const path = html.split('/').map(encodeURIComponent).join('/');
      const link = node('a','nb-link',titles.get(html) || html);
      link.href = new URL('./'+path,state.url).href;
      link.target = '_blank';
      link.rel = 'noopener';
      const mode = render==='ssr' ? 'SSR 预览' : (render || 'html').toUpperCase();
      const item = node('li','');
      item.append(link,node('span','nb-badge',mode+(scriptFree?' · 零 JS':'')),
        node('code','',state.src+'/'+entry+' → '+decodeURI(link.pathname)));
      if (!Object.hasOwn(state.documents,html.replace(/\.html$/,''))) {
        const button=action('编辑源码',async()=>{
          button.disabled=true;
          try {
            const {openSource}=await import('./source.js');
            const draft=await post('source',{entry},signal);
            if (!signal.aborted && catalog.open) openSource(entry,draft,change=>review(false,null,change));
          } catch(error) {
            if (!signal.aborted) { issue.textContent=error.message; issue.hidden=false; }
          } finally { button.disabled=false; }
        });
        item.insertBefore(button,item.lastChild);
      }
      return item;
    });
    query.oninput = () => {
      const term = query.value.trim().toLowerCase();
      const matches = rows.filter(row=>row.textContent.toLowerCase().includes(term));
      total.textContent = '显示 '+matches.length+' / '+rows.length+' 页 · 在新标签页预览';
      results.replaceChildren(...matches);
    };
    query.oninput();
  } catch (err) {
    if (!signal.aborted) total.textContent = err.message;
  }
};

function showChange({ file, kind, before, after }) {
  const block = node('details','');
  const names = { create:'新增',starter:'首次创建',patch:'接入',update:'更新',settings:'配置',conflict:'手改冲突' };
  block.append(node('summary',kind === 'conflict' ? 'problem' : '',names[kind] + '   ' + file));
  block.ontoggle = () => {
    if (!block.open || block.childElementCount > 1) return;
    const previous = (before || '').split('\n');
    const next = after.split('\n');
    let start = 0, end = 0;
    while (start < previous.length && previous[start] === next[start]) start++;
    while (end < Math.min(previous.length,next.length)-start && previous.at(-1-end) === next.at(-1-end)) end++;
    const lines = (data, sign, cls) => {
      const range = data.slice(start,data.length-end);
      if (range.length) block.append(node('pre',cls,range.map(line => sign + ' ' + line).join('\n')));
    };
    if (before) lines(previous,'−','removed');
    lines(next,'+','added');
  };
  return block;
}
function showBatchChanges(result) {
  const pages=result.pages.filter(p=>p.selected);
  const notes=pages.map(p=>{
    const count=p.operations.filter(o=>o.selected).length;
    return [p.title+' · /'+p.slug+'/ · '+count+' 项操作',...p.changes.map(s=>'  '+s)].join('\n');
  });
  const warnings=result.diagnostics.map(item=>item.message);
  const heading=node('details','batch-notes');
  heading.open=pages.some(p=>p.changes.length) || warnings.length>0;
  heading.append(node('summary','','页面与接口 · '+pages.length+' 个页面'+(warnings.length?' · '+warnings.length+' 条提示':'')),
    node('div','',[...notes,...warnings].join('\n')));
  $('changes').append(heading);
}
function allowApply() {
  $('apply').disabled = !plan || !plan.changes.length || plan.changes.some(c=>c.kind==='conflict') ||
    (plan.requiresConfirmation && !$('confirm-batch').checked);
}
async function review(configOnly = false, documentDraft = null, source = null) {
  const isBatch = !source && !documentDraft && batching();
  const ticket = ++loading;
  plan=null;
  $('heading').textContent = isBatch ? configOnly ? '保存清单' : '批量同步预览' : '查看变更';
  $('apply').textContent = isBatch ? configOnly ? '保存清单' : '应用并同步' : '应用到项目';
  $('confirm-behavior').hidden=true;
  $('confirm-batch').checked=false;
  $('changes').replaceChildren();
  $('summary').textContent = '正在检查候选项目…';
  $('apply').disabled = true;
  $(source ? 'source-review' : documentDraft ? 'page-review' : configOnly ? 'batch-save' : 'review').focus({preventScroll:true});
  $('diff').showModal();
  try {
    if (source) {
      const result=await post('source/plan',source);
      if (ticket!==loading || !$('diff').open) return;
      plan=result;
      plan.source=true;
      $('summary').textContent=plan.changes.length ? '仅修改当前页面。请核对源码差异，确认后写入。' : '源码未改变，不写入文件。';
      for (const change of plan.changes) {
        const block=showChange(change);
        block.open=true;
        $('changes').append(block);
      }
      allowApply();
      return;
    }
    if (isBatch) {
      const result=await batch.review(configOnly);
      if (ticket!==loading || !$('diff').open) return;
      plan=result;
      batch.updateCatalogs(result);
      $('summary').textContent=[
        result.configOnly ? '仅保存 netbaui.openapi.json，不更改页面或菜单。' : '将清单、页面、菜单和请求逻辑一起同步。',
        plan.changes.length ? plan.changes.length+' 个文件有变更' : '项目已是最新，没有文件变更',
        plan.changes.some(c=>c.kind==='conflict') ? '检测到手工修改，请先手动合并。此次不会写入。' : '',
        ...plan.notes
      ].filter(Boolean).join('\n');
      showBatchChanges(plan);
      $('changes').append(...plan.changes.map(showChange));
      $('confirm-behavior').hidden=!plan.requiresConfirmation;
      allowApply();
      return;
    }
    const local = $('scope').value === 'page';
    const draft = !documentDraft && $('include-page').checked ? selectedPage() : null;
    if (draft && stalePage && draft.slug===editingSlug) {
      throw new Error('批量同步已更新此页面，单页草稿已保留。请重新选择项目页面或同步当前草稿后再查看变更。');
    }
    if (draft && draft.slug !== editingSlug && Object.hasOwn(project.pages,draft.slug)) {
      throw new Error('页面标识已被占用，请更改标识或在项目页面中同步。');
    }
    if (draft && local && !$('include-theme').checked) draft.theme = project.pages[page.slug]?.theme;
    const change = documentDraft ? {revision:project.revision, document:documentDraft, menu:false, attach:false} :
      { revision:project.revision, page:draft, linked:draft ? linked.map(item => item.draft) : [],
      theme:$('include-theme').checked && !local ? theme : null, menu:$('menu').checked, attach:$('attach').checked };
    const result = await post('plan',change);
    if (ticket !== loading || !$('diff').open) return;
    plan = result;
    plan.document = documentDraft;
    const conflict = plan.changes.some(c => c.kind === 'conflict');
    $('summary').textContent = [
      plan.changes.length ? plan.changes.length + ' 个文件有变更' : '项目已是最新，没有文件变更',
      conflict ? '检测到手工修改，请先手动合并。此次不会写入。' : '',
      ...(draft ? updates : []), ...(draft ? linked.flatMap(({draft,notes}) => [draft.title,...notes]) : []),
      ...plan.notes, ...plan.preserved.map(file => '保留   ' + file)
    ].filter(Boolean).join('\n');
    $('changes').replaceChildren(...plan.changes.map(showChange));
    $('apply').disabled = conflict || !plan.changes.length;
  } catch (err) {
    if (ticket!==loading || !$('diff').open) return;
    $('summary').textContent=err.message;
    const issue=err.diagnostic;
    if (source && issue?.file===source.entry && issue.line>0) {
      $('changes').append(action('定位到第 '+issue.line+' 行',()=>{
        $('diff').close();
        const code=$('source-code');
        let start=0;
        for (let i=1;i<issue.line;i++) {
          const next=code.value.indexOf('\n',start);
          if (next<0) break;
          start=next+1;
        }
        const end=code.value.indexOf('\n',start);
        code.focus();
        code.setSelectionRange(start,end<0 ? code.value.length : end);
      }));
    }
  }
}
async function apply() {
  $('apply').disabled = true;
  $('summary').textContent = plan.pages ? '正在复核接口文档与项目文件…' : '正在写入并构建项目…';
  $('confirm-batch').disabled=true;
  $('diff').oncancel = event => event.preventDefault();
  for (const b of document.querySelectorAll('.close')) b.disabled = true;
  try {
    const previous = project.pages[editingSlug];
    const cleanPage = previous && JSON.stringify(previous) === JSON.stringify(selectedPage());
    await post('apply',{ id:plan.id, confirmed:$('confirm-batch').checked });
    const updated = await post('state');
    project = updated;
    loadPages();
    if (plan.pages) {
      await batch.applied(plan.configOnly);
      if (!plan.configOnly && (untouched || cleanPage)) {
        if (editingSlug) $('saved').value=editingSlug;
        else $('saved').selectedIndex=1;
        saved();
      } else if (previous && JSON.stringify(previous)!==JSON.stringify(project.pages[editingSlug])) {
        stalePage = true;
      }
      $('diff').close();
      if (plan.configOnly) $('review').focus({preventScroll:true});
      message(plan.configOnly ? '已保存 netbaui.openapi.json。' : '已同步到项目，构建成功。');
      return;
    }
    batch.projectChanged();
    $('diff').close();
    if (plan.source) {
      $('source-editor').close('saved');
      catalog.close();
      message('已更新手写页面，构建成功。');
      return;
    }
    if (plan.document) {
      $('pages-editor').close();
      message('已生成静态页面，构建成功。');
      const link = node('a','nb-link','打开 ' + plan.document.title + ' ↗');
      link.href = project.url + plan.document.slug + '.html';
      link.target = '_blank';
      link.rel = 'noopener';
      $('status').append(link);
      return;
    }
    message('已写入项目，构建成功。');
    if ($('include-page').checked) {
      apiHistory.clear();
      showUpdates();
      $('import-status').textContent = '已同步到项目';
      $('saved').value = editingSlug = page.slug;
      const link = node('a','nb-link','打开 ' + page.title + ' ↗');
      link.target = '_blank';
      link.rel = 'noopener';
      link.href = project.url + page.slug + '/index.html';
      $('status').append(link);
    }
  } catch (err) {
    plan=null;
    $('confirm-behavior').hidden=true;
    $('summary').textContent = err.message;
  }
  finally {
    $('diff').oncancel = null;
    $('confirm-batch').disabled=false;
    for (const b of document.querySelectorAll('.close')) b.disabled = false;
  }
}

function renderTheme() {
  const local = $('scope').value === 'page';
  if (local && !page.theme) page.theme = structuredClone(theme);
  themeEditor(local ? page.theme : theme,() => { $('include-theme').checked = true; ready(); });
}
async function start() {
  project = await post('state');
  $('edit-pages').disabled = false;
  $('edit-pages').onclick = async () => {
    const { openPages } = await import('./pages.js');
    openPages(project, draft => review(false, draft));
  };
  loadPages();
  theme = structuredClone(project.theme) || defaults();
  $('scope').onchange = () => {
    if ($('scope').value === 'project') delete page.theme;
    renderTheme();
    $('include-theme').checked = true;
    ready();
  };
  const tabs = ['theme','api','batch'];
  for (const name of tabs) $(name + '-tab').onclick = () => {
    for (const tab of tabs) {
      $(tab).hidden = tab !== name;
      $(tab + '-tab').setAttribute('aria-pressed',String(tab === name));
    }
    document.querySelector('.scroll').scrollTop = 0;
    $('batch-stage').hidden = name!=='batch';
    $('single-stage').hidden = name==='batch';
    if (batching()) {
      if (importing && page) {
        ++loading;
        importing.abort();
        importing=null;
        busy(false);
        $('import-status').textContent='';
      }
      batch.enter();
      return;
    }
    batch.stop();
    ready();
    document.querySelector('.specimen').hidden = name !== 'theme';
    if (untouched && sample) {
      $('include-page').checked = name === 'api' && !$('include-theme').checked;
      ready();
    }
  };
  for (const name of ['wide','narrow']) $(name).onclick = () => {
    $('screen').classList.toggle('mobile',name === 'narrow');
    for (const size of ['wide','narrow']) $(size).setAttribute('aria-pressed',String(size === name));
  };
  let syncingFile = false;
  $('import').onclick = () => { syncingFile = false; $('file').click(); };
  $('file').onchange = () => {
    if ($('file').files.length) readDocument({file:$('file').files[0],sync:syncingFile});
    $('file').value = '';
    syncingFile = false;
  };
  $('file').oncancel = () => { syncingFile = false; };
  $('from-url').onclick = () => urlForm($('url-form').hidden);
  $('url-form').onsubmit = event => {
    event.preventDefault();
    readDocument({url:$('doc-url').value.trim(),sync:$('sync-url').checked});
  };
  $('sync').onclick = () => {
    if (sourceLink) readDocument({url:sourceLink,sync:true});
    else { syncingFile = true; $('file').click(); }
  };
  $('sample').onclick = () => readDocument({example:true});
  $('saved').onchange = saved;
  $('include-page').onchange = () => {
    untouched = false;
    if ($('scope').value === 'page' && !$('include-page').checked) $('include-theme').checked = false;
    apiHistory.changed();
    ready();
  };
  $('include-theme').onchange = ready;
  $('empty').onchange = redraw;
  $('restart').onclick = () => { $('empty').checked = $('fail').checked = false; redraw(); };
  $('review').onclick = ()=>review();
  $('confirm-batch').onchange=allowApply;
  $('apply').onclick = apply;
  for (const b of document.querySelectorAll('.close')) b.onclick = () => $('diff').close();
  if (Object.keys(project.pages).length) { $('saved').selectedIndex = 1; saved(); }
  else await readDocument({example:true,initial:true});
  // Until the first draft is available a tab click can precede the
  // handlers, or an edit can be replaced by the initial example response.
  const main=document.querySelector('main');
  main.inert=false;
  main.removeAttribute('aria-busy');
  if (project.error) message(project.error,true);
  if (location.hash==='#batch') $('batch-tab').click();
}
window.addEventListener('pagehide',event => { if (!event.persisted) { importing?.abort(); batch.stop(); destroyPreview(); } });
start().catch(e => message(e.message,true));
