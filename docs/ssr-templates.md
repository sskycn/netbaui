# SSR template syntax for NetbaUI

[简体中文](ssr-templates.zh-CN.md) · [Current SSR guide](serve-cli.md) · [Page](ssr-template-example/src/pages/farm.nbhtml) · [Layout](ssr-template-example/src/layouts/guide.nbhtml)

**Design proposal. The current CLI does not implement this syntax.** Keep `data-nb-ssr` for fixed pages that only need text substitution. Use the proposed `.nbhtml` format when data changes the page structure, such as whether to show a crop or how many plots to list.

YAML Front Matter selects the layout and supplies static parameters. Razor-style `@` expressions read the JSON for one request. The application still owns routing and data access through `netbaui.ssr.json` outside the published directory. The browser receives complete HTML without a template script or hydration.

## A farm details page

In the [existing example](serve-example/), replace `src/pages/farm.html` with `src/pages/farm.nbhtml`, add the [layout](ssr-template-example/src/layouts/guide.nbhtml) and replace both farms' `detail.json` files with the [sample records](ssr-template-example/api/farms/). Keep the index, [project settings](serve-example/netbaui.config.json) and [private routes](serve-example/netbaui.ssr.json). The complete page would look like this.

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

The compiler would map `farm.nbhtml` to `farm.html`. With `base: /guide/`, the route `/farms/:id` still issues one GET to `/farms/:id/detail.json`. These are the expected results.

| Browser request | Expected result |
| --- | --- |
| [North](ssr-template-example/api/farms/north/detail.json) at `/guide/farms/north` | Title `Willow & Reed · Farm guide`, paragraph `Current crop is Pears.`, then `East <A> · 0 ha` and `West · 12 ha` in order |
| [South](ssr-template-example/api/farms/south/detail.json) at `/guide/farms/south` | Title `Lake Orchard · Farm guide`, paragraph `Out of season` and just one list item, `No plots recorded`. The missing `crop` field is never read |
| Both | The footer reads `Contact farms@example.org`. The link returns to the index. No `revision`, Front Matter, template directives or initialization scripts appear in the response |

The first northern plot produces the equivalent of `<li>East &lt;A&gt; · 0 ha</li>`. The browser displays the characters `<A>` without creating a link in the list.

## Entries and Front Matter

- Discover `.nbhtml` entries under the project's `pages/` and retain subdirectories. Reject collisions such as `farm.nbhtml` and `farm.html`. Keep ordinary `.html` and `.htm` parsing unchanged. Both kinds of page can share a site. Reject `data-nb-ssr` anywhere in the expanded tree of a new template.
- A page can omit Front Matter. After an optional UTF-8 BOM, recognize an opening line of exactly `---` only on the first line. Require a closing line of exactly `---`. Accept LF and CRLF. Subsequent occurrences in the body are literal. Accept a single YAML mapping. Reject missing delimiters, unknown or duplicate keys, anchors, aliases, merge keys, explicit tags and non-string values. Quote text that looks like a number or boolean.
- Only pages declare Front Matter. Treat the header as data. Keep routes, upstream settings, request headers and credentials out of it. All static values must be suitable for publication.

| Field | Contract |
| --- | --- |
| `layout` | Optional local path relative to the page. Supply a fragment when present and a full HTML document otherwise. Retain the existing `src` boundary and checks for symlinks and cycles |
| `title`, `lang` | Optional nonempty strings. The page and layout can read `@Page.title` and `@Page.lang`. The layout also receives them as existing `{{nb:title}}` and `{{nb:lang}}` parameters. Reject references to absent values at build time |

These values appear only where referenced. The layout controls the `<title>` and `lang` markup. For example, `title: "@Model.farm.name"` supplies literal text. The compiler never reparses substituted values.

## Expressions and control flow

The proposed language borrows Razor's notation for reading values, comparing them, branching and iterating over arrays. The application handles calculations, permissions and localized formatting. Reject arbitrary C#, Rust or JavaScript, `@{ ... }` code blocks, function calls, assignment, computed indexing and raw HTML output.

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

1. Recognize syntax in HTML text in the source before entity decoding and parameter substitution. Treat scripts, styles, HTML comments, `pre`, `code`, `textarea`, `template`, other raw text elements and foreign namespaces as literal. CSS `@media` stays intact. Reject bindings in tag names, attribute names or values and component parameters, including `href`, `class`, `style` and handlers. Keep `{{nb:…}}` for static parameters.
2. Allow direct text interpolation in the document's `head > title` and in `h1`–`h6`, `p`, `span`, `dd`, `th`, `td` and `li`. Text may sit beside markup. Escape `&`, `<` and `>` once when writing data. Never reparse the result. Use a `<span>` for text in other body elements.
3. Put each block header, `}`, `} else {`, `} else if (…) {` or `} @empty {` on its own line. Allow indentation and omit the directive line from output. Each arm contains complete sibling elements under one parent. Reject boundaries crossing elements, files or slots. Put row loops inside an explicit `<tbody>`. Close the innermost open block first.
4. Lower `layout` to `nb-layout` at build time. A top-level `@section footer {` in the page supplies a direct `<nb-slot name="footer">`. Remaining content supplies the default slot. A `.nbhtml` layout uses `@RenderBody()` and `@RenderSection("footer")` in whole child positions as reserved directives for default and named outlets. Require exactly one default outlet. A missing named input leaves an empty outlet. Reject duplicate inputs, duplicate outlets and unused sections.
5. A plain `.html` layout can use existing `nb-slot` outlets. Keep `nb-include` and `nb-use` for static HTML fragments at build time. Reject scripts, interactive initializers and ID references crossing dynamic block boundaries. Loops also prohibit fixed or generated `id` values. Repeat these checks after expanding components to prevent duplicate IDs and broken labels.

Allow `@section` only at the top level of pages declaring a layout. Keep layout outlets outside conditions and loops. The compiler can diagnose these mistakes without fetching any data.

| Invalid source | Build diagnostic and suggested change |
| --- | --- |
| `<a href="@Model.url">` | Request data cannot set attributes. Use a static link with a dynamic label, such as `<a href="./index.html"><span>@Model.farm.name</span></a>` |
| `@Model.farm.name.trim()` | Method calls are invalid. Return a formatted field from the application |
| `@plot.name` inside `@empty` | An empty array has no current item. Write a message in the empty branch |

## Build and deployment

The existing `ssr.version: 1` byte ranges cover fixed text. A loop repeats a region and a conditional can skip one. Retain the range format and record additional rendering steps only for the new templates.

1. **Check source.** New templates require project mode with an explicit `base` and either `manifest: true` or `--manifest`. Reject `.nbhtml` in single-file `compile`. Run the same checks for `check` and `build`. Reuse the existing YAML parser dependency and HTML parser. Mark expressions and block boundaries before expanding layouts, slots and components. Verify that parsing and optimization preserve expected parents and order. Avoid global regex replacement in HTML. Report original files, one-based lines and UTF-16 columns, counting the header and retaining the include chain.
2. **Build static assets.** Collect styles and assets across all branches and rewrite links. Keep closing tags and text boundaries intact across dynamic regions. Represent the final output with four kinds of steps for static HTML, escaped text, a conditional and array iteration. Parse paths and conditions at build time. Use child lists for nested steps. Send none of these steps to the browser.
3. **Produce a preview.** Generate `dist/farm.html` from the same steps. Render static content and `Page` normally. For data output use an explicit `??` fallback or empty text. Skip entire conditions and loops including `else` and `@empty`. A missing request should never imply an empty list. Both `dev` and static serving without `--ssr` show this preview. Its title in the example is `Farm details · Farm guide`.
4. **Record and verify.** Keep v1 for sites with legacy fields alone. For builds with new templates, set `ssr.version` in `netbaui-manifest.json` to 2. Keep `base` and `pages` and add `templates` keyed by output path for these steps. The two page maps must have disjoint keys. File hashes cover the preview and assets. Treat all static fragments and field names in the manifest as public. Keep the private route file at `version: 1`.
5. **Start and serve.** Use `serve --ssr netbaui.ssr.json --check` to verify versions, files, route coverage, scope, nesting and every interpolation's HTML context offline. Reproduce the preview and compare it with the file. Check structure in all branches, including those absent from the preview. Reject unknown steps or versions. In SSR mode remove both kinds of rendered page and their aliases from the static map. Reuse verified read-only steps with a separate JSON record, loop bindings and output buffer per request. No request parses HTML or executes template source.

Keep the [current data and HTTP contract](serve-cli.md), including a 3-second upstream timeout, 1 MiB JSON and 8 MiB HTML limits, HEAD handling and `private, no-store` for dynamic responses. Proposed initial limits are 32 nested blocks and 10,000 total iterations per request across all loops, including iterations that emit nothing. Reject excessive depth during the build. Fail the request with 502 before sending headers if it exceeds the iteration or output limit.

## Migration and acceptance

Replace `<h1 data-nb-ssr="farm.name">Farm details</h1>` with `<h1>@Model.farm.name</h1>` to keep strict request-time checks for missing values. Choosing `?? "Farm details"` as in the example supplies preview text and also permits a successful response when the API omits the name. Choose this behavior explicitly when migrating.

Legacy paths can use keys with hyphens, non-ASCII letters or leading digits. The proposed syntax accepts only the identifiers above. For fields such as `farm.display-name`, keep the old page or have the application also supply `displayName`. Never rename keys automatically.

| Scope | Suggested checks |
| --- | --- |
| Source | BOM, CRLF, duplicate keys, layout outside the root, unclosed blocks, blocks crossing elements, scope errors, attribute bindings and duplicate IDs. Preserve the last successful build on failure |
| Data | Both samples, nested arrays, missing and `null` values, `0`, `false`, empty strings and arrays, type mismatches, Unicode and markup in text. Concurrent requests for different farms stay isolated |
| Release | v1 sites, mixed sites, previews without SSR, missing routes, corrupt branches, HTML packing modes and precompression. In SSR mode prevent direct access to previews or compressed copies |
| Browser | With scripts off in Chromium, Firefox and WebKit check the title, list, escaped text, return link and keyboard navigation. Measure manifest growth, initial transfer, startup memory and rendering latency |
