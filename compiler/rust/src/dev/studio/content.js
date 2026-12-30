// A small, escaped Markdown subset. No raw HTML, scripts or remote includes.
export const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const slug=/^[a-z0-9][a-z0-9-]{0,62}$/;
const words=value=>value.split(',').map(s=>s.trim()).filter(Boolean);
function inline(text){
  return escape(text).replace(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https:\/\/[^()\s]+)\)/g,
    (_,code,strong,label,url)=>code?'<code>'+code+'</code>':strong?'<strong>'+strong+'</strong>':'<a href="'+url+'">'+label+'</a>');
}
export function article(source){
  const lines=source.replace(/^\uFEFF/,'').split(/\r?\n/);
  const end=lines.indexOf('---',1);
  if(lines[0]!=='---' || end<1)throw Error('文章需要以 --- 包裹的 Front Matter 开头');
  const meta=Object.create(null);
  for(const line of lines.slice(1,end)){
    const pair=/^([\w-]+):\s*(.*)$/.exec(line);
    if(!pair || pair[1] in meta)throw Error('请检查文章字段 · '+line);
    meta[pair[1]]=pair[2].trim();
  }
  if(!meta.title || !slug.test(meta.slug || '') || !/^\d{4}-\d\d-\d\d$/.test(meta.date) ||
     !Number.isFinite(Date.parse(meta.date)) || new Date(meta.date).toISOString().slice(0,10)!==meta.date)throw Error('请填写 title、英文 slug 和有效日期 date');
  const html=[];
  let list=false,paragraph=[];
  function flush(){
    if(paragraph.length)html.push('<p>'+inline(paragraph.join(' '))+'</p>');
    if(list)html.push('</ul>');
    list=false;paragraph=[];
  }
  for(const line of lines.slice(end+1)){
    if(line.startsWith('- ')){
      if(!list){flush();list=true;html.push('<ul>');}
      html.push('<li>'+inline(line.slice(2))+'</li>');
    }else if(/^#{1,4} /.test(line)){
      flush();
      const level=Math.max(2,line.indexOf(' '));
      html.push('<h'+level+'>'+inline(line.slice(line.indexOf(' ')+1))+'</h'+level+'>');
    }else if(!line.trim())flush();
    else{if(list)flush();paragraph.push(line);}
  }
  flush();
  return {...meta,tags:words(meta.tags || ''),html:html.join('\n')};
}

export function starter(title,id,date,category='产品'){
  return `---
title: ${title}
slug: ${id}
date: ${date}
category: ${category}
tags: 设计, 实践
description: 如何把一项日常工作变得更简单。
---
## 从现场开始

我们观察了一个小团队的工作日，把反复录入的数据放在同一个地方。

- 用一份清单跟进交付
- 每次变更都保留清晰的记录

**下一步** 让更多同事参与试用。
`;
}
const style=`:root{color-scheme:light;--ink:#152f32;--accent:#08675b;--line:#dce5df}
*{box-sizing:border-box}body{margin:0;color:var(--ink);font:16px/1.8 system-ui,sans-serif;background:#fcfdfb}
a{color:var(--accent);text-underline-offset:5px}a:hover{text-decoration-thickness:2px}
header,main,footer{width:min(1110px,90vw);margin:auto}header,nav,.tags{display:flex;flex-wrap:wrap;gap:1.3rem;align-items:center}
header,footer{padding-block:24px}header{border-bottom:1px solid var(--line);justify-content:space-between}header a{text-decoration:none}
.logo{font-weight:800;font-size:1.25rem;color:var(--ink)}footer{border-top:1px solid var(--line);margin-top:80px;color:#536965}
h1,h2,h3{line-height:1.25;letter-spacing:-.025em}h1{font-size:clamp(2.1rem,5vw,4rem);max-width:18em;margin:18px 0}h2{margin-block:40px 18px}
.hero{padding:clamp(48px,8vw,108px) 0}.hero p{max-width:38em}.eyebrow,time,.tags{font-size:.9rem;color:var(--accent);font-weight:600}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:18px}
.card{padding:26px;border-radius:12px;border:1px solid var(--line)}.card h3{margin:0}.feature{background:#e4f4ed;border-color:transparent}
article{max-width:46rem;margin:56px auto;overflow-wrap:anywhere}article h1{font-size:clamp(2rem,4vw,3rem)}
form{display:grid;gap:14px;max-width:36rem}input,textarea,button,.cta{display:block;background:white;padding:12px 16px;border-radius:8px;border:1px solid #6b8981;font:inherit;width:100%}
button,.cta{display:inline-block;padding:10px 20px;width:fit-content;background:var(--accent);color:white;text-decoration:none;cursor:pointer}
.feed{padding:0;list-style:none}.feed li{border-top:1px solid var(--line);padding:1rem 0}.feed a{font-size:1.12rem;font-weight:650}.feed p{margin:4px 0}
@media(max-width:620px){header,nav{gap:.8rem}.hero{padding-block:38px}footer{margin-top:40px}}
`;
const card='<section class="card {{nb:variant}}"><h3>{{nb:title}}</h3><nb-slot></nb-slot></section>\n';
const list=posts=>'<ul class="feed">'+posts.map(p=>' <li><time>'+p.date+'</time>　<a href="./'+p.slug+'.html">'+escape(p.title)+'</a><p>'+escape(p.description || '')+'</p></li>').join('\n')+'</ul>';

export function site(config,documents){
  const {title,description,origin,contact,pageSize}=config;
  const company=config.template==='company',files={};
  if(!Number.isInteger(pageSize) || pageSize<1 || pageSize>100)throw Error('每页文章数须在 1 到 100 之间');
  const posts=documents.map(article).sort((a,b)=>b.date.localeCompare(a.date));
  const home=company?'news.html':'index.html';
  const urls=[];
  function page(file,name,body,desc=description,script=''){
    if(Object.hasOwn(files,'pages/'+file))throw Error('重复页面 · '+file);
    urls.push(origin+'/'+file);
    files['pages/'+file]=`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(name)} · ${escape(title)}</title>
  <meta name="description" content="${escape(desc)}">
  <link rel="canonical" href="${escape(origin+'/'+file)}">
  <link rel="alternate" type="application/rss+xml" href="${escape(origin)}/feed.xml">
  <link rel="stylesheet" href="./site.css">
</head>
<body>
<nb-include src="../layouts/site.html"></nb-include>
<main>
${body}
</main>
<footer>© ${escape(title)}　<a href="${escape(origin)}/feed.xml">RSS</a></footer>
${script}</body>
</html>
`;
  }
  files['pages/site.css']=style;
  files['layouts/site.html']=`<header><a class="logo" href="../pages/index.html">${escape(title)}</a>
<nav aria-label="站点导航">${company?'<a href="../pages/index.html#products">产品</a><a href="../pages/news.html">动态</a><a href="../pages/index.html#contact">联系</a>':'<a href="../pages/index.html">全部文章</a><a href="../pages/topics.html">分类与标签</a><a href="../pages/search.html">搜索</a>'}</nav></header>\n`;
  if(company){
    files['components/product-card.html']=card;
    page('index.html','首页',`<section class="hero" itemscope itemtype="https://schema.org/Organization">
  <span class="eyebrow" itemprop="name">${escape(title)}</span>
  <h1>让每一次交付，<br>都清晰可见。</h1>
  <p itemprop="description">${escape(description)}</p>
  <a class="cta" href="#contact">预约演示</a>
</section>
<h2 id="products">产品与服务</h2>
<div class="cards">
  <nb-use src="../components/product-card.html" variant="feature" title="现场记录"><p>从手机到桌面，随时记录每一次进展。</p></nb-use>
  <nb-use src="../components/product-card.html" variant="plain" title="库存管理"><p>统一收发单据与库存，跟进每件商品。</p></nb-use>
  <nb-use src="../components/product-card.html" variant="plain" title="交付分析"><p>按团队、项目或时间查看趋势。</p></nb-use>
</div>
<h2>最新动态</h2>
${list(posts.slice(0,3))}
<h2 id="contact">联系我们</h2>
<form action="${escape(contact)}" method="post">
  <label>电子邮箱<input type="email" name="email" autocomplete="email" required></label>
  <label>想了解什么？<textarea name="message" rows="4" maxlength="2000" required></textarea></label>
  <button type="submit">发送咨询</button>
</form>`);
  }
  const groups=new Map();
  for(const p of posts){
    const topics=[p.category && '分类 · '+p.category,...p.tags.map(t=>'标签 · '+t)].filter(Boolean);
    for(const name of topics){if(!groups.has(name))groups.set(name,[]);groups.get(name).push(p);}
    page(p.slug+'.html',p.title,`<article itemscope itemtype="https://schema.org/Article">
<time itemprop="datePublished" datetime="${p.date}">${p.date}</time>
<h1 itemprop="headline">${escape(p.title)}</h1>
<p class="tags">${topics.map(escape).join('　')}</p>
<div itemprop="articleBody">${p.html}</div>
<a href="./${home}">返回列表</a></article>`,p.description);
  }
  const count=Math.max(1,Math.ceil(posts.length/pageSize));
  const path=n=>n?'page-'+(n+1)+'.html':home;
  for(let i=0;i<count;i++){
    const name=company?'新闻动态':'全部文章';
    page(path(i),name,'<h1>'+name+'</h1>'+list(posts.slice(i*pageSize,(i+1)*pageSize))+
      '<nav aria-label="文章分页">'+(i?'<a href="./'+path(i-1)+'">上一页</a>':'')+(i+1<count?'<a href="./'+path(i+1)+'">下一页</a>':'')+'</nav>');
  }
  if(!company){
    page('topics.html','分类与标签','<h1>分类与标签</h1>'+Array.from(groups,([k,v])=>'<h2>'+escape(k)+'</h2>'+list(v)).join('\n'));
    page('search.html','搜索','<h1>搜索文章</h1><label>标题或摘要<input type="search"></label><output aria-live="polite"></output>'+list(posts),description,'<script type="module" src="../scripts/search.js"></script>');
    files['scripts/search.js']=`const field = document.querySelector('input[type="search"]');
const rows = Array.from(document.querySelectorAll('.feed li'));
function search() {
  const term = field.value.trim().toLocaleLowerCase();
  let count = 0;
  for (const row of rows) {
    row.hidden = !row.textContent.toLocaleLowerCase().includes(term);
    if (!row.hidden) count++;
  }
  document.querySelector('output').textContent = count + ' 篇文章';
}
field.addEventListener('input', search);
search();
`;
  }
  page('404.html','页面不存在','<h1>页面不存在</h1><a href="./index.html">回到首页</a>');
  page('error.html','服务暂不可用','<h1>服务暂不可用</h1><a href="./index.html">回到首页</a>');
  files['sitemap.xml']='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.filter(v=>!/(404|error)\.html$/.test(v)).map(u=>'<url><loc>'+escape(u)+'</loc></url>').join('\n')+'\n</urlset>\n';
  files['feed.xml']='<rss version="2.0"><channel><title>'+escape(title)+'</title><link>'+escape(origin)+'</link><description>'+escape(description)+'</description>\n'+posts.map(p=>{
    const url=escape(origin+'/'+p.slug+'.html');
    return '<item><title>'+escape(p.title)+'</title><link>'+url+'</link><guid>'+url+'</guid><pubDate>'+new Date(p.date).toUTCString()+'</pubDate><description>'+escape(p.description || '')+'</description></item>';
  }).join('\n')+'\n</channel></rss>\n';
  return files;
}
