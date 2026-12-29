# Serving static pages and rendering HTML on request with netbaui serve

[简体中文](serve-cli.zh-CN.md) · [Native compiler](compiler-rust.md) · [Example project](serve-example/netbaui.config.json)

**Design proposal.** The current CLI can build the example's two static pages. The `serve` command, SSR metadata and request-time rendering described here are proposed.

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

| Option | Proposed behavior |
| --- | --- |
| `--config FILE` | Read project settings from this file or the working directory's `netbaui.config.json` if present. An explicitly selected file must exist. |
| `--out-dir DIR` | Use the published directory, relative to the config directory or the working directory without a config. Default `dist`. |
| `--host HOST`, `--port PORT` | Default `127.0.0.1:4177`. Accept ports 1–65535. Bind other interfaces explicitly. |
| `--base /path/` | Mount a static build at its compiled prefix. Empty means the root. For SSR use the recorded prefix and reject conflicting settings. |
| `--ssr FILE` | Enable only the routes in this private JSON file outside the published directory. Without it the server serves static files and never calls a data source. |
| `--check` | Validate the release, routes and required environment settings, then exit without binding a socket or contacting the application. |

Command-line settings override JSON. Resolve `--config` and `--ssr` from the working directory. Reject positional arguments, duplicate options and build or Studio flags. The Node wrapper forwards arguments and signals to `netbaui-rs` and returns its exit code. Accept the wrapper's `--ui-root` without reading UI files. The Rust server needs only its executable, the published directory and any private route configuration. Loading server settings must work without `src/`, `ui/`, Node or Cargo.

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

To try the data source today, serve only the example's `api/` directory in a separate terminal with `python3 -m http.server 9090 --bind 127.0.0.1 --directory api`. The two JSON files stand in for an application API. They ignore the query string. The current compiler produces `dist/farm.html` with fallback text. The following checks require the proposed command running on port 8080.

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

## Compile the text positions once

1. Keep layout composition, `{{nb:name}}` parameters, asset selection, URL rewriting and generation of interaction scripts at build time. For manifest builds, validate `data-nb-ssr` on native HTML elements containing one nonempty text node. Allow the document's `title`, `h1`–`h6`, `p`, `span`, `dd`, `th` and `td`. Reject nested markup, foreign or inert content and other contexts. Report the source location and field on failure. Apply the same checks in `check --manifest`.
2. After final HTML serialization and minification, use parsed text spans to record UTF-8 byte ranges in the uncompressed output. Match the validated elements and fail if a range is ambiguous. Multiple positions may read the same field. Never search for fallback strings. For this example both description values initially say `Unknown`.
3. Add an optional `ssr` object to `netbaui-manifest.json` only for annotated pages. It contains `version: 1`, the compiled `base` and `pages` keyed by output HTML path. Each value is a sorted list of `{field, start, end}` entries with an exclusive end. Use the existing `files` hash for the exact HTML bytes. Keep the top-level UI version and ordinary manifests unchanged. No API addresses or request data enter the build.
4. Deploy a trusted build. Before listening, check the manifest version, file sizes and hashes, page references and disjoint ranges at UTF-8 boundaries. SSR needs an explicit build prefix such as `/` or `/guide/` so generated CSS, script and page URLs resolve at any route depth. Reject old or missing SSR metadata with a rebuild instruction. Keep the verified page bytes immutable for the process lifetime.
5. For each request, look up dotted object keys such as `farm.name`. Accept strings, finite numbers and booleans, including zero and false. Missing or null values, arrays and objects at a leaf are data errors. Copy unchanged byte slices and escape `&`, `<` and `>` in each inserted text value. Finish the bounded response before sending headers. A value can never supply HTML, a URL, a class, an attribute or executable code.

This keeps the request path free of HTML parsing, template compilation and JavaScript execution. Version 1 covers public detail pages with fixed structure. Lists, expressions, dynamic attributes, browser hydration and authenticated data are outside this version. Existing interactive pages can keep their compiled ES modules. Application code must avoid fetching and replacing the same first view on load.

## Routing and data

- Require `version: 1`, `originEnv` and a nonempty `routes` array. Reject unknown settings. Each route requires `path`, `page` and `get`. Match `path` relative to the mounted site. Resolve `page` against `pages[].html` entries with recorded fields. Remove all annotated pages and their index aliases from the static map in SSR mode. Require a route for each. Reject overlapping patterns, collisions with remaining static paths and routes under `/_netba/`. File order has no effect.
- Match exact paths after stripping the configured base. A trailing slash selects `index.html` for static files. Unknown paths return 404. Split raw path segments and decode each once as UTF-8. Reject malformed encodings, embedded separators, NUL, dot segments and empty interior segments. Use exact manifest keys and ordinary files under the release root. Reject symlinks, directory listings and direct access to metadata or compressed variants.
- `:id` captures one segment of 1–128 ASCII letters, digits, underscores or hyphens. Placeholders must occupy whole segments and refer to named captures. Construct the upstream path from fixed segments and individually encoded values. Forward only listed query keys, once each. Omitted `query` forwards nothing. Reject duplicate allowed keys with 400. Ignore unlisted keys.
- Read `originEnv` once at startup. Require an HTTPS origin or HTTP on loopback, with no user information, path beyond `/`, query or fragment. `get` must be a single absolute path on that origin. Reject schemes, authority overrides and traversal. Never derive the origin from a request, follow redirects, forward browser headers or relay upstream headers. The application owns data selection, formatting and access control.
- Use one bounded GET per matched request, including HEAD, with no retry or shared response cache. Proposed initial limits are 3 seconds overall, 1 MiB of decoded JSON and 8 MiB of rendered HTML. Accept a 200 JSON object. Return 403 or 404 for the corresponding application response, 504 for timeout and 502 for other upstream failures or invalid data. Return a generic error page and log the route pattern, status and duration. Omit query values, headers and bodies.

## HTTP and rollout

| Case | Proposed contract |
| --- | --- |
| Static files | Reuse MIME mapping and negotiate listed Brotli, gzip and identity representations. Send `Vary: Accept-Encoding` for alternatives, `Cache-Control: no-cache` and an ETag from the selected file hash. A matching `If-None-Match` yields 304. |
| Rendered HTML | Send UTF-8 HTML, `Cache-Control: private, no-store` and identity encoding. Never reuse a template's compressed bytes, ETag or length. Disable caching on errors too. |
| Request handling | HEAD follows GET status and headers with no body. Other methods return 405 with `Allow: GET, HEAD`. Return 406 if no representation is acceptable. Invalid paths return 400. |
| Load and shutdown | Bound concurrent data requests and return 503 on saturation while continuing to serve static files. On SIGINT or SIGTERM stop accepting work, drain within a deadline, close connections and release the port. Exit 0 on clean shutdown or a successful check, 1 on invalid input, startup or fatal server errors. |

Implement the command in the Rust CLI. Share the existing MIME and encoding helpers with `dev`, keeping its preview and Studio behavior separate. Reuse the project's HTML parser, JSON support, HTTP client and server. Keep the single preview request loop free of blocking SSR work. Deploy a complete release in a fresh directory and restart to switch versions. Terminate public TLS at the deployment proxy.

For acceptance, compare the native and Node entry points, including a native launch without project sources or UI files. Test mismatched hashes, stale or overlapping ranges, base mismatches, duplicate routes, missing data, timeouts, overload and port reuse. Use simultaneous north and south requests to check isolation. Vary HTML optimization and compression. Check non-ASCII text, repeated placeholders and markup-like inputs in the raw response and in Chromium, Firefox and WebKit with scripts disabled. Verify keyboard navigation and a separate enhanced page with a single initialization. Measure static throughput, SSR latency and memory separately from application response time.
