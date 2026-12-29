# NetbaUI Studio

[简体中文](dev-studio.zh-CN.md) · [Blank App Shell](app-shell.md#start-with-a-blank-workbench) · [Native compiler](compiler-rust.md)

Studio is a local editor included with `netbaui dev` and `netbaui-rs dev`. Use it to adjust project styles or turn selected operations from a local JSON document into editable browser code.

```sh
netbaui init my-app --template shell
cd my-app
netbaui dev
```

For an existing project run just the last command. From a source checkout, run `pnpm build`, `pnpm netbaui init my-app --template shell` and `pnpm netbaui dev --config my-app/netbaui.config.json`.

Open the **NetbaUI Studio** URL printed in the terminal. Each session gets a separate loopback port. The other URL serves the application using the configured host, port and base. Studio leaves the preview HTML untouched. Run `netbaui dev --no-studio` for application preview alone, or `netbaui watch` to rebuild without either server. Stop with Ctrl+C.

## Try the workflow

1. Under **接口与操作**, try the bundled members example or import a local OpenAPI 3.0, 3.1 or Swagger 2.0 JSON file. The browser parses it locally and ignores server URLs.
2. Expand the page summary. Check the title, slug, API base, row key, pagination and response paths. The example reads rows from `data.items` and the count from `data.total`. The API base defaults to the current origin. Set a prefix such as `/api` separately from the static deployment path.
3. Select operations. Delete starts unchecked. Expand an operation to change its text, confirmation prompt, fields and success behavior. Use the up and down buttons to reorder fields. Open a row menu in the preview, select **停用**, enter a reason and confirm. The footer shows the simulated request and refresh. Try empty results, a failed submission and reset. Preview requests stay in memory.
4. Under **样式与主题**, edit light and dark color pairs, review contrast warnings, and set density, typography, radius, page padding and sidebar width. Switch preview width and appearance independently. Clear **生成当前操作页面** if you only want a theme.
5. Choose **查看变更**. Expand each path to inspect the before and after text. Cancel or press Escape to keep editing. Only **应用到项目** writes the reviewed files and builds the application. The link to the generated page opens a real application. A list may immediately issue a GET via the project's adapter. The example contract supplies simulated preview data only. Provide a backend for integration.

## Contract mapping

| Example | Initial behavior |
| --- | --- |
| `GET /members` | Query controls, [table](data.md), empty and retry states. Read a root array or a nested collection. Page locally when server paging is unset |
| `GET /members/{id}` | Show readable detail fields in a native dialog |
| `POST /members` | Open a create form with the operation's required fields |
| `PATCH /members/{id}`, `PUT /members/{id}` | Seed available initial values from the row. PATCH sends required fields and changed optional fields. Nullable body controls support an explicit null |
| `POST /members/{id}/disable` | Encode the row key, collect a reason, ask for confirmation, accept a 204 and optionally refresh |
| `DELETE /members/{id}` | Confirm the target. The table corrects an invalid last page on refresh |

Paths group resources. Tags suggest titles. A page can have one list. Studio supports a single path parameter occupying an entire segment, scalar query parameters, flat JSON objects, enums, booleans, numeric fields, dates, email, read-only and write-only properties, local references and simple object composition with `allOf`. Request and response controls use separate schemas. Native validation complements server validation. The table cancels stale queries. Forms prevent duplicate submissions and keep drafts on errors. Closing a dialog cancels the client's wait. The server may already have received the operation.

Choose a saved mapping under **项目页面** to resume editing. Reimport matches the page slug, operation ID, method, route and field location to retain compatible titles and ordering. Review additions, removals and changed constraints, then check the paging and key mappings again. Missing or repeated operation IDs fall back to method and path. Warnings identify unsupported operations and skipped response fields. Missing row keys for row actions and incomplete paging mappings block generation.

## Project ownership

A project theme links into a recognized layout or a complete standalone home document. Existing personal preferences take priority over template defaults. Load handwritten overrides after the generated stylesheet. For **当前生成页面**, color and size overrides apply to that page and the mode and density apply to the operation area. Unknown layouts get a standalone entry. Add its navigation link manually.

| Default path | Maintenance |
| --- | --- |
| `.netbaui/studio.json` | Version, theme, selected operations and fields, document filename, mapping and file digests. Commit with the sources if desired. Production builds work without it |
| `src/assets/generated/theme.css`, `src/assets/generated/members.theme.css` | Project and page CSS variable overrides |
| `src/pages/members/index.html` | Project-owned after creation. Rename the entry title and existing navigation manually |
| `src/layouts/generated/members.html`, `src/scripts/generated/members.js` | Managed content, field definitions and explicit operation functions |
| `src/scripts/generated/resource.js` | Shared project helper for native controls, table interaction, cancellation and cleanup |
| `src/scripts/api.js`, `src/scripts/members.js` | Created only if absent. Extend the adapter and the page here |
| `src/layouts/menu.html`, shared layout, preference script | Review optional menu and theme integration patches |

The adapter exports `request({ operation, method, path, query, body, signal })`. Return the parsed response or null for no content. Thrown errors may include an `error.fields` map of field names to validation messages. The entry's `can(operation, row)` controls visibility and is checked again on submission. Enforce authorization on the server. Generated interactions use ordinary ES modules and require JavaScript. Stop the development server before running `netbaui check` and `netbaui build`.

## Limits and safeguards

- Import a single JSON document up to 4 MiB. YAML, remote import, external references, ambiguous unions, uploads, nested request forms, cursor pagination and automatic authentication are outside this subset. Handle specialized protocols in project code. The preview simulates common cases.
- Studio binds to `127.0.0.1` and checks the host, origin and session header. The application port has no editing endpoints. Keep credentials out of API bases, fields, enums and project settings. Studio assets, mock records, real responses and the original contract are excluded from generated pages.
- Sources must be inside the project and separate from the output and `.netbaui`. Review checks a temporary candidate project. Symlinks and special files are refused. Ordinary sources are limited to 128 MiB together, a draft request to 1 MiB and each managed text file to 4 MiB.
- Only the latest review is active in a session. Changed generated files, stale settings and concurrent target edits block replacement. Merge manually or use another slug. Failed builds roll back still-owned changes while preserving the last successful publication. Deselecting operations never deletes project files.
