# Serving static pages and rendering HTML on request with netbaui serve

[简体中文](serve-cli.zh-CN.md) · [Native compiler](compiler-rust.md) · [Example project](serve-example/netbaui.config.json)

`netbaui serve` and `netbaui-rs serve` serve an existing release. By default all published pages are static. Add `--ssr FILE` to render selected pages using fresh JSON from your application.

See the [SSR template proposal](ssr-templates.md) for the planned Razor-style syntax and YAML Front Matter. The commands below use the current `data-nb-ssr` syntax.

One build can serve a static guide at `/guide/` and a different HTML document for each farm at `/guide/farms/:id`. The server fetches the selected record and fills the title, heading and details before sending the response. Changing a record takes effect on the next request. The browser can follow links with JavaScript disabled.

## Command

```sh
netbaui build --manifest
netbaui serve
```

For a site with server-side rendering (SSR), start the same build with an explicit route file. Run only one listener on each port.

```sh
export FARM_API_ORIGIN=http://127.0.0.1:9090
netbaui serve --ssr netbaui.ssr.json --check
netbaui serve --ssr netbaui.ssr.json --port 8080
```

| Option | Behavior |
| --- | --- |
| `--config FILE` | Read project settings from this file or the working directory's `netbaui.config.json` if present. An explicitly selected file must exist. |
| `--out-dir DIR` | Use the published directory, relative to the config directory or the working directory without a config. Default `dist`. |
| `--host HOST`, `--port PORT` | Default `127.0.0.1:4177`. Accept ports 1–65535. Bind other interfaces explicitly. |
| `--base /path/` | Mount a static build at its compiled prefix. Empty means the root. For SSR use the recorded prefix and reject conflicting settings. |
| `--ssr FILE` | Enable only the routes in this private JSON file outside the published directory. Without it the server serves static files and never calls a data source. |
| `--check` | Validate the release, routes and required environment settings, then exit without binding a socket or contacting the application. |

Command-line settings override JSON. Resolve `--config` and `--ssr` from the working directory. Positional arguments, duplicate options and build or Studio flags are invalid. The Node wrapper forwards arguments and signals to `netbaui-rs` and returns its exit code. The server ignores the wrapper's `--ui-root`. Native deployments need only the executable, the published directory and any private route configuration. You can omit `src/`, `ui/`, Node and Cargo.

`serve` opens one read-only release. It never builds, watches, starts Studio or injects a reload script. Use `dev` for editing. Missing `netbaui-manifest.json` is a startup error with a suggestion to run `build --manifest` or set `"manifest": true`. The compiler preserves unrelated files in the output directory, so the manifest defines the public file list. The adjacent build ownership file stays on the build machine.

## Two farms, one page

Copy [the example](serve-example/) to a separate directory and run `netbaui build` there. The [project settings](serve-example/netbaui.config.json) enable the manifest and set `base` to `/guide/`. The [index](serve-example/src/pages/index.html) links to two routes. The [detail page](serve-example/src/pages/farm.html) contains ordinary fallback text.

```html
<title data-nb-ssr="farm.name">Farm details</title>
```

```html
<h1 data-nb-ssr="farm.name">Farm details</h1>
<nb-card title="Growing season">
  <dl>
    <dt>Crop</dt>
    <dd data-nb-ssr="farm.crop">Unknown</dd>
    <dt>Area (ha)</dt>
    <dd data-nb-ssr="farm.hectares">Unknown</dd>
  </dl>
</nb-card>
```

The application supplies [netbaui.ssr.json](serve-example/netbaui.ssr.json).

```json
{
  "version": 1,
  "originEnv": "FARM_API_ORIGIN",
  "routes": [
    {
      "path": "/farms/:id",
      "page": "farm.html",
      "get": "/farms/:id/detail.json",
      "query": ["lang"]
    }
  ]
}
```

From the copy of the example, start the fixture API in a separate terminal. The two JSON files ignore the query string. Python is only used for this demo.

```sh
python3 -m http.server 9090 --bind 127.0.0.1 --directory api
```

Run the SSR commands above from the same directory. Open [the guide](http://127.0.0.1:8080/guide/) or inspect the responses from another terminal.

```sh
curl -i 'http://127.0.0.1:8080/guide/farms/north?lang=en&campaign=summer'
curl -i http://127.0.0.1:8080/guide/farms/south
curl -I http://127.0.0.1:8080/guide/farms/missing
```

| Browser request | Server work | Expected response |
| --- | --- | --- |
| `/guide/` | Read `index.html` locally | 200 with links to both farms |
| `/guide/farms/north?lang=en&campaign=summer` | One GET for [the north record](serve-example/api/farms/north/detail.json) at `/farms/north/detail.json?lang=en` | 200 with `Willow &amp; Reed` in the source of both title and heading, Pears and 12 in the details |
| `/guide/farms/south` | One GET for [the south record](serve-example/api/farms/south/detail.json) | 200 with Lake Orchard, Peaches and 8 |
| `/guide/farms/missing` | Upstream returns 404 | 404, including on HEAD |
| `/guide/farm.html`, `/guide/farm.html.br` | No public file for the SSR page or its variants in SSR mode | 404 without an upstream call |

Change a record and repeat the request without rebuilding. The response must contain the new values and omit `revision`, the upstream URL and the JSON payload. The browser loads the document and its stylesheet only. With static serving alone, `/guide/farm.html` shows the fallback text and the two dynamic links return 404. Treat fallback text and field names as public.

### Run from the source checkout

To try the example without installing the CLI, run `python3 -m http.server 9090 --bind 127.0.0.1 --directory docs/serve-example/api` from the repository root. In a second terminal at the same root, run the following commands. The build resolves `--out-dir` relative to the project file. The server runs without that file and reads `/guide/` from the manifest.

```sh
pnpm build
pnpm netbaui build --config docs/serve-example/netbaui.config.json --out-dir ../../test-results/serve-site
export FARM_API_ORIGIN=http://127.0.0.1:9090
pnpm netbaui serve --out-dir test-results/serve-site --ssr docs/serve-example/netbaui.ssr.json --check
pnpm netbaui serve --out-dir test-results/serve-site --ssr docs/serve-example/netbaui.ssr.json --port 8080
```

## Text bindings

- Set an explicit `base` such as `/` or `/guide/` at build time so generated CSS, script and page URLs work at any route depth. Use `check --manifest` to validate source locations before publication.
- Place `data-nb-ssr` on the document's `title`, `h1`–`h6`, `p`, `span`, `dd`, `th` or `td`. Supply one nonempty text node. Nested markup, foreign elements and inert templates are invalid. Use dotted JSON object keys consisting of letters, digits, underscores or hyphens. Values can be strings, finite numbers and booleans, including zero and false. Missing or null values, arrays and objects at a leaf cause a 502.
- Layouts, `{{nb:name}}` parameters, URL rewrites and interaction scripts are resolved during compilation. After minification, the compiler records the exact UTF-8 text ranges. Two fields can share fallback text and several elements can display one field.
- Only annotated builds with a manifest get an `ssr` object in `netbaui-manifest.json`. It contains `version: 1`, `base` and `pages` keyed by HTML output path. The sorted `{field, start, end}` ranges use uncompressed bytes and an exclusive end. Keep this metadata and the `files` hashes together. Before listening the server verifies the release. In SSR mode it checks the ranges against the published elements and retains those page bytes.
- On each request the server copies unchanged slices and inserts text with `&`, `<` and `>` escaped. The size check completes before any headers are sent. Values cannot create HTML, URLs, classes, attributes or executable code.

This keeps the request path free of HTML parsing, template compilation and JavaScript execution. Version 1 covers public detail pages with fixed structure. Lists, expressions, dynamic attributes, browser hydration and authenticated data are outside this version. Existing interactive pages can keep their compiled ES modules. Application code must avoid fetching and replacing the same first view on load.

## Routing and data

- Require `version: 1`, `originEnv` and a nonempty `routes` array. Reject unknown settings. Each route requires `path`, `page` and `get`. Match `path` relative to the mounted site. Resolve `page` against `pages[].html` entries with recorded fields. Remove all annotated pages and their index aliases from the static map in SSR mode. Require a route for each. Reject overlapping patterns, collisions with remaining static paths and routes under `/_netba/`. File order has no effect.
- Match exact paths after stripping the configured base. A trailing slash selects `index.html` for static files. Unknown paths return 404. Split raw path segments and decode each once as UTF-8. Reject malformed encodings, embedded separators, NUL, dot segments and empty interior segments. Use exact manifest keys and ordinary files under the release root. Reject symlinks, directory listings and direct access to metadata or compressed variants.
- `:id` captures one segment of 1–128 ASCII letters, digits, underscores or hyphens. Placeholders must occupy whole segments and refer to named captures. Construct the upstream path from fixed segments and individually encoded values. Forward only listed query keys, once each. Omitted `query` forwards nothing. Reject duplicate allowed keys with 400. Ignore unlisted keys.
- Read `originEnv` once at startup. Require an HTTPS origin or HTTP on loopback, with no user information, path beyond `/`, query or fragment. `get` must be a single absolute path on that origin. Reject schemes, authority overrides and traversal. Never derive the origin from a request, follow redirects, forward browser headers or relay upstream headers. The application owns data selection, formatting and access control.
- Each matched request, including HEAD, makes one direct GET without forwarding proxy settings or sharing a response cache. The data request has a 3 second timeout. Return a 200 JSON object within 1 MiB. Rendered HTML is limited to 8 MiB. The server preserves upstream 403 and 404, returns 504 on timeout and 502 for other upstream failures or invalid data. Logs contain the route pattern, status and duration and omit query values, headers and bodies.

## HTTP and rollout

| Case | Behavior |
| --- | --- |
| Static files | Reuse MIME mapping and negotiate listed Brotli, gzip and identity representations. Send `Vary: Accept-Encoding` for alternatives, `Cache-Control: no-cache` and an ETag from the selected file hash. A matching `If-None-Match` yields 304. |
| Rendered HTML | Send UTF-8 HTML, `Cache-Control: private, no-store` and identity encoding. Never reuse a template's compressed bytes, ETag or length. Disable caching on errors too. |
| Request handling | HEAD follows GET status and headers with no body. Other methods return 405 with `Allow: GET, HEAD`. Return 406 if no representation is acceptable. Invalid paths return 400. |
| Load and shutdown | Eight workers render pages with room for another eight queued requests. Overflow returns 503. Four separate workers serve static files and dispatch requests. SIGINT or SIGTERM stops new work and allows up to four seconds to drain. A clean shutdown or successful check exits 0. Input, startup or fatal server errors exit 1. |

Only deploy trusted releases. Static files are streamed from disk, so keep the published directory read-only for the process lifetime. Deploy to a fresh directory, validate with `serve --check` using the same options and restart to switch releases. Terminate public TLS at the deployment proxy.

## Example measurements

The two farm pages total 1,172 bytes of HTML and share 2,341 bytes of CSS before compression. They ship no JavaScript. On one macOS ARM64 run, the native release server used 8.3 MiB of resident memory after startup and 9.2 MiB after the requests. A Node 24 client made 50 warm-up requests and 1,000 sequential GETs per URL over loopback with keep-alive and identity encoding. The in-memory test API returned the north fixture. SSR timings include this local API call. Measure again with your application and network before sizing a deployment.

| Request | Requests/s | Median | p95 |
| --- | ---: | ---: | ---: |
| JSON API only | 15,784 | 0.056 ms | 0.108 ms |
| Static index | 12,679 | 0.077 ms | 0.094 ms |
| Rendered north page | 8,771 | 0.114 ms | 0.151 ms |
