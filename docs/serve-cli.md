# Serving static pages and rendering HTML on request with netbaui serve

[简体中文](serve-cli.zh-CN.md) · [Native compiler](compiler-rust.md) · [Example project](serve-example/netbaui.config.json)

`netbaui serve` and `netbaui-rs serve` serve an existing release. By default all published pages are static. Add `--ssr FILE` to render selected pages using fresh JSON from your application.

With the native CLI, `release DIR --json` returns the build report after verification. `preview --check --json` and `serve --check --json` return `verified`, `base` and `files`. On failure read `code`, `severity`, `file`, `line`, `column` and `message` from the JSON `error` object. The diagnostic remains on stderr. Non-source errors use `project` at 1:1. A running listener does not accept `--json`.

## Deploy static files over SSH

Provision a canonical empty directory on a Linux host and point the static server at its `current` link. Configure the base path, error pages and compression negotiation on the host. Use a trusted release and a dedicated deployment account. Install `tar` and OpenSSH locally. The host needs a POSIX shell, `flock`, GNU tar, findutils and coreutils including `sha256sum` and `mv -T`. Verify the host key in advance. SSH uses batch mode and strict host key checking.

```sh
netbaui-rs release site
netbaui-rs deploy web:/srv/site --out-dir site --check --json
netbaui-rs deploy web:/srv/site --out-dir site --json
netbaui-rs rollback web:/srv/site "$PREVIOUS_RELEASE" --json
```

Use `[user@]host:/absolute/path`. Use a hostname or SSH alias and simple path components containing letters, digits, `_`, `-` and `.`. The local `--check` validates the target syntax, managed hashes and file list without connecting. Review `files` before uploading. Only public originals and their listed Brotli and Gzip variants are sent. This includes static previews of templates. The build manifest, private SSR plans, source tree and unmanaged files stay local. Use `serve --ssr` separately for request-time rendering.

`release` in the JSON result identifies the sorted file checksums. Save the previous successful ID as `PREVIOUS_RELEASE` before rolling back. On first install the `previous` field is empty. The host verifies the staged tree, retains revisions under `.netbaui-releases` and atomically switches `current`. Rollback verifies the stored files again. A busy, unmanaged or inconsistent destination fails closed. There is no automatic pruning, server restart or change to DNS. If SSH disconnects during activation, check the remote link before retrying.

Write [SSR templates](ssr-templates.md) in `.nbhtml` with YAML Front Matter and Razor-style expressions.

One build can serve a static guide at `/guide/` and a different HTML document for each farm at `/guide/farms/:id`. The server fetches the selected record and fills the title, heading and details before sending the response. Changing a record takes effect on the next request. The browser can follow links with JavaScript disabled.

With `--ssr FILE`, `release`, `preview --check` and `serve --check` cross-check local page links recorded in the manifest. NB7008 identifies a link to a hidden template preview with no matching route. Add an explicit route for its .html path or link to the public route instead. Verify absolute and script-generated URLs separately. Normal server startup for existing sites is unchanged.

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
| `--base /path/` | Mount a static build at its compiled prefix. With no nonempty setting, use the template manifest prefix if present, otherwise `/`. SSR requires the recorded prefix and rejects conflicting settings. |
| `--ssr FILE` | Enable only the routes in this private JSON file outside the published directory. Without it the server serves static files and never calls a data source. |
| `--check` | Validate the release, routes and required environment settings, then exit without binding a socket or contacting the application. |

Command-line settings override JSON. Resolve `--config` and `--ssr` from the working directory. Positional arguments, duplicate options and build or Studio flags are invalid. The Node wrapper forwards arguments and signals to `netbaui-rs` and returns its exit code. The server ignores the wrapper's `--ui-root`. Native deployments need only the executable, the published directory and any private route configuration. You can omit `src/`, `ui/`, Node and Cargo.

`serve` opens one read-only release. It never builds, watches, starts Studio or injects a reload script. Use `dev` for editing. Missing `netbaui-manifest.json` is a startup error with a suggestion to run `build --manifest` or set `"manifest": true`. The compiler preserves unrelated files in the output directory, so the manifest defines the public file list. The adjacent build ownership file stays on the build machine.

## Two farms, one page

Copy [the example](serve-example/) to a separate directory and run `netbaui build` there. The [project settings](serve-example/netbaui.config.json) enable the manifest and set `base` to `/guide/`. The [index](serve-example/src/pages/index.html) links to two routes. The [detail page](serve-example/src/pages/farm.nbhtml) selects a [layout](serve-example/src/layouts/guide.nbhtml) in Front Matter. The layout sets the document title. The page chooses which paragraph to show and lists each plot. Here is the heading and condition.

```html
<h1>@(Model.farm.name ?? "Farm details")</h1>
@if (Model.farm.inSeason) {
  <p>Current crop is @(Model.farm.crop ?? "unknown").</p>
} else {
  <p>Out of season</p>
}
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
| `/guide/farms/north?lang=en&campaign=summer` | One GET for [the north record](serve-example/api/farms/north/detail.json) at `/farms/north/detail.json?lang=en` | 200 with `Willow &amp; Reed` in the source of both title and heading, Pears and two plots, `East <A> · 0 ha` and `West · 12 ha` |
| `/guide/farms/south` | One GET for [the south record](serve-example/api/farms/south/detail.json) | 200 with Lake Orchard, `Out of season` and `No plots recorded` |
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

## Templates and previews

- Set an explicit `base` such as `/` or `/guide/` so CSS, script and page URLs work at any route depth. Run `check --manifest` before publishing. Each `.nbhtml` produces a static `.html` preview. It includes static parameters and explicit `??` fallbacks and skips conditions and loops.
- The compiler packs all branches and records the [template operations](ssr-templates.md#build-and-deployment) under `ssr.templates` in `netbaui-manifest.json`. Deploy this v2 SSR metadata alongside the matching previews and assets. The server verifies branches and previews before listening. Rebuild old releases after [migrating text bindings](ssr-templates.md#migrating-a-text-binding).
- While serving, each request reads a JSON object and renders only the selected branches. Text escapes `&`, `<` and `>`. Values cannot set attributes or create markup. Limits are 32 nested blocks and 10,000 iterations across all loops per request. Invalid types, unresolved required fields and iteration or output overruns return 502 before sending the page.
- The browser needs no SSR script. Keep any interactive modules outside dynamic blocks and avoid fetching the same first view on load.

## Routing and data

- Require `version: 1`, `originEnv` and a nonempty `routes` array. Reject unknown settings. Each route requires `path`, `page` and `get`. Match `path` relative to the mounted site. Resolve `page` against `pages[].html` entries with a compiled template. Remove all template previews and their index aliases from the static map in SSR mode. Require a route for each. Reject overlapping patterns, collisions with remaining static paths and routes under `/_netba/`. File order has no effect.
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

The static index and farm preview total 1,047 bytes of HTML and share 2,341 bytes of CSS before compression. The rendered north page is 695 bytes. The compact `ssr` object adds 1,478 bytes of server metadata. These pages ship no JavaScript. On one macOS ARM64 run, the native release server used 8.7 MiB of resident memory after startup and 9.6 MiB after the requests. A Node 24 client made 50 warm-up requests and 1,000 sequential GETs per URL over loopback with keep-alive and identity encoding. The in-memory test API returned the north fixture. SSR timings include this local API call. Measure again with your application and network before sizing a deployment.

| Request | Requests/s | Median | p95 |
| --- | ---: | ---: | ---: |
| JSON API only | 17,962 | 0.052 ms | 0.087 ms |
| Static index | 14,373 | 0.068 ms | 0.081 ms |
| Rendered north page | 9,028 | 0.111 ms | 0.129 ms |
