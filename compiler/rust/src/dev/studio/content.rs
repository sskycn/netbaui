//! Shared renderer for the Studio preview, publication and offline content command.
//! Only the documented Markdown subset can create markup. HTML stays text.
use super::{Result, generate::escape};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Site {
    template: String,
    title: String,
    description: String,
    origin: String,
    page_size: usize,
}

#[derive(Serialize)]
struct Post {
    title: String,
    slug: String,
    date: String,
    description: String,
    category: String,
    tags: Vec<String>,
    draft: bool,
    html: String,
    published: String,
}

fn inline(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find(['*', '`', '[']) {
        out.push_str(&escape(&rest[..start]));
        rest = &rest[start..];
        let marker = if rest.starts_with("**") {
            "**"
        } else if rest.starts_with('`') {
            "`"
        } else {
            ""
        };
        if !marker.is_empty() {
            let Some((body, next)) = rest[marker.len()..].split_once(marker) else {
                out.push_str(marker);
                rest = &rest[marker.len()..];
                continue;
            };
            let tag = if marker == "`" { "code" } else { "strong" };
            write!(out, "<{tag}>{}</{tag}>", escape(body)).unwrap();
            rest = next;
        } else if rest.starts_with('[')
            && let Some(end) = rest[1..].find(['[', ']']).map(|n| n + 1)
            && rest[end..].starts_with("](")
            && let Some(close) = rest[end + 2..].find(['[', ')']).map(|n| n + end + 2)
            && rest[close..].starts_with(')')
            && let link = &rest[end + 2..close]
            && link.starts_with("https://")
            && !link.contains(char::is_whitespace)
            && url::Url::parse(link)
                .is_ok_and(|u| u.username().is_empty() && u.password().is_none())
        {
            write!(
                out,
                r#"<a href="{}">{}</a>"#,
                escape(link),
                escape(&rest[1..end])
            )
            .unwrap();
            rest = &rest[close + 1..];
        } else {
            out.push(rest.as_bytes()[0] as char);
            rest = &rest[1..];
        }
    }
    out + &escape(rest)
}

fn markdown(source: &str) -> String {
    let mut out = Vec::new();
    let mut lines = source.lines().map(str::trim).peekable();
    while let Some(line) = lines.next() {
        if line.is_empty() {
            continue;
        }
        if let Some(item) = line.strip_prefix("- ") {
            out.push("<ul>".into());
            out.push(format!("<li>{}</li>", inline(item)));
            while let Some(row) = lines.next_if(|s| s.starts_with("- ")) {
                out.push(format!("<li>{}</li>", inline(&row[2..])));
            }
            out.push("</ul>".into());
        } else if let Some((h, title)) = line.split_once(' ')
            && matches!(h, "#" | "##" | "###" | "####")
        {
            let n = h.len().max(2);
            out.push(format!("<h{n}>{}</h{n}>", inline(title)));
        } else {
            let mut para = vec![line];
            while let Some(s) =
                lines.next_if(|s| !s.is_empty() && !s.starts_with("- ") && !s.starts_with('#'))
            {
                para.push(s);
            }
            out.push(format!("<p>{}</p>", inline(&para.join(" "))));
        }
    }
    out.join("\n")
}

fn published(date: &str) -> Option<String> {
    if date.len() != 10 {
        return None;
    }
    let (y, m, d) = (
        date.get(..4)?.parse::<usize>().ok()?,
        date.get(5..7)?.parse::<usize>().ok()?,
        date.get(8..)?.parse::<usize>().ok()?,
    );
    if y == 0 || !(1..=12).contains(&m) || d == 0 || date != format!("{y:04}-{m:02}-{d:02}") {
        return None;
    }
    let leap = y.is_multiple_of(4) && (!y.is_multiple_of(100) || y.is_multiple_of(400));
    let months = [
        31,
        28 + usize::from(leap),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if d > months[m - 1] {
        return None;
    }
    let past = y - 1;
    let days =
        past * 365 + past / 4 - past / 100 + past / 400 + months[..m - 1].iter().sum::<usize>() + d;
    let week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][days % 7];
    let month = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ][m - 1];
    Some(format!("{week}, {d:02} {month} {y:04} 00:00:00 GMT"))
}

fn parse(source: &str) -> Result<Post> {
    let source = source.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut lines = source.split('\n');
    if lines.next() != Some("---") {
        return Err("文章需要 Front Matter".into());
    }
    let mut meta = HashMap::new();
    loop {
        let line = lines.next().ok_or("缺少 Front Matter 结束标记")?;
        if line == "---" {
            break;
        }
        let (k, v) = line.split_once(':').ok_or("文章字段格式无效")?;
        if k.is_empty()
            || !k
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            || meta.insert(k, v.trim()).is_some()
        {
            return Err(format!("文章字段无效或重复 · {k}"));
        }
    }
    let value = |key: &str| meta.get(key).copied().unwrap_or("").to_owned();
    let slug = value("slug");
    let title = value("title");
    let date = value("date");
    let published = published(&date).ok_or("请填写有效的 ISO 日期")?;
    if title.is_empty()
        || slug.is_empty()
        || slug.len() > 63
        || slug.starts_with('-')
        || !slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err("请填写标题和有效的英文 slug".into());
    }
    let draft = match value("draft").as_str() {
        "true" => true,
        "" | "false" => false,
        _ => return Err("draft 应为 true 或 false".into()),
    };
    let tags = value("tags")
        .split(',')
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
        .collect();
    Ok(Post {
        slug,
        title,
        date,
        published,
        description: value("description"),
        category: value("category"),
        tags,
        draft,
        html: markdown(&lines.collect::<Vec<_>>().join("\n")),
    })
}

fn list<'a>(posts: impl IntoIterator<Item = &'a Post>) -> String {
    let entries = posts
        .into_iter()
        .map(|p| {
            format!(
                r#" <li><time>{}</time>　<a href="./{}.html">{}</a><p>{}</p></li>"#,
                p.date,
                p.slug,
                escape(&p.title),
                escape(&p.description)
            )
        })
        .collect::<Vec<_>>();
    format!("<ul class=\"feed\">{}</ul>", entries.join("\n"))
}
type Files = BTreeMap<String, String>;

pub(super) fn render(c: &Site, docs: &[String]) -> Result<Files> {
    let mut files = Files::new();
    if !matches!(c.template.as_str(), "company" | "journal") || !(1..=100).contains(&c.page_size) {
        return Err("请检查项目模板和分页大小".into());
    }
    let url = url::Url::parse(&c.origin).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.origin().ascii_serialization() != c.origin {
        return Err("请填写站点源地址".into());
    }
    let company = c.template == "company";
    let home = if company { "news.html" } else { "index.html" };
    let title = escape(&c.title);
    let origin = escape(&c.origin);
    let mut posts = docs.iter().map(|s| parse(s)).collect::<Result<Vec<_>>>()?;
    let mut seen = HashSet::new();
    for p in &posts {
        if !seen.insert(&p.slug) || matches!(p.slug.as_str(), "index" | "404" | "error") {
            return Err(format!("重复页面 · {}", p.slug));
        }
    }
    posts.retain(|p| !p.draft);
    posts.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| a.slug.cmp(&b.slug)));
    if company {
        files.insert(
            "layouts/latest.html".into(),
            list(posts.iter().take(3)).replace(r#"href="./"#, r#"href="../pages/"#),
        );
    }
    let mut page = |file: &str, name: &str, body: String, desc: &str, script: &str| -> Result<()> {
        let name = escape(name);
        let desc = escape(desc);
        let text = format!(
            r#"<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>{name} · {title}</title>
  <meta name="description" content="{desc}">
  <link rel="canonical" href="{origin}/{file}">
  <link rel="alternate" type="application/rss+xml" href="{origin}/feed.xml">
  <link rel="stylesheet" href="./site.css">
</head>
<body>
<nb-include src="../layouts/site.html"></nb-include>
<main>
{body}
</main>
<nb-include src="../layouts/footer.html"></nb-include>
{script}</body>
</html>
"#
        );
        if files.insert(format!("pages/{file}"), text).is_some() {
            return Err(format!("重复页面 · {file}"));
        }
        Ok(())
    };
    let mut groups: BTreeMap<String, Vec<&Post>> = BTreeMap::new();
    for p in &posts {
        let mut topics = Vec::new();
        if !p.category.is_empty() {
            topics.push(format!("分类 · {}", p.category));
        }
        topics.extend(p.tags.iter().map(|t| format!("标签 · {t}")));
        for topic in &topics {
            groups.entry(topic.clone()).or_default().push(p);
        }
        let date = &p.date;
        let name = escape(&p.title);
        let tags = escape(&topics.join("　"));
        let html = &p.html;
        page(
            &format!("{}.html", p.slug),
            &p.title,
            format!(
                r#"<article itemscope itemtype="https://schema.org/Article">
<time itemprop="datePublished" datetime="{date}">{date}</time>
<h1 itemprop="headline">{name}</h1>
<p class="tags">{tags}</p>
<div itemprop="articleBody">{html}</div>
<a href="./{home}">返回列表</a></article>"#
            ),
            &p.description,
            "",
        )?;
    }
    let count = posts.len().div_ceil(c.page_size).max(1);
    let path = |i: usize| {
        if i == 0 {
            home.to_owned()
        } else {
            format!("page-{}.html", i + 1)
        }
    };
    for i in 0..count {
        let name = if company {
            "新闻动态"
        } else {
            "全部文章"
        };
        let mut body = format!(
            "<h1>{name}</h1>{}<nav aria-label=\"文章分页\">",
            list(posts.iter().skip(i * c.page_size).take(c.page_size))
        );
        if i > 0 {
            write!(body, r#"<a href="./{}">上一页</a>"#, path(i - 1)).unwrap();
        }
        if i + 1 < count {
            write!(body, r#"<a href="./{}">下一页</a>"#, path(i + 1)).unwrap();
        }
        page(&path(i), name, body + "</nav>", &c.description, "")?;
    }
    if !company {
        let mut topics = "<h1>分类与标签</h1>".to_owned();
        for (group, entries) in groups {
            write!(topics, "<h2>{}</h2>{}", escape(&group), list(entries)).unwrap();
        }
        page("topics.html", "分类与标签", topics, &c.description, "")?;
        page(
            "search.html",
            "搜索",
            format!(
                r#"<h1>搜索文章</h1><label>标题或摘要<input type="search"></label><output aria-live="polite"></output>{}"#,
                list(&posts)
            ),
            &c.description,
            "<script type=\"module\" src=\"../scripts/search.js\"></script>",
        )?;
    }
    let mut feed = format!(
        r#"<rss version="2.0"><channel><title>{title}</title><link>{origin}</link><description>{}</description>
"#,
        escape(&c.description)
    );
    for p in &posts {
        let link = format!("{origin}/{}.html", p.slug);
        writeln!(feed,"<item><title>{}</title><link>{link}</link><guid>{link}</guid><pubDate>{}</pubDate><description>{}</description></item>",escape(&p.title),p.published,escape(&p.description)).unwrap();
    }
    files.insert("feed.xml".into(), feed + "</channel></rss>\n");
    Ok(files)
}

pub(super) fn handle(body: &[u8]) -> Result<Value> {
    let v: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if let Some(src) = v["source"].as_str() {
        return Ok(json!(parse(src)?));
    }
    let site = serde_json::from_value(v["config"].clone()).map_err(|e| e.to_string())?;
    let docs: Vec<String> =
        serde_json::from_value(v["documents"].clone()).map_err(|e| e.to_string())?;
    Ok(json!(render(&site, &docs)?))
}

#[test]
fn collection_rejects_conflicts_and_escapes_untrusted_data() {
    let site:Site=serde_json::from_value(json!({"template":"journal","title":"A","description":"B","origin":"https://example.com","pageSize":2})).unwrap();
    let doc =
        "---\ntitle: <img src=x>\nslug: news-one\ndate: 2026-01-02\n---\n<script>unsafe</script>"
            .to_owned();
    let files = render(&site, std::slice::from_ref(&doc)).unwrap();
    assert!(files["pages/news-one.html"].contains("&lt;script&gt;"));
    assert!(!files["feed.xml"].contains("<img"));
    assert!(files["feed.xml"].contains("Fri, 02 Jan 2026"));
    assert!(render(&site, &[doc.clone(), doc]).is_err());
    assert!(published("2026-02-29").is_none());
    assert!(parse("---\ndraft: wrong\nslug: hello\ntitle: T\ndate: 2026-12-01\n---\n").is_err());
}
