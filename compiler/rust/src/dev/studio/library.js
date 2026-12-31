// Tag, name, icon, native rendering, attributes, default source and content
// rule. The compiler fixtures test the complete registry at the HTTP boundary.
const picture = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 432"><rect width="640" height="432" fill="#c7dfed"/><circle cx="449" cy="124" r="65" fill="#ffefc7"/><path fill="#809eae" d="M0 273 138 113l52 47 51-42 187 155z"/><path fill="#ecf7f7" d="m85 175 53-62 52 47 51-42 62 52-61-27-55 43-44-45z"/><path fill="#517c86" d="M225 292 448 192l52 9 140-57v166z"/><path fill="#97c6cb" d="M0 264h640v168H0z"/><path fill="#f0ebcc" d="M341 304h181l-102 9 73 6-126 7 55-8-39-6z"/><path fill="#265e62" d="M0 225 269 330l-80 26 98 76H0z"/><path fill="#164149" d="m640 278-202 74-166 42-58 38h426zM91 215l-45 118h90zm66 55-31 94h62zm413-54-46 119h92z"/></svg>');
const image = `<img src="${picture}" alt="远山与湖泊" width="640" height="432">`;
const sections = [
  ['nav','导航栏','menu','nav','',`<nav class="site-row site-nav" aria-label="主导航">
  <strong>远行手记</strong>
  <a class="nb-link" href="#places">目的地</a>
  <a class="nb-link" href="#contact">联系我们</a>
</nav>`,true],
  ['hero','图文区域','image','section','',`<section class="site-row site-hero">
  <div>
    <span class="nb-tag">山野计划</span>
    <h1>向山湖出发</h1>
    <p>沿着湖岸的步道，在下一处转弯遇见新的风景。</p>
    <a class="nb-button nb-button-primary" href="#places">探索路线</a>
  </div>
  ${image}
</section>`,true],
  ['cards','卡片列表','grid','section','',`<section class="site-row site-cards" id="places" aria-label="目的地">
  <article class="nb-card nb-card-body"><h2>山间步道</h2><p>穿过清晨的林雾。</p></article>
  <article class="nb-card nb-card-body"><h2>湖岸日落</h2><p>在木栈道等一场晚霞。</p></article>
  <article class="nb-card nb-card-body"><h2>星空营地</h2><p>在松林里仰望银河。</p></article>
</section>`,true],
  ['contact','联系表单','form','form','',`<form class="site-row site-contact" id="contact">
  <label class="nb-label">电子邮箱 <input class="nb-input" type="email" name="email" placeholder="you@example.com" required></label>
  <button type="submit" class="nb-button nb-button-primary">订阅手记</button>
</form>`,true],
  ['foot','页脚','footer','footer','', '<footer class="site-row site-footer">© 远行手记</footer>',true]
];

export const sectionStyles = `.site-row { max-width: 1120px; margin: auto; padding: 24px 5%; }
.site-nav, .site-contact { display: flex; gap: 20px; align-items: center; flex-wrap: wrap; }
.site-nav strong { margin-right: auto; font-size: 20px; }
.site-hero, .site-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 24px; }
.site-hero { align-items: center; }
.site-hero h1 { font-size: clamp(32px, 5vw, 64px); margin: 12px 0; line-height: 1.2; }
.site-hero img { display: block; width: 100%; height: auto; border-radius: var(--nb-radius-lg); }
.site-contact { align-items: end; }
.site-contact label { display: grid; gap: 8px; flex: 1 1 260px; }
.site-footer { color: var(--nb-color-text-secondary); border-top: 1px solid var(--nb-color-border); }
@media (max-width: 600px) {
  .site-hero, .site-cards { grid-template-columns: 1fr; }
  .site-nav { gap: 12px; }
}`;

const native = [
  ['div','容器','box','div','','<div></div>',true],
  ['section','区块','split','section','','<section></section>',true],
  ['h1','主标题','type','h1','','<h1>主标题</h1>'],
  ['h2','标题','type','h2','','<h2>标题</h2>'],
  ['p','段落','text','p','','<p>正文内容</p>'],
  ['img','图片','image','img','src alt width height',image],
  ['a','链接','link','a','href target','<a class="nb-link" href="#">查看详情</a>'],
  ['label','标签','type','label','for','<label>名称</label>',true],
  ['input','文本框','form','input','name type value placeholder required disabled','<input class="nb-input" aria-label="名称">'],
  ['button','按钮','button','button','type disabled','<button class="nb-button" type="button">按钮</button>'],
  ['form','表单','form','form','action method','<form></form>',true],
  ['option','选项','menu','option','value selected','<option>新选项</option>']
];
const components = [
  ["nb-button", "按钮", "button", "button", "type variant size open close block disabled name value form formmethod formaction formnovalidate formtarget formenctype", "<nb-button variant=\"primary\">保存</nb-button>"],
  ["nb-input", "输入框", "form", "input", "label help error name disabled required form autocomplete type value size placeholder readonly min max step minlength maxlength checked multiple accept pattern list inputmode capture", "<nb-input label=\"名称\" required></nb-input>"],
  ["nb-textarea", "多行输入", "text", "textarea", "label help error name disabled required form autocomplete size placeholder readonly minlength maxlength rows cols wrap", "<nb-textarea rows=\"2\">Notes</nb-textarea>"],
  ["nb-select", "下拉选择", "menu", "select", "label help error name disabled required form autocomplete size multiple searchable", "<nb-select><option selected>选项</option></nb-select>"],
  ["nb-checkbox", "复选框", "check", "input", "label help error name disabled required form autocomplete value checked", "<nb-checkbox label=\"Active\" checked></nb-checkbox>"],
  ["nb-radio", "单选框", "check", "input", "label help error name disabled required form autocomplete value checked", "<nb-radio name=\"group\" label=\"选项\"></nb-radio>"],
  ["nb-switch", "开关", "button", "input", "label help error name disabled required form autocomplete value checked", "<nb-switch label=\"Alerts\"></nb-switch>"],
  ["nb-card", "卡片", "box", "section", "title", "<nb-card title=\"卡片\"><p>卡片内容</p></nb-card>"],
  ["nb-tag", "标签", "type", "span", "variant", "<nb-tag variant=\"success\">OK</nb-tag>"],
  ["nb-badge", "徽标", "type", "span", "variant dot", "<nb-badge>4</nb-badge>"],
  ["nb-alert", "提示", "help", "div", "variant", "<nb-alert role=\"status\" variant=\"info\">Saved</nb-alert>"],
  ["nb-divider", "分隔线", "footer", "hr", "vertical", "<nb-divider></nb-divider>"],
  ["nb-container", "容器", "box", "div", "fluid", "<nb-container fluid></nb-container>"],
  ["nb-grid", "网格", "grid", "div", "columns gap", "<nb-grid columns=\"2\" gap=\"3\"></nb-grid>"],
  ["nb-flex", "弹性布局", "split", "div", "gap", "<nb-flex></nb-flex>"],
  ["nb-stack", "堆叠", "layers", "div", "gap", "<nb-stack></nb-stack>"],
  ["nb-dialog", "对话框", "page", "dialog", "title size backdrop open", "<nb-dialog title=\"Edit\"><nb-button close>Done</nb-button></nb-dialog>"],
  ["nb-drawer", "抽屉", "split", "dialog", "title placement backdrop open", "<nb-drawer title=\"Filter\" placement=\"start\">Filters</nb-drawer>"],
  ["nb-dropdown", "下拉菜单", "menu", "div", "label placement", "<nb-dropdown id=\"items\"><a href=\"/\">Home</a></nb-dropdown>"],
  ["nb-popover", "弹出层", "box", "div", "label placement", "<nb-popover label=\"示例\">North</nb-popover>"],
  ["nb-tooltip", "文字提示", "help", "button", "text placement disabled", "<nb-tooltip text=\"Help\">?</nb-tooltip>"],
  ["nb-tabs", "选项卡", "files", "div", "label activation orientation", "<nb-tabs><nb-tab title=\"A\">Panel</nb-tab></nb-tabs>"],
  ["nb-collapse", "折叠面板", "layers", "details", "title open name", "<nb-collapse title=\"A\">Panel</nb-collapse>"],
  ["nb-accordion", "手风琴", "layers", "div", "multiple", "<nb-accordion><nb-collapse title=\"A\">Panel</nb-collapse></nb-accordion>"],
  ["nb-app", "应用框架", "desktop", "div", "enhance", "<nb-app enhance>Site</nb-app>"],
  ["nb-header", "顶栏", "menu", "header", "sticky", "<nb-header sticky>Menu</nb-header>"],
  ["nb-sidebar", "侧栏", "split", "aside", "", "<nb-sidebar>Nav</nb-sidebar>"],
  ["nb-menu", "菜单", "menu", "nav", "label enhance", "<nb-menu label=\"Site\"><a href=\"/\">Home</a></nb-menu>"],
  ["nb-breadcrumb", "面包屑", "text", "nav", "label", "<nb-breadcrumb>名称</nb-breadcrumb>"],
  ["nb-page-header", "页头", "type", "header", "title", "<nb-page-header title=\"名称\"><nb-slot name=\"actions\">New</nb-slot></nb-page-header>"],
  ["nb-form", "表单", "form", "form", "action name method enctype novalidate autocomplete target", "<nb-form method=\"post\"><nb-input name=\"farm\" label=\"名称\"></nb-input></nb-form>"],
  ["nb-table", "表格", "grid", "table", "row-key pagination caption", "<nb-table id=\"farms\" caption=\"名称s\"><nb-column field=\"area\" sortable></nb-column></nb-table>"],
  ["nb-link", "链接", "link", "a", "href target rel download", "<nb-link href=\"/\">Home</nb-link>"],
  ["nb-main", "主区域", "box", "main", "", "<nb-main>Content</nb-main>"],
  ["nb-footer", "页脚", "footer", "footer", "", "<nb-footer>End</nb-footer>"]
];
const containers = new Set('header footer main nav aside article section div form fieldset label figure address blockquote li details nb-layout nb-tab nb-slot nb-collapse nb-dialog nb-drawer nb-stack nb-grid nb-flex nb-card nb-form nb-main nb-footer nb-header nb-container nb-app nb-sidebar nb-alert nb-page-header nb-popover nb-dropdown nb-breadcrumb nb-menu'.split(' '));
const restricted = {'nb-select':'option',select:'option','nb-tabs':'nb-tab','nb-table':'nb-column','nb-accordion':'nb-collapse',ul:'li',ol:'li'};
export function accepts(target,tag) {
  if (restricted[target]) return tag===restricted[target];
  if (['option','nb-tab','nb-column','li'].includes(tag)) return false;
  return !target || containers.has(target);
}

function describe(rows,group) {
  return rows.map(([key,name,icon,native,properties,source,container])=>{
    const fields=properties.split(' ').filter(Boolean);
    const events=native==='form' ? ['submit','reset'] : ['input','select','textarea'].includes(native) ? ['input','change'] : ['click'];
    return {key,name,icon,native,fields,source,group,events,container:container || containers.has(key)};
  });
}
export const library=[
  ...describe(sections,'网站区块'), ...describe(native,'原生元素'), ...describe(components,'NetbaUI'),
  ...describe([
    ['nb-tab','标签页','page','section','title','<nb-tab title="新标签">内容</nb-tab>'],
    ['nb-column','数据列','grid','span','field title sortable','<nb-column field="name" title="名称"></nb-column>']
  ],'子组件')
];
export const definitions = new Map(library.slice(sections.length).map(d=>[d.key,d]));
library.push(...describe([
  ['query-bar','查询栏','form','form','method action','<form class="nb-form nb-form-inline" method="get"><label>关键词 <input type="search" class="nb-input" name="q"></label><button class="nb-button">查询</button></form>'],
  ['linked-select','关联选择器','menu','select','name required disabled','<select class="nb-select" aria-label="关联选择"><option value="">请选择</option></select>'],
  ['edit-dialog','编辑弹窗','page','dialog','open','<dialog aria-label="编辑"><form method="dialog"><label>名称 <input class="nb-input" name="name" required></label><button class="nb-button" value="save">确认</button><button class="nb-button" value="cancel" formnovalidate>取消</button></form></dialog>'],
  ['entry-form','动态表单','form','form','','<form aria-label="数据录入"></form>',true],
  ['document-form','主从表单','grid','section','','<section aria-label="单据"><form aria-label="主表"></form><table class="nb-table" aria-label="明细"></table><button type="button" class="nb-button nb-button-primary">提交单据</button></section>',true],
  ['progress-meter','指标图','grid','label','','<label>完成率 <meter min="0" max="100" value="0"></meter></label>',true],
  ['management','后台布局','grid','section','','<section class="nb-grid"><nav aria-label="业务菜单"><a class="nb-link" href="./index.html">首页</a></nav><section><h2>工作区</h2></section></section>',true],
  ['paged-table','分页表格','grid','table','','<table class="nb-table" aria-label="数据列表"></table>'],
  ['hierarchy-table','树形表格','grid','table','','<table class="nb-table" aria-label="层级数据"></table>'],
  ['line-items','明细表','grid','table','','<table class="nb-table" aria-label="单据明细"></table>'],
  ['metric-card','统计卡片','grid','article','','<article class="nb-card nb-card-body"><h3>统计</h3><output>—</output></article>']
],'业务区块'));
export const pageTemplate = (home=false)=>`<!doctype html>
<html lang="zh-CN" data-nb-theme="system">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${home?'远行手记':'新页面'}</title>${home?'\n  <style>\n'+sectionStyles+'\n  </style>':''}
</head>
<body class="nb-body">
${home?sections.map(row=>row[5]).join('\n')+'\n':''}</body>
</html>
`;

// Optional examples own a short module next to their host. No existing
// application module or lifecycle callback is rewritten.
const pairs="[{ id: 'north', label: '北区' }, { id: 'south', label: '南区' }]";
const fields="[{ name: 'name', label: '名称', required: true }]";
const actions={
  toast:['轻提示',"toast.success('保存成功')"],
  notification:['通知',"notification.show({ title: '已完成', description: '文件已准备好' })"],
  confirm:['确认框',"confirm({ title: '继续操作？' })"],
  loading:['加载状态',"const state = loading.show(host); setTimeout(() => state.hide(), 800)"]
};
const extra=[
  ['typography','排版','type','<h2 class="nb-heading">标题</h2>'],
  ['field','表单字段','form','<div class="nb-field"><label class="nb-label">名称 <input class="nb-input" name="name"></label></div>'],
  ['select-native','原生选择','menu','<select class="nb-select" aria-label="类别"><option>选项</option></select>'],
  ['table-native','原生表格','grid','<table class="nb-table"><caption>清单</caption><thead><tr><th>名称</th></tr></thead><tbody><tr><td>示例</td></tr></tbody></table>'],
  ['form-layout','表单布局','form','<form class="nb-form nb-form-inline"><div class="nb-field"><label>名称 <input class="nb-input" name="name"></label></div></form>'],
  ...Object.entries(actions).map(([key,[title]])=>[key,title,'button',`<button class="nb-button" type="button">${title}</button>`]),
  ['pagination','分页','menu','<nav aria-label="分页"></nav>','{ total: 80 }'],
  ['data-form','动态表单','form','<div></div>',`{ fields: ${fields} }`],
  ['repeat','重复字段','form','<form><div></div></form>',''],
  ['select','可搜索选择','menu','<select class="nb-select" aria-label="地区"><option>北区</option><option>南区</option></select>','{ searchable: true }'],
  ['auto-complete','自动补全','form','<input class="nb-input" type="search" aria-label="搜索">',"{ options: [{ value: 'north', label: '北区' }] }"],
  ['tree','树形列表','layers','<div></div>',`{ nodes: ${pairs}, label: '地区' }`],
  ['tree-select','树形选择','layers','<select class="nb-select" aria-label="地区"></select>',`{ nodes: ${pairs} }`],
  ['cascader','级联选择','layers','<select class="nb-select" aria-label="地区" multiple></select>',`{ options: ${pairs} }`],
  ['date-range-picker','日期范围','grid','<input class="nb-input" type="date" name="start" aria-label="开始"><input id="range-end" class="nb-input" name="end" type="date" aria-label="结束">',"{ end: '#range-end' }"],
  ...[['date-picker','日期','date'],['time-picker','时间','time'],['date-time-picker','日期时间','datetime-local'],['upload','文件上传','file'],['image-upload','图片上传','file']].map(([key,title,type])=>
    [key,title,'form',`<input class="nb-input" name="${key}" type="${type}" aria-label="${title}"${key==='image-upload'?' accept="image/*"':''}>`,'{}']),
  ['image-preview','图片预览','image','<button class="nb-button" type="button">查看图片</button>',"{ images: [{ src: './photo.jpg', alt: '风景' }] }"],
  ['master-detail','主从布局','split','<div class="nb-master-detail"><nav data-nb-master>菜单</nav><section>详情</section></div>','{}'],
  ['split-pane','分割面板','split','<div class="nb-split"><section>左侧</section><section>右侧</section></div>','{}'],
  ['toolbar','工具栏','menu','<div class="nb-toolbar"><button class="nb-button" type="button">操作</button></div>'],
  ['list-page','列表页','menu','<section class="nb-page"></section>',"{ title: '列表', table: { columns: [{ field: 'name', title: '名称' }], data: [] } }"],
  ['detail-page','详情页','page','<section class="nb-page"></section>',"{ title: '详情', sections: [{ fields: [{ field: 'name', label: '名称' }] }], data: { name: '示例' } }"],
  ['form-page','表单页','form','<section class="nb-page"></section>',`{ title: '编辑', form: { fields: ${fields} } }`],
  ['dashboard','仪表盘','grid','<section class="nb-page"></section>',"{ title: '概览', metrics: [{ id: 'total', label: '总计', value: 12 }] }"],
  ['settings-page','设置页','settings','<section class="nb-settings"><nav>设置</nav><div>选项</div></section>'],
  ['auth-layout','登录布局','page','<main class="nb-auth"><form class="nb-card nb-card-body"><h1>登录</h1></form></main>'],
  ['result-page','结果页','check','<section class="nb-result"><h2>操作成功</h2></section>']
];
for(const [key,name,icon,html,options] of extra){
  const tag=html.match(/^<([\w-]+)/)[1];
  let script;
  const id='example-'+key;
  if(actions[key]){
    script=`import { ${key} } from '@netba/ui/components/${key}';
const host = document.getElementById('${id}');
host.addEventListener('click', () => { ${actions[key][1]}; });`;
  }else if(key==='repeat'){
    script=`import { createForm } from '@netba/ui/form';
import { createRepeat } from '@netba/ui/repeat';
const form = createForm('#${id}');
const rows = createRepeat('#${id} > div', { form, fields: ${fields} });
rows.add();`;
  }else if(options){
    const init='create'+key.split('-').map(part=>part[0].toUpperCase()+part.slice(1)).join('');
    script=`import { ${init} } from '@netba/ui/${key}';
const control = ${init}('#${id}', ${options});`;
  }
  const source=script?html.replace('<'+tag,'<'+tag+' id="'+id+'"'):html;
  const d=definitions.get(tag);
  library.push({key,name,icon,source,script,native:tag,fields:d?.fields || [],events:d?.events || ['click'],
    group:script?'交互与数据':'原生样式与布局'});
}

// Match the full generated module on removal. A user's edited script is
// project source and must never be reclaimed as an unused controller.
export function controller(item,id,endId){
  if(!item?.script || !/^[a-zA-Z][\w-]*$/.test(id))return '';
  const script=item.script.replaceAll('example-'+item.key,id).replaceAll('#range-end','#'+(endId || 'range-end'));
  let destroy='control.destroy();';
  if(item.key==='repeat')destroy='rows.destroy(); form.destroy();';
  else if(Object.hasOwn(actions,item.key))destroy='lifetime.abort();';
  const body=destroy==='lifetime.abort();'?script.replace('host.addEventListener','const lifetime = new AbortController();\nhost.addEventListener').replace(/ }\);$/,' }, { signal: lifetime.signal });'):script;
  return `<script type="module">
${body}
window.addEventListener('pagehide', event => {
  if (!event.persisted) { ${destroy} }
});
</script>`;
}

export function variants(tag){
  if(tag==='nb-button')return ['primary','secondary','outline','ghost','danger'];
  if(tag==='nb-alert')return ['info','success','warning','danger'];
  return ['nb-tag','nb-badge'].includes(tag)?['primary','success','warning','info','danger']:[];
}
