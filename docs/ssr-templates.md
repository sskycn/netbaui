# SSR template syntax for NetbaUI

[简体中文](ssr-templates.zh-CN.md) · [Serving the example](serve-cli.md) · [Page](serve-example/src/pages/farm.nbhtml) · [Layout](serve-example/src/layouts/guide.nbhtml)

Use a `.nbhtml` page to render request data as escaped text, conditional elements and lists. Ordinary `.html` and `.htm` pages stay static.

YAML Front Matter selects the layout and supplies static parameters. Razor-style `@` expressions read the JSON for one request. The application still owns routing and data access through `netbaui.ssr.json` outside the published directory. The browser receives complete HTML without a template script or hydration.

## A farm details page

Follow the [example commands](serve-cli.md#two-farms-one-page) to build and serve the [farm guide](serve-example/). It includes [project settings](serve-example/netbaui.config.json), [private routes](serve-example/netbaui.ssr.json) and [two sample records](serve-example/api/farms/). Here is the complete `src/pages/farm.nbhtml`.

```html
---
layout: ../layouts/guide.nbhtml
title: Farm guide
lang: en
---
<nb-link href="./index.html">All farms</nb-link>
<h1>@(Model.farm.name ?? "Farm details")</h1>
@if (Model.farm.inSeason) {
  <p>Current crop is @(Model.farm.crop ?? "unknown").</p>
} else {
  <p>Out of season</p>
}
<nb-card title="Plots">
  <ul>
    @foreach (var plot in Model.farm.plots) {
      <li>@plot.name · @plot.hectares ha</li>
    } @empty {
      <li>No plots recorded</li>
    }
  </ul>
</nb-card>
@section footer {
  <p>Contact farms@@example.org</p>
}
```

The layout in `src/layouts/guide.nbhtml` can read both the static site title and the farm name for this request.

```html
<!doctype html>
<html lang="{{nb:lang}}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>@(Model.farm.name ?? "Farm details") · @Page.title</title>
</head>
<body class="nb-body">
  <main class="nb-container">@RenderBody()</main>
  <footer class="nb-container">@RenderSection("footer")</footer>
</body>
</html>
```

The compiler maps `farm.nbhtml` to `farm.html`. With `base: /guide/`, the route `/farms/:id` still issues one GET to `/farms/:id/detail.json`. These are the expected results.

| Browser request | Expected result |
| --- | --- |
| [North](serve-example/api/farms/north/detail.json) at `/guide/farms/north` | Title `Willow & Reed · Farm guide`, paragraph `Current crop is Pears.`, then `East <A> · 0 ha` and `West · 12 ha` in order |
| [South](serve-example/api/farms/south/detail.json) at `/guide/farms/south` | Title `Lake Orchard · Farm guide`, paragraph `Out of season` and just one list item, `No plots recorded`. The missing `crop` field is never read |
| Both | The footer reads `Contact farms@example.org`. The link returns to the index. No `revision`, Front Matter, template directives or initialization scripts appear in the response |

The first northern plot produces the equivalent of `<li>East &lt;A&gt; · 0 ha</li>`. The browser displays the characters `<A>` without creating a link in the list.

## Entries and Front Matter

This guide covers the default SSR mode. For `render: ssg` with a local JSON `model`, `render: csr` with a browser entry, the static `description` parameter and custom error pages, see [per-page rendering](workflow.md#per-page-rendering-and-navigation). Only SSR needs an explicit base and manifest.

- Discover `.nbhtml` entries under the project's `pages/` and retain subdirectories. Reject collisions such as `farm.nbhtml` and `farm.html`. Keep ordinary `.html` and `.htm` parsing unchanged. Both kinds of page can share a site. Reject `data-nb-ssr` anywhere in the expanded tree of a new template.
- A page can omit Front Matter. After an optional UTF-8 BOM, recognize an opening line of exactly `---` only on the first line. Require a closing line of exactly `---`. Accept LF and CRLF. Subsequent occurrences in the body are literal. Accept a single YAML mapping. Reject missing delimiters, unknown or duplicate keys, anchors, aliases, merge keys, explicit tags and non-string values. Quote text that looks like a number or boolean.
- Only pages declare Front Matter. Treat the header as data. Keep routes, upstream settings, request headers and credentials out of it. All static values must be suitable for publication.

| Field | Contract |
| --- | --- |
| `layout` | Optional local path relative to the page. Supply a fragment when present and a full HTML document otherwise. Retain the existing `src` boundary and checks for symlinks and cycles |
| `section`, `description` | Optional nonempty strings. Set `section: home` to select the App Shell menu item. Read `{{nb:section}}` and `{{nb:description}}` in the layout. The `@section` directive still supplies a slot |
| `title`, `lang` | Optional nonempty strings. The page and layout can read `@Page.title` and `@Page.lang`. The layout also receives them as existing `{{nb:title}}` and `{{nb:lang}}` parameters. Reject references to absent values at build time |

These values appear only where referenced. The layout controls the `<title>` and `lang` markup. For example, `title: "@Model.farm.name"` supplies literal text. The compiler never reparses substituted values.

## Expressions and control flow

The template syntax borrows Razor's notation for reading values, comparing them, branching and iterating over arrays. The application handles calculations, permissions and localized formatting. Reject arbitrary C#, Rust or JavaScript, `@{ ... }` code blocks, function calls, assignment, computed indexing and raw HTML output.

| Syntax | Meaning |
| --- | --- |
| `@Model.farm.name` | Read from the current JSON root object. Mixed text such as `<p>Welcome to @Model.farm.name.</p>` also works |
| `@(plot.hectares)ha` | End the expression before the literal suffix `ha` |
| `@(Model.farm.crop ?? "unknown")` | Use the literal only for a missing path or `null`. Preserve `0`, `false` and empty strings |
| `@if (Model.farm.inSeason) {` | Allow `} else if (condition) {` and `} else {`. Stop at the first match and evaluate only the selected branch |
| `@foreach (var plot in Model.farm.plots) {` | Visit elements in array order. Read the element as `@plot` or a field as `@plot.name`. The optional NetbaUI extension `} @empty {` runs once for an empty array |
| `@@`, `@* note *@` | Emit one `@` or remove a non-nesting template comment. Reject unclosed comments |

### Expression and block header grammar

```ebnf
name      = ? [A-Za-z_][A-Za-z0-9_]* ? ;
path      = name { "." name } ;
scalar    = JSON-string | JSON-number | "true" | "false" ;
output    = "@" path | "@(" path [ "??" scalar ] ")" ;
condition = [ "!" ] path | path ( "==" | "!=" ) ( scalar | "null" ) ;
header    = "@if" "(" condition ")" "{"
          | "@foreach" "(" "var" name "in" path ")" "{"
          | "@section" name "{" ;
```

- Names are case-sensitive. Keep paths contiguous with no space after `@`. Require spaces between `var`, `in` or `section` and adjacent names. Reserve directive names, `Model` and `Page` when naming loop variables.
- Start a path with `Model`, `Page` or an in-scope loop variable. Fold `Page` references into static text at build time. Conditions, collections and the left side of `??` use request data or loop variables. A variable is visible only inside its loop body. Reject shadowing, references from its own `@empty` clause and unknown names at build time.
- Traverse object keys. A missing key or `null` yields a null value that `??`, `== null` or `!= null` can handle. Accessing a field on a scalar or array is a type error. Direct output accepts only strings, finite numbers and booleans. Unhandled nulls, type errors and non-array loop sources return 502.
- A bare or negated condition requires a boolean. Compare non-null literals by value with a scalar of the same type, without coercion. Inside the loop, `plot.hectares == 0` matches numeric zero and raises a type error for the string `"0"`. Only null checks may compare objects and arrays.
- An implicit path consumes complete `.name` segments. Keep the final period in `@Model.name.`. Leave an implicit `@` literal after an ASCII letter, digit or underscore, as in `farms@example.org`. Use `@(Model.name)` adjacent to other text. Recognize `@@` and `@*` first. An entity such as `&#64;` cannot start a directive.

### HTML and layout boundaries

1. Recognize syntax in HTML text in the source before entity decoding and parameter substitution. Treat scripts, styles, HTML comments, `pre`, `code`, `textarea`, `template`, other raw text elements and foreign namespaces as literal. CSS `@media` stays intact. For a native element use a whole quoted binding such as `<p title="@Model.note" aria-label='@(Model.label ?? "Details")'>` or `<img alt="@row.label" src="./photo.png">`. Only `title`, `aria-label` and image `alt` are supported. No interpolation in URLs, event handlers, styles, classes, tag names, component arguments or literal contexts. Attribute values escape both quotes as well as text metacharacters. Use matching build and serve binaries. Earlier verifiers reject the new placement. Keep `{{nb:…}}` for static parameters.
2. Allow direct text interpolation in the document's `head > title` and in `h1`–`h6`, `p`, `span`, `dd`, `th`, `td` and `li`. Text may sit beside markup. Escape `&`, `<` and `>` once when writing data. Never reparse the result. Use a `<span>` for text in other body elements.
3. Put each block header, `}`, `} else {`, `} else if (…) {` or `} @empty {` on its own line. Allow indentation and omit the directive line from output. Each arm contains complete sibling elements under one parent. Reject boundaries crossing elements, files or slots. Put row loops inside an explicit `<tbody>`. Close the innermost open block first.
4. Lower `layout` to `nb-layout` at build time. A top-level `@section footer {` in the page supplies a direct `<nb-slot name="footer">`. Remaining content supplies the default slot. A `.nbhtml` layout uses `@RenderBody()` and `@RenderSection("footer")` in whole child positions as reserved directives for default and named outlets. Require exactly one default outlet. A missing named input leaves an empty outlet. Reject duplicate inputs, duplicate outlets and unused sections.
5. A plain `.html` layout can use existing `nb-slot` outlets. Keep `nb-include` and `nb-use` for static HTML fragments at build time. Reject scripts, interactive initializers and ID references crossing dynamic block boundaries. Loops also prohibit fixed or generated `id` values. Repeat these checks after expanding components to prevent duplicate IDs and broken labels.

Allow `@section` only at the top level of pages declaring a layout. Keep layout outlets outside conditions and loops. The compiler can diagnose these mistakes without fetching any data.

| Invalid source | Build diagnostic and suggested change |
| --- | --- |
| `<a href="@Model.url">` | Request data cannot set URLs. Use a static link with a dynamic label, such as `<a href="./index.html"><span>@Model.farm.name</span></a>` |
| `@Model.farm.name.trim()` | Method calls are invalid. Return a formatted field from the application |
| `@plot.name` inside `@empty` | An empty array has no current item. Write a message in the empty branch |

## Build and deployment

Set an explicit `base` such as `/` or `/guide/` and enable `"manifest": true` or pass `--manifest`. Run these commands in the [example directory](serve-example/) with the CLI installed.

```sh
netba ui check --manifest
netba ui build --manifest
export FARM_API_ORIGIN=http://127.0.0.1:9090
netba ui serve --ssr netbaui.ssr.json --check
```

1. **Validate the source.** Project `check` and `build` process the same syntax. Single-file `compile` rejects `.nbhtml`. The compiler expands static parameters, layouts, slots and components, then checks that interpolation and block boundaries survive HTML parsing and packing. Reserve `__nb_ssr_` for internal markers. Source locations count the header and use one-based lines and UTF-16 columns.
2. **Review the preview.** The build collects assets from all branches. `dist/farm.html` contains static content, including `Page` values. Request fields show their explicit `??` fallback or empty text. The preview skips entire conditions and loops, including `else` and `@empty`. Both `dev` and static serving without `--ssr` show this preview. Its title is `Farm details · Farm guide`.
3. **Publish one complete release.** For builds containing templates, `netbaui-manifest.json` contains `ssr.version` 2, `ssr.base` and `ssr.templates` keyed by output path. Each template stores packed HTML with markers, typed operations and a hash. The normal file hashes cover previews and assets. Treat all fragments and field names as public. Keep the separate `netbaui.ssr.json` at `version: 1` outside the published directory.
4. **Verify and serve.** The last command checks route coverage, file hashes, operation nesting, variable scope and HTML context in all branches, and reproduces each preview byte for byte. It does not contact the API. Start the [example API](serve-cli.md#two-farms-one-page) and drop `--check` to listen. In SSR mode the server removes template previews and their aliases from static serving. Requests share a verified plan and keep their own data, loop variables and output. They never parse HTML or execute template source.

A template can nest up to 32 blocks. Each request may iterate over 10,000 items in total, including iterations with no output. Exceeding this limit or 8 MiB of HTML returns 502 before sending any partial result. The [HTTP contract](serve-cli.md#routing-and-data) also limits upstream JSON to 1 MiB and the data request to 3 seconds. Dynamic responses use `Cache-Control: private, no-store`.

## Migrating a text binding

Rename `farm.html` to `farm.nbhtml`, remove `data-nb-ssr` and rebuild. The output path in the private route stays `farm.html`. The server rejects v1 SSR manifests. Ordinary HTML treats the old attribute as inert. A template containing it fails to build.

Use `<h1>@Model.farm.name</h1>` for a required value or `<h1>@(Model.farm.name ?? "Farm details")</h1>` to show fallback text both in previews and when the API omits the name. Ask the application to expose keys such as `display-name` as `displayName`. Paths use the identifiers defined above.
