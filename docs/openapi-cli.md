# Batch generation and sync with netbaui openapi

[简体中文](openapi-cli.zh-CN.md) · [Studio](dev-studio.md) · [Example batch](openapi-example/netbaui.openapi.json)

**Design proposal. This command is not implemented yet.** Today, you can import the example documents individually in Studio. The proposed `netbaui openapi` and `netbaui-rs openapi` commands share one interface. Run the same command for initial generation and subsequent syncs. Preview by default and write explicitly. Generation reads the named documents and never invokes business operations.

## Generate from direct inputs

Supply one or more local files or HTTP(S) URLs in an existing project. Detect UTF-8 JSON and YAML by content. Support OpenAPI 3.0, 3.1 and Swagger 2.0. Use a direct document URL. Swagger UI pages are unsupported.

```sh
netbaui openapi http://localhost:8080/v3/api-docs --list
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu --write
netbaui build
```

| Option | Proposed behavior |
| --- | --- |
| `--list` | Report resource paths, suggested slugs, operations, inferred mappings and skipped operations with reasons. No project required |
| `--batch FILE` | Supply a batch file. Mutually exclusive with positional inputs. If both are absent, look only for `netbaui.openapi.json` beside the project configuration. Fail if missing |
| `--menu` | For direct inputs, add missing links to recognized Shell or Admin menus. Off by default. For batch input, set `menu` in the file instead |
| Default preview | Show pages, operations, fields and file changes. Validate the candidate project without modifying sources, state or published files |
| `--write` | Apply the whole batch after validation. An empty plan succeeds immediately. Publish separately with `netbaui build` |
| `--write --expect HASH` | Recompute the plan and require an exact match with the reviewed `planHash`. Use this to pin remote inputs and confirm changes to operation behavior |
| `--check` | Read-only check for pending source or mapping changes in CI |
| `--json` | Emit one structured report on stdout. Send progress to stderr |

Choose at most one of `--list`, `--write` and `--check`. Require `--write` for `--expect`. Keep `--config` and `--ui-root`. Resolve command-line paths from the working directory and batch inputs from the batch file’s directory. Other commands never trigger generation or sync. No browser or development server is required.

## Pin the scope with a batch file

Start with the [blank workbench](app-shell.md#start-with-a-blank-workbench). Put the [batch file](openapi-example/netbaui.openapi.json), [project API](openapi-example/projects.yaml) and [team API](openapi-example/teams.json) at the project root. Either `input` can also be an HTTP(S) URL. Proposed usage follows.

```sh
netbaui openapi --batch netbaui.openapi.json
netbaui openapi --write
netbaui openapi --check --json
```

A version 1 batch has a global `menu` boolean and a nonempty `sources` array. Each source has an `input`, optional request prefix `base` and optional `pages` array. Omitting `base` preserves the existing page’s prefix. New pages default to the current origin root. The static site’s `base` is independent. Each explicit page requires a unique `slug` and nonempty `operations`. It may override `title`, `rowKey`, `rows`, `total`, `pageKey` and `sizeKey`. Reject unknown fields, empty lists, duplicate selections, combinations across resources and invalid mappings. Each page has at most one list. Row actions require a readable row key. Server paging requires two distinct query parameters and valid collection and count paths.

The first run should generate **two pages, six operations and two menu links**. The project page selects five operations by ID. The team page selects one by method and path. The batch excludes `deleteProject`.

| Request | Generated UI and behavior |
| --- | --- |
| `GET /api/projects` | Search, table, empty state and retry. Send `page` and `limit`. Read rows and count from `items` and `total` |
| `GET /api/projects/{id}` | Fetch details by row key and display readable fields in a dialog |
| `POST /api/projects`, `PATCH /api/projects/{id}` | Create and edit forms. Seed edits from the row, validate required fields and formats and prevent duplicate submissions |
| `POST /api/projects/{id}/archive` | Collect a reason and ask for confirmation. Encode the row key and refresh after a 204 response |
| `GET /teams` | Read a root array and paginate locally |

The project supplies `request({ operation, method, path, query, body, signal })`. The page’s `can(operation, row)` controls visibility. Servers enforce authorization. Opening a generated list may send a real request. The example files provide no backend.

## Incremental sync

In `projects.yaml`, change the prefix of all three paths from `/projects` to `/v2/projects`. Keep the operation IDs and change the `required` array on `Project` from `[name]` to `[name, ownerEmail]`. Running `netbaui openapi` again should preview these changes.

```text
projects   5 paths changed, ownerEmail required for create and edit
teams      unchanged
update     src/scripts/generated/projects.js
update     .netbaui/studio.json
```

At this point `--check` exits with 2. After `--write`, the page URL, menu, project adapter and team page remain intact. Generated JavaScript describes the fields, so the HTML stays unchanged. An identical rerun should produce an empty diff, leave modification times untouched and exit with 0 under `--check`.

| Situation | Decision |
| --- | --- |
| Discovery | Group by path. Use tags as title hints. Initially select list, detail, create and edit for each resource with a list. Keep existing selections and report new operations as candidates. Apply the initial rules to new resources |
| Explicit batch | Limit generation to listed pages and operations. Allow standalone actions, deletion actions and custom operations. Removing an operation drops it from that page. Removing a page stops this batch from syncing it. Retain files, links and saved mappings |
| Renamed or moved operations | Within each source, pair operations one to one by unique `operationId`, then method and full path. Explicit selectors must resolve in the new document. IDs can follow path changes. Update literal paths manually. Resolve duplicate IDs by method and path |
| Missing selected operation, split resource or ambiguous match | Block writes. Identify unmatched entries and require a revised batch. A matching slug alone never permits replacement |
| Method, operation kind or row placement changes | Require an explicit selection, show the old and new behavior and confirm with `--write --expect HASH`. Confirmation cannot override validation errors or conflicts |
| Changed fields | Match by location and name. Apply explicit overrides first, compatible Studio edits second and inferred defaults last. Keep labels, order, visibility and page themes. Show newly required inputs. Omit read-only fields from requests and write-only or password fields from displays |
| Description or formatting edits only | If only the document digest changes, report a settings-only change and leave generated code untouched |

Identify sources by normalized project-relative file path or a persistable full URL. Do not infer ownership across sources, colliding resource names or legacy filename-only mappings. First association of legacy records requires the explicit saved page, matching filename, digest and operations. Studio and CLI edits preserve the saved slug and source.

## Writes and navigation

| Default path | Ownership and conflict handling |
| --- | --- |
| `src/pages/<slug>/index.html`, `src/scripts/<slug>.js`, shared `src/scripts/api.js` | Create only when absent. The project maintains these files. Reject unrelated existing entries for new pages |
| `src/layouts/generated/<slug>.html`, `src/scripts/generated/<slug>.js`, shared `src/scripts/generated/resource.js` | Write changed content only. If replacement would overwrite a manual edit, block the batch and list the paths |
| `src/layouts/menu.html` | Merge missing links in one patch when enabled. Append in manifest order or stable slug order for discovery. Match both `data-nb-id` and resolved target. Keep existing labels, icons and groups. Reject conflicting identities. List manual links for unknown layouts |
| `.netbaui/studio.json` | Merge version 1 pages, sources, original defaults and file digests once. Preserve unrelated pages. Commit with the sources for reproducible checks. Publication does not require this file |

The blank Shell example should touch 12 distinct files, including five starter files, five managed files, one menu and one settings file.

## CI and implementation constraints

- **Exit codes** are 0 for success and 1 for argument, input, mapping, conflict or write errors. Only `--check` returns 2 for pending changes. Errors take precedence. Use pinned local documents in CI and run `netbaui build` separately.
- **JSON reports** contain `version`, `status`, `planHash`, `pages`, `files` and `diagnostics`. Use `listed`, `clean`, `pending`, `written` or `blocked` for status. Return a null hash when no plan exists. Locate issues by source, resource, operation, field or file and suggest a fix. Omit original documents, credentials and file bodies.
- **Rust CLI** parsing should leave the Node wrapper forwarding arguments and exit codes. Reuse Studio’s `document.rs`, `generate.rs` and `store.rs`. Capture mapping results from `contract.js` and its tests before moving grouping and reconciliation into shared Rust code. Preserve Studio’s mock preview and restriction on linked pages from different URLs.
- **Batch validation** reads each source once. Deduplicate shared files and reject different outputs at the same path. Compute a stable `planHash` from project and batch settings, saved mappings, document digests and path-sorted before and after digests. Exclude time and random session IDs. Run one `BuildRequest::Check` on the staged project. Recheck settings and targets before writing. Reject escapes, links and stale plans. Replace files individually. On failure roll back only files that still match the attempted writes and preserve concurrent edits.
- **Input limits** follow [Studio](dev-studio.md#limits-and-safeguards). Allow 4 MiB and 500 parsed operations per document and 64 operations per page. Use the existing local reference and flat JSON form support. External references, complex unions and uploads require manual integration. Warn about unsupported unselected operations and fail for selected ones. Apply Studio timeouts, proxies and direct loopback reads. Ignore server declarations and refuse redirects. Reject CLI URLs containing user information, queries or fragments. Use local copies of protected documents.

Acceptance covers initial generation, empty repeat diffs, round trips between Studio and CLI, path and required-field changes, menu conflicts, stale plans and rollback. Compare output from the native and Node entries. In all three browser engines, verify keyboard actions, cancellation, 204 responses and field errors. Published sites should contain only the application’s HTML, CSS, JavaScript and static assets.
