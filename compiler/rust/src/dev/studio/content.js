// Static site shell. Article markup is shared with the native content command.
export const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const slug=/^[a-z0-9][a-z0-9-]{0,62}$/;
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
export function site(config,collection){
  const {title,description,origin,contact,pageSize}=config;
  const company=config.template==='company',files={...collection};
  if(!Number.isInteger(pageSize) || pageSize<1 || pageSize>100)throw Error('每页文章数须在 1 到 100 之间');
  function page(file,name,body,desc=description,script=''){
    if(Object.hasOwn(files,'pages/'+file))throw Error('重复页面 · '+file);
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
<nb-include src="../layouts/footer.html"></nb-include>
${script}</body>
</html>
`;
  }
  const accent=config.accent || '#08675b';
  if(!/^#[a-f0-9]{6}$/i.test(accent))throw Error('品牌色需要六位十六进制颜色值');
  files['pages/site.css']=style.replace('#08675b',accent);
  const links=(config.links || '').split(/\r?\n/).filter(v=>v.trim()).map(line=>{
    const parts=/^(.+)\s+([a-z0-9-]+\.html)$/.exec(line.trim());
    if(!parts)throw Error('请填写导航标题和页面文件名');
    return '<a href="../pages/'+parts[2]+'">'+escape(parts[1])+'</a>';
  }).join('');
  files['layouts/site.html']=`<header><a class="logo" href="../pages/index.html">${escape(config.brand || title)}</a>
<nav aria-label="站点导航">${company?'<a href="../pages/index.html#products">产品</a><a href="../pages/news.html">动态</a><a href="../pages/index.html#contact">联系</a>':'<a href="../pages/index.html">全部文章</a><a href="../pages/topics.html">分类与标签</a><a href="../pages/search.html">搜索</a>'}${links}</nav></header>\n`;
  files['layouts/footer.html']=`<footer>© ${escape(config.footer || title)}　<a href="${escape(origin)}/feed.xml">RSS</a></footer>`;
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
<nb-include src="../layouts/latest.html"></nb-include>
<h2 id="contact">联系我们</h2>
<form action="${escape(contact)}" method="post">
  <label>电子邮箱<input type="email" name="email" autocomplete="email" required></label>
  <label>想了解什么？<textarea name="message" rows="4" maxlength="2000" required></textarea></label>
  <button type="submit">发送咨询</button>
</form>`);
  }
  if(!company){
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
  return files;
}
