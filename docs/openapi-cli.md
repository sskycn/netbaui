# Batch generation and sync with netbaui openapi

[简体中文](openapi-cli.zh-CN.md) · [Studio](dev-studio.md) · [Example batch](openapi-example/netbaui.openapi.json)

`netbaui openapi` and the standalone `netbaui-rs openapi` share one interface and exit codes. Run the same command for initial generation and incremental syncs. **Preview is the default. Only `--write` changes files.** Generation reads the named documents and never invokes business operations. Rebuild older private archives from this checkout and install the matching CLI first.

The native CLI and Studio keep the top-level `data` convention. For nested responses they follow a single `data`, `payload`, `result` or `page` wrapper alongside metadata. For example `payload.page.records` can use `payload.page.meta.count`. A numeric `total`, `totalCount` or `count` beside the collection wins over a count under `pagination` or `meta`. Detail responses use their own path, for example `data.result`. Check the generated mapping before writing. Use explicit `rows` and `total` paths for ambiguous collections. Review inferred pagination with `--list --json`. Keep application-specific protocols in your request adapter.

## Generate from direct inputs

Supply one or more local files or HTTP(S) URLs in an existing project. The CLI recognizes UTF-8 JSON and YAML by content and accepts OpenAPI 3.0, 3.1 and Swagger 2.0. Use a direct document URL. Swagger UI pages are unsupported.

```sh
netbaui openapi http://localhost:8080/v3/api-docs --list
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu --write
netbaui build
```

| Option | Behavior |
| --- | --- |
| `--list` | Report resource paths, suggested slugs, operations, inferred mappings and skipped operations with reasons. No project required |
| `--batch FILE` | Supply a batch file. Mutually exclusive with positional inputs. If both are absent, look only for `netbaui.openapi.json` beside the project configuration. Fail if missing |
| `--menu` | For direct inputs, add missing links to recognized Shell or Admin menus. Off by default. For batch input, set `menu` in the file instead |
| Default preview | Show pages, operations, fields and file changes. Validate the candidate project without modifying sources, state or published files |
| `--write` | Apply the whole batch after validation. An empty plan succeeds immediately. Publish separately with `netbaui build` |
| `--write --expect HASH` | Recompute the plan and require an exact match with the reviewed `planHash`. Use this to pin remote inputs and confirm changes to operation behavior |
| `--check` | Read-only check for pending source or mapping changes in CI |
| `--json` | Emit one structured report on stdout. Find warnings and errors in `diagnostics` |

Choose at most one of `--list`, `--write` and `--check`. `--expect` requires `--write`. The command accepts `--config` and `--ui-root`. Command-line paths resolve from the working directory and batch inputs from the batch file’s directory. Other commands never trigger generation or sync. No browser or development server is required.

## Pin the scope with a batch file

Start with the [blank workbench](app-shell.md#start-with-a-blank-workbench). Put the [batch file](openapi-example/netbaui.openapi.json), [project API](openapi-example/projects.yaml) and [team API](openapi-example/teams.json) at the project root. Either `input` can also be an HTTP(S) URL. Run these commands from the project directory with the matching CLI installed.

```sh
netbaui openapi --batch netbaui.openapi.json
netbaui openapi --write
netbaui openapi --check --json
```

To try the example from the NetbaUI checkout with its dependencies installed, create a fresh project and copy the three example files.

```sh
pnpm build
pnpm netbaui init my-admin --template shell
cp docs/openapi-example/* my-admin/
pnpm netbaui openapi --config my-admin/netbaui.config.json
pnpm netbaui openapi --config my-admin/netbaui.config.json --write
pnpm netbaui openapi --config my-admin/netbaui.config.json --check
pnpm netbaui build --config my-admin/netbaui.config.json
```

A version 1 batch has a global `menu` boolean and a nonempty `sources` array. Each source has an `input`, optional request prefix `base` and optional `pages` array. Omitting `base` preserves the existing page’s prefix. New pages default to the current origin root. The static site’s `base` is independent. Each explicit page requires a unique `slug` and nonempty `operations`. It may override `title`, `rowKey`, `rows`, `total`, `pageKey` and `sizeKey`. The CLI rejects unknown fields, empty lists, duplicate selections, combinations across resources and invalid mappings. Each page has at most one list. Row actions require a readable row key. Numbered paging with a total requires two distinct query parameters and valid collection and count paths. For example, set `"rows": "payload.entries"` for an array of objects and `"total": "meta.found"` for a numeric count. Use an empty collection path and local pagination for a root array.

[Edit the default manifest in Studio](dev-studio.md#edit-a-batch-visually). With global `menu` enabled, an explicit page may use `"menu": false` to skip its link or `"menuTitle": "Project list"` to label a new link. The default label is the page title. Labels can have up to 80 characters. Existing links remain intact. Both fields are optional version 1 extensions. Upgrade local and CI tools before using them because older CLIs reject unknown keys.

The first write generates **two pages, six operations and two menu links**. The project page selects five operations by ID. The team page selects one by method and path. The batch excludes `deleteProject`.

| Request | Generated UI and behavior |
| --- | --- |
| `GET /api/projects` | Search, table, empty state and retry. Send `page` and `limit`. Read rows and count from `items` and `total` |
| `GET /api/projects/{id}` | Fetch details by row key and display readable fields in a dialog |
| `POST /api/projects`, `PATCH /api/projects/{id}` | Create and edit forms. Seed edits from the row, validate required fields and formats and prevent duplicate submissions |
| `POST /api/projects/{id}/archive` | Collect a reason and ask for confirmation. Encode the row key and refresh after a 204 response |
| `GET /teams` | Read a root array and paginate locally |

The project supplies `request({ operation, method, path, query, body, signal })`. The page’s `can(operation, row)` controls visibility. Servers enforce authorization. Opening a generated list may send a real request. The example files provide no backend.

## Choose a list protocol

The compiler uses the mapped `sizeKey` query parameter's inclusive `minimum`, `maximum`, `enum` and valid integer `default` when present. For example, `{type: integer, enum: [3, 7, 12], default: 7}` starts at 7 and offers only those three sizes. Without an enum, the standard choices are 10, 20, 50 and 100 within the allowed range, plus the initial size. The initial fallback is 10 adjusted to fit the range. An enum prefers 10, then its smallest valid entry. A single choice hides the selector. Sizes must be positive JavaScript safe integers. Review the generated output again after changing a limit. Use an adapter for constraints such as `multipleOf` and exclusive bounds.

Each entry under `sources[].pages` can select one protocol. This example assumes an optional string query named `after`, a `limit` query and an optional token in the response.

```json
{
  "slug": "members",
  "operations": ["listMembers"],
  "rows": "data.items",
  "paging": "cursor",
  "pageKey": "after",
  "sizeKey": "limit",
  "nextCursor": "data.meta.token"
}
```

| Response | Mapping |
| --- | --- |
| Complete collection | No paging parameters. A root array uses `rows: ""`. The table slices the returned records locally. |
| Numbered pages | Use `pageKey` and `sizeKey` with `rows` and numeric `total`. The first page is 1. Set `paging` to `zero` for page 0. |
| Offset and limit | Use `paging: "offset"`, e.g. `pageKey: "offset"` and `sizeKey: "limit"`. The offset is the number of records skipped. |
| No total | For either numeric protocol use a boolean `hasMore` path in place of `total`. Navigation is sequential. |
| Opaque tokens | Set `paging: "cursor"`, `pageKey` and `nextCursor`. A fixed-size service can omit `sizeKey`. An optional `previousCursor` maps a reverse token. Otherwise Back uses the current search history. |

The first request omits the cursor. Later requests pass the token unchanged as a query value, never as a URL. Omit the next token or return null on the last page. A repeated current token, invalid count or failed request shows a retry action. A new search, filter reset or size change returns to the start. Ambiguous responses need explicit paths. The generated `ListResponse` describes mapped fields only. Non-default paging uses `_paging.js` on demand. Update Studio and CI together before using new fields in a version 1 file.

## Standalone requests

Starting in 0.13.0, CLI and Studio write standalone ESM and declarations for selected operations. A handwritten module under `src/scripts/` can reuse the same bindings as generated views without a table or DOM.

```js
import { request } from './api.js';
import { createRequests } from './generated/projects.requests.js';

const api = createRequests(request);
const controller = new AbortController();
const result = await api.listProjects({ query: { page: 1, limit: 10 }, signal: controller.signal });
console.log(result);
```

Keys are selected operation IDs or method/path strings such as `api['GET /teams']`. Supply `id` for a row. Path segments are encoded. Pass `body`, `query` and `signal` as needed and call `controller.abort()` on teardown. The adapter returns a raw envelope typed as `unknown`. The result in `Operations` describes the page projection. Validate the envelope, handle failures and enforce access on the server. Direct calls do not run the page's can callback.

## Incremental sync

In `projects.yaml`, change the prefix of all three paths from `/projects` to `/v2/projects`. Keep the operation IDs and change the `required` array on `Project` from `[name]` to `[name, ownerEmail]`. Run `netbaui openapi` again. The preview shows five selected routes changing and the new requirement on the create and edit forms. The file summary reads as follows.

```text
settings  .netbaui/studio.json
update  src/scripts/generated/projects.js
update  src/scripts/generated/projects.requests.js
update  src/scripts/generated/projects.types.d.ts
pending · 2 pages · 4 files
```

At this point `--check` exits with 2. After `--write`, the page URL, menu, project adapter and team page remain intact. Generated JavaScript describes the fields, so the HTML stays unchanged. An identical rerun produces an empty diff, leaves modification times untouched and exits with 0 under `--check`.

| Situation | Decision |
| --- | --- |
| Discovery | Group by path. Use tags as title hints. Initially select list, detail, create and edit for each resource with a list. Keep existing selections and report new operations as candidates. Apply the initial rules to new resources |
| Explicit batch | Limit generation to listed pages and operations. Allow standalone actions, deletion actions and custom operations. Removing an operation drops it from that page. Removing a page stops this batch from syncing it. Retain files, links and saved mappings |
| Renamed or moved operations | Within each source, pair operations one to one by unique `operationId`, then method and full path. Explicit selectors must resolve in the new document. IDs can follow path changes. Update literal paths manually. Resolve duplicate IDs by method and path |
| Missing selected operation, split resource or ambiguous match | Block writes. Identify unmatched entries and require a revised batch. A matching slug alone never permits replacement |
| Method, operation kind or row placement changes | Require an explicit selection, show the old and new behavior and confirm with `--write --expect HASH`. Confirmation cannot override validation errors or conflicts |
| [Dictionaries](dev-studio.md#dictionaries-and-related-apis) | Preserve compatible bindings. Linked GET lists can come from resources without pages in the same document. Sync follows operation IDs and checks the value, label and parent parameter. Manual paths stay fixed. The CLI never fetches business data |
| Changed fields | Match by location and name. Apply explicit overrides first, compatible Studio edits second and inferred defaults last. Keep labels, order, visibility and page themes. Show newly required inputs. Omit read-only fields from requests and write-only or password fields from displays |
| Description or formatting edits only | If only the document digest changes, report a settings-only change and leave generated code untouched |

Identify sources by normalized project-relative file path or a persistable full URL. Do not infer ownership across sources, colliding resource names or legacy filename-only mappings. First association of legacy records requires the explicit saved page, matching filename, digest and operations. Studio and CLI edits preserve the saved slug and source.

## Writes and navigation

| Default path | Ownership and conflict handling |
| --- | --- |
| `src/pages/<slug>/index.html`, `src/scripts/<slug>.js`, shared `src/scripts/api.js` | Create only when absent. The project maintains these files. Reject unrelated existing entries for new pages |
| `src/layouts/generated/<slug>.html`, `src/scripts/generated/<slug>.js`, `<slug>.requests.js`, `<slug>.requests.d.ts`, `src/scripts/generated/<slug>.types.d.ts`, shared `src/scripts/generated/resource.js` and optional `src/scripts/generated/_lookups.js` and `src/scripts/generated/_paging.js` | Write changed content only. If replacement would overwrite a manual edit, block the batch and list the paths |
| `src/layouts/menu.html` | Merge missing links in one patch when enabled. Append in manifest order or stable slug order for discovery. Match both `data-nb-id` and resolved target. Keep existing labels, icons and groups. Reject conflicting identities. List manual links for unknown layouts |
| `.netbaui/studio.json` | Merge version 1 pages, sources, original defaults and file digests once. Preserve unrelated pages. Commit with the sources for reproducible checks. Publication does not require this file |

The blank Shell example touches 18 distinct files, including five starter files, eleven managed files, one menu and one settings file.

## CI checks

Commit the local documents, batch configuration, generated sources and `.netbaui/studio.json` together. Using pinned local files keeps CI independent of the remote service. Run the following command in the project root.

```sh
netbaui openapi --check --json > openapi-report.json && netbaui build
```

| Exit code | Meaning |
| --- | --- |
| `0` | Clean check or successful command. A preview with pending changes also succeeds |
| `1` | Argument, input, mapping, conflict, validation or write error. Takes precedence over pending changes |
| `2` | Only `--check` returns this for pending changes. Review, write and commit locally |

`--json` prints one version 1 report. Inspect `status` (`listed`, `clean`, `pending`, `written` or `blocked`), `pages` for operations and changes, `files` for paths and before/after digests, and `diagnostics` for warnings and errors. The `selected` flag identifies included pages and operations. In text output, `+` marks selected operations, `-` marks unselected operations and `*` marks required fields. The `planHash` is `null` for discovery or when no plan could be formed.

When `requiresConfirmation` is true, review the change and supply that `planHash` to `netbaui openapi --write --expect HASH` with the same inputs and options. Changes to document digests, batch settings, project configuration, saved mappings or planned file digests invalidate the hash. Avoid automatically confirming behavior changes in CI.

## Safeguards and limits

- The CLI and Studio share native Rust code for parsing, mapping, reconciliation and generation. [Studio page designs](dev-studio.md#design-generated-pages) live in `.netbaui/studio.json`. Commit this file to keep field and button customizations when regenerating. Upgrade CI and local tools together. The CLI and Studio batch editor read the same manifest. Single-page editing works independently.
- The CLI reads each document once, deduplicates shared files and checks proposed changes together in a staging directory. It rechecks settings and targets before writing, rejecting paths outside the project, symlinks and stale plans. If a write or the final check fails, rollback restores only files that still match the attempted writes, preserving concurrent edits.
- [Studio limits](dev-studio.md#limits-and-safeguards) apply. Allow up to 4 MiB and 500 parsed operations per document, 64 operations per page and 4 MiB of saved settings. Local references and flat JSON forms are supported. External references, complex unions and uploads require manual integration. Unsupported operations produce warnings. Selecting one explicitly is an error.
- HTTP(S) requests use Studio timeouts, proxies and direct loopback reads. The CLI ignores server declarations and refuses redirects or URLs containing user information, queries or fragments. Use local copies of protected documents. Keep secrets out of paths, fields and enums.
