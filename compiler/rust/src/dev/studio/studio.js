import { selection } from './contract.js';
import { defaults, themeEditor } from './theme.js';
import { preview, destroyPreview } from './preview.js';

const $ = id => document.getElementById(id);
const token = document.querySelector('[name="studio-token"]').content;
const kinds = { list:'列表', detail:'详情', edit:'编辑', delete:'删除', create:'新增', action:'自定义操作' };
let project, page, theme, sample, selected, plan, untouched;
let loading = 0, importing, sourceLink, editingSlug, updates = [], linked = [];

async function post(path, payload = {}, signal) {
  const file = payload instanceof Blob;
  const response = await fetch('/' + path, {
    method:'POST', signal, headers:{ 'Content-Type':file ? 'application/octet-stream' : 'application/json', 'X-Netba-Studio':token },
    body:file ? payload : JSON.stringify(payload)
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(response.status === 413 ? file ? '接口文档不能超过 4 MiB' : '配置超过 1 MiB，请减少操作或列' : 'Studio 会话已结束，请重新打开开发地址');
  }
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}
function message(text, problem = false) {
  $('status').hidden = !text;
  $('status').textContent = text;
  $('status').classList.toggle('problem',problem);
}
function node(tag, classes, text) {
  const el = document.createElement(tag);
  el.className = classes;
  if (text != null) el.textContent = text;
  return el;
}
function action(label, run) {
  const el = node('button','text',label);
  el.onclick = run;
  return el;
}
function choose(label, options, value, update) {
  const el = node('select','nb-select nb-select-sm');
  el.setAttribute('aria-label',label);
  for (const [v, text] of Object.entries(options)) el.add(new Option(text,v));
  el.value = value;
  el.onchange = () => update(el.value);
  return el;
}
function textField(model, key, label, change = edited) {
  const el = node('input','nb-input nb-input-sm');
  el.setAttribute('aria-label',label);
  el.value = model[key];
  el.oninput = () => { model[key] = el.value; change(); };
  return el;
}
function check(label, value, change) {
  const el = node('label','check');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = value;
  input.setAttribute('aria-label',label);
  input.onchange = () => change(input.checked);
  el.append(input);
  return el;
}
function labelled(name, input) {
  const el = node('label','',name);
  el.append(input);
  return el;
}
function selectedPage() {
  return selection(page,page.operations.filter(op => selected.has(op)).map(op => op.id));
}
function redraw() {
  preview(selectedPage());
  $('count').textContent = selected.size + ' / ' + page.operations.length + ' 项';
}
function edited() {
  untouched = false;
  $('include-page').checked = true;
  redraw();
  ready();
}
function ready() {
  const local = $('scope').value === 'page';
  $('attach').parentElement.hidden = local;
  $('local-note').hidden = !local;
  if (local && $('include-theme').checked) $('include-page').checked = true;
  $('review').disabled = !!importing || !$('include-page').checked && !$('include-theme').checked;
  $('menu').disabled = !project.layout || !$('include-page').checked;
  $('attach').disabled = !$('include-theme').checked;
}
function fields(items) {
  const box = node('div','');
  function render() {
    box.replaceChildren();
    items.forEach((f,i) => {
      const line = node('div','field');
      const name = f.name + (f.required && f.place !== 'output' ? ' *' : '');
      const visible = check('显示 ' + f.name,f.visible,on => { f.visible = on; edited(); });
      visible.firstChild.disabled = f.place !== 'output' && f.required;
      line.append(visible,node('span','muted',name),textField(f,'label',f.name + ' 显示名称'));
      if (!f.options.length && f.place !== 'output' && ['string','textarea'].includes(f.kind))
        line.append(choose(f.name + ' 控件',{string:'单行',textarea:'多行'},f.kind,v => { f.kind = v; edited(); }));
      for (const dir of [-1,1]) {
        const button = action(dir < 0 ? '↑' : '↓',() => {
          items.splice(i,1);
          items.splice(i+dir,0,f);
          render();
          box.children[i+dir].querySelector('.nb-input').focus();
          edited();
        });
        button.disabled = !items[i+dir];
        button.setAttribute('aria-label',(dir < 0 ? '上移 ' : '下移 ') + f.name);
        line.append(button);
      }
      box.append(line);
    });
  }
  render();
  return box;
}
function operation(op) {
  const wrapper = node('div','');
  const row = node('div','op');
  const editor = node('div','config');
  editor.hidden = true;
  const label = node('span','',op.label);
  const toggle = check('启用 ' + op.id,selected.has(op),value => {
    if (value) selected.add(op);
    else selected.delete(op);
    edited();
  });
  const button = node('button','');
  button.append(label,node('b','method ' + op.method,op.method),node('span','route',op.path));
  button.setAttribute('aria-expanded','false');
  button.onclick = () => {
    editor.hidden = !editor.hidden;
    button.setAttribute('aria-expanded',String(!editor.hidden));
  };
  row.append(toggle,button);
  const position = () => op.path.includes('{') ? '行操作 · ID ← ' + page.rowKey : '页面操作';
  editor.append(node('strong','',kinds[op.kind] + ' · ' + position()),node('code','route',op.id));
  editor.append(labelled('按钮文字',textField(op,'label',op.id + ' 按钮文字',() => { label.textContent = op.label; edited(); })));
  if (op.kind === 'detail') editor.append(labelled('详情路径',textField(op,'result','详情路径')));
  if (op.kind !== 'list') editor.append(labelled('确认提示',textField(op,'confirm',op.id + ' 确认提示')));
  if (op.method !== 'GET') {
    editor.append(labelled('成功后',choose(op.id + ' 成功后',{refresh:'刷新当前列表',none:'保留当前内容'},op.after,v => { op.after = v; edited(); })));
    if (op.kind === 'action' || op.kind === 'create' || op.kind === 'edit') {
      const allowed = { action:'自定义操作' };
      if (!op.path.includes('{') && op.method === 'POST') allowed.create = '新增';
      if (op.path.includes('{') && op.method !== 'POST') allowed.edit = '编辑';
      if (Object.keys(allowed).length > 1) editor.append(labelled('操作类型',choose(op.id + ' 类型',allowed,op.kind,v => {
        op.kind = v; editor.firstChild.textContent = kinds[v] + ' · ' + position(); edited();
      })));
    }
  }
  if (op.fields.length) editor.append(node('span','muted','字段和控件 · * 必填'), fields(op.fields));
  wrapper.append(row,editor);
  return wrapper;
}

function display(model, enabled, chosen) {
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
  const info = node('details','');
  const grid = node('div','grid');
  const list = page.operations.some(op => op.kind === 'list');
  const describe = () => [page.title || '页面',page.rows || '根数组',page.total].filter(Boolean).join(' · ');
  const summary = node('summary','',describe());
  for (const [key,label] of Object.entries({ title:'页面标题',slug:'页面标识',base:'API 基址',
    ...(list && { rowKey:'行键',rows:'列表路径',total:'总数路径',pageKey:'页码参数',sizeKey:'每页条数参数' }) })) {
    const input = textField(page,key,label,() => { summary.textContent = describe(); edited(); });
    if (key === 'rowKey') input.onchange = () => $('operations').replaceChildren(...page.operations.map(operation));
    if (key === 'base') input.placeholder = '同源，如 /api';
    grid.append(labelled(label,input));
  }
  info.append(summary,grid);
  $('mapping').replaceChildren(info);
  $('operations').replaceChildren(...page.operations.map(operation));
  $('columns').hidden = !list;
  $('columns').replaceChildren(node('h2','','列表字段'),fields(page.columns));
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
    const {groups,warnings,format,digest} = await post('document',remote ? {url:remote.href} : file,controller.signal);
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
async function review() {
  const ticket = ++loading;
  $('changes').replaceChildren();
  $('summary').textContent = '正在检查候选项目…';
  $('apply').disabled = true;
  $('diff').showModal();
  try {
    const local = $('scope').value === 'page';
    const draft = $('include-page').checked ? selectedPage() : null;
    if (draft && draft.slug !== editingSlug && Object.hasOwn(project.pages,draft.slug)) {
      throw new Error('页面标识已被占用，请更改标识或在项目页面中同步。');
    }
    if (draft && local && !$('include-theme').checked) draft.theme = project.pages[page.slug]?.theme;
    const change = { revision:project.revision, page:draft, linked:draft ? linked.map(item => item.draft) : [],
      theme:$('include-theme').checked && !local ? theme : null, menu:$('menu').checked, attach:$('attach').checked };
    const result = await post('plan',change);
    if (ticket !== loading || !$('diff').open) return;
    plan = result;
    const conflict = plan.changes.some(c => c.kind === 'conflict');
    $('summary').textContent = [
      plan.changes.length ? plan.changes.length + ' 个文件有变更' : '项目已是最新，没有文件变更',
      conflict ? '检测到手工修改，请先手动合并。此次不会写入。' : '',
      ...(draft ? updates : []), ...(draft ? linked.flatMap(({draft,notes}) => [draft.title,...notes]) : []),
      ...plan.notes, ...plan.preserved.map(file => '保留   ' + file)
    ].filter(Boolean).join('\n');
    $('changes').replaceChildren(...plan.changes.map(showChange));
    $('apply').disabled = conflict || !plan.changes.length;
  } catch (err) { $('summary').textContent = err.message; }
}
async function apply() {
  $('apply').disabled = true;
  $('summary').textContent = '正在写入并构建项目…';
  $('diff').oncancel = event => event.preventDefault();
  for (const b of document.querySelectorAll('.close')) b.disabled = true;
  try {
    await post('apply',{ id:plan.id });
    const updated = await post('state');
    project = updated;
    loadPages();
    $('diff').close();
    message('已写入项目，构建成功。');
    if ($('include-page').checked) {
      showUpdates();
      $('import-status').textContent = '已同步到项目';
      $('saved').value = editingSlug = page.slug;
      const link = node('a','nb-link','打开 ' + page.title + ' ↗');
      link.target = '_blank';
      link.rel = 'noopener';
      link.href = project.url + page.slug + '/index.html';
      $('status').append(link);
    }
  } catch (err) { $('summary').textContent = err.message; }
  finally {
    $('diff').oncancel = null;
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
  loadPages();
  theme = structuredClone(project.theme) || defaults();
  $('scope').onchange = () => {
    if ($('scope').value === 'project') delete page.theme;
    renderTheme();
    $('include-theme').checked = true;
    ready();
  };
  for (const name of ['theme','api']) $(name + '-tab').onclick = () => {
    for (const tab of ['theme','api']) {
      $(tab).hidden = tab !== name;
      $(tab + '-tab').setAttribute('aria-pressed',String(tab === name));
    }
    document.querySelector('.scroll').scrollTop = 0;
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
    ready();
  };
  $('include-theme').onchange = ready;
  $('empty').onchange = redraw;
  $('restart').onclick = () => { $('empty').checked = $('fail').checked = false; redraw(); };
  $('review').onclick = review;
  $('apply').onclick = apply;
  for (const b of document.querySelectorAll('.close')) b.onclick = () => $('diff').close();
  if (Object.keys(project.pages).length) { $('saved').selectedIndex = 1; saved(); }
  else await readDocument({example:true,initial:true});
  if (project.error) message(project.error,true);
}
window.addEventListener('pagehide',event => { if (!event.persisted) { importing?.abort(); destroyPreview(); } });
start().catch(e => message(e.message,true));
