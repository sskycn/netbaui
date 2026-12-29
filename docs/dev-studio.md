# NetbaUI Studio design proposal

[简体中文](dev-studio.zh-CN.md) · [Blank App Shell](app-shell.md#start-with-a-blank-workbench) · [Development guide](development.md)

**Proposed behavior.** Today, `netbaui dev` watches sources and serves the published site. Studio, its options, its settings and the generators below are design proposals.

## Starting a project

Start with `netbaui init my-app --template shell`. From the project directory, `netbaui dev` would print two addresses.

| Entry | Responsibility |
| --- | --- |
| Application preview, normally `http://127.0.0.1:4177/` | Serve built files under the configured host, port and base. Preserve navigation, reloads and deployment prefixes. |
| Studio at `http://127.0.0.1:<assigned-port>/` | Local editor for themes, API operations, simulated interactions and file review. Show the project and its build status. |

Enable the entry by default in development and allow `--no-studio` to opt out. Opening the editor should leave project sources untouched. Preserve the behavior of `watch`, `check`, `build` and Cargo embedding. Theme editing can work on its own. Projects with unfamiliar layouts get a standalone page and integration snippets for review.

## The developer's workflow

1. Adjust the light and dark brand colors, radius, spacing and density. Inspect buttons, focus, tables, forms and validation at desktop and phone widths. Restore individual defaults.
2. Choose a local OpenAPI or Swagger document. Browse by tag or path. Select list, create, edit and disable operations for a single Members page. Importing a document makes no business requests.
3. Confirm the row key, request parameters, response shape, labels, field order and controls. Add Disable as a row action. Bind its path parameter to the selected member, collect a reason, require confirmation and refresh on success.
4. Try empty, success, validation and failure states on temporary data. Inspect the simulated method, path and outcome. Keep the application and editor previews separate.
5. Review additions, edits, conflicts and preserved files. Apply explicitly, then open the application to test the project's request adapter.

Place settings on the left and the live example or file changes on the right. Stack settings, preview and review at small widths. Provide keyboard controls for every setting including field movement, associate errors with their fields or document locations and restore focus after closing an action.

## Themes and styles

- Use the existing [semantic tokens](design-tokens.md) for light and dark surfaces, borders, brand, hover, active, foreground, focus and status colors. Check rendered text and background pairs. Identify low-contrast states.
- Bound the supported fonts, units and values for properties such as `--nb-radius-md`, `--nb-page-padding` and `--nb-sidebar-width`. Allow project or generated page scope.
- Use [theme and density attributes](theming.md) for system, light and dark modes and compact, normal and comfortable spacing. Changing the preview viewport or color scheme alone leaves project defaults intact.

Store overrides only. Load library styles first, generated overrides next and hand-authored project styles last. A user's saved choice takes precedence over project defaults. The current [shell script](../examples/applications/shell/src/scripts/shell.js) falls back to `system`. A custom default requires a one-time, reviewed edit to read the layout default when there is no preference.

## From contract to page

Start with a common subset of single-file JSON documents using OpenAPI 3.0, OpenAPI 3.1 or Swagger 2.0. Reuse the compiler's JSON support. Defer YAML and explicitly configured document URLs. Evaluate the maintenance, license, size and resource limits of any future development-only YAML parser.

Read version-specific parameters, bodies, success responses and local references. Follow [OpenAPI 3.1 operations](https://spec.openapis.org/oas/v3.1.1.html#operation-object), [OpenAPI 3.0 schemas](https://spec.openapis.org/oas/v3.0.4.html#schema-object) and [Swagger 2.0 parameters](https://spec.openapis.org/oas/v2.0.html#parameter-object). Merge path and operation parameters by location and name.

- Identify operations within a source by unique `operationId`, falling back to method and full path when missing. Flag duplicates, renames, changed paths and ambiguous success models for review. Tags group operations. Methods suggest possible controls.
- Support scalar path and query parameters, JSON objects, ordinary fields, enumerations and arrays of rows. Handle request and response models separately. Omit read-only fields from writes and write-only fields from displays. Derive create and edit requirements separately. Preserve the distinction between an unchanged value, a cleared value and explicit null on PATCH. Keep native validation and surface server-side field errors.
- Report the source location for unsupported recursive or external references, unresolved unions, special serialization, uploads and unfamiliar pagination. Allow skipping the operation or using a project adapter. Block generation of affected pages with unresolved required inputs.

For a JSON body, read the schema from `requestBody.content["application/json"].schema` in OpenAPI 3 or the `schema` of an `in: body` parameter in Swagger 2. Normalize both into the same field list before suggesting controls. Allow overrides for each suggestion.

| Contract clue | Initial control or binding | Developer decision |
| --- | --- | --- |
| Path parameter `{id}` | Selected row or detail record | Map row key to parameter |
| Query field or enum | Search input or select | Choose filters and when to omit empty inputs |
| Required string or number | Text or number input with native length or range limits | Label, units and decimal step |
| Boolean or nullable field | Checkbox or three-way selection for a nullable boolean | Distinguish null, omission and false |
| Date or time | Date input or explicit conversion function | Time zone and wire format |
| Unclassified POST | Pending action | Choose header, row or detail placement, prerequisites, confirmation and success behavior |

### Operation examples

| Example operation | Confirmed UI | Generated behavior |
| --- | --- | --- |
| `GET /members` | Table, filters and pagination | Map queries and responses, forward cancellation, display loading, empty, error and retry states |
| `GET /members/{id}` | Optional detail page | Encode the identifier, render readable fields and handle missing records |
| `POST /members` | New member in the page header | Validate allowed inputs, prevent duplicate submission and refresh |
| `PATCH /members/{id}` | Edit on each row | Verify initial values, submit only allowed changes and preserve drafts on failure |
| `POST /members/{id}/disable` | Disable with a reason and confirmation | Bind the row ID and reason, handle a 204 without decoding a body, refresh the current query and restore focus |
| `DELETE /members/{id}` | Opt-in destructive action | Name the target, confirm, keep rows on failure and correct an empty last page |

An illustrative mapping excerpt follows. Field paths permit property lookup only. Validate operations, parameter locations and response types against the selected document.

```json
{
  "page": "members",
  "title": "团队成员",
  "list": {
    "operation": "listMembers",
    "rowKey": "id",
    "query": { "page": "page", "pageSize": "limit" },
    "rows": "data.items",
    "total": "data.total"
  },
  "actions": [
    {
      "operation": "disableMember",
      "label": "停用",
      "placement": "row",
      "path": { "id": "row.id" },
      "body": { "reason": "form.reason" },
      "confirm": "停用该成员？",
      "onSuccess": "refresh"
    }
  ]
}
```

Here `data.items` and `data.total` belong to the sample contract. The generated adapter returns `{ rows, total }` to the [table data source](data.md#remote-source). Distinguish a failed write from a successful write followed by a failed reload. Retry only the query in the latter case. The application owns authentication, tenants, permissions, business conditions and error formats. The server authorizes every operation. Keep approval workflows and policy decisions explicit.

For Disable, the project can supply `canDisable(row)` to control visibility. Capture the selected ID and recheck eligibility on confirmation. Prevent duplicate submissions. Cancel without a request. On failure preserve input and associate errors with their fields. On success close the dialog and refresh the current filters and page. If the trigger becomes unavailable, focus an available action on that row or the table heading.

## File ownership

Use configured source and output roots. These paths illustrate the default layout. Commit ordinary sources so `check` and `build` can run offline without Studio or the original document.

| Path | Update rule |
| --- | --- |
| `.netbaui/studio.json` | Versioned overrides, contract identifier and digest, operation selections, mappings and output digests. Keep outside source and published trees. Supply the matching document again for regeneration. |
| `src/assets/generated/theme.css` | Selected CSS overrides. Review the initial link in the shared layout. |
| `src/pages/members/index.html` | Create once, then leave to the project. Reference the layout, generated fragment and page script. |
| `src/layouts/generated/members.html`, `src/scripts/generated/members.js` | Managed content, field definitions and operation functions. Replace only unchanged generated files. |
| `src/layouts/menu.html`, `src/layouts/shell.html` | Offer separate, one-time patches for a menu link and theme integration. Show manual snippets for unfamiliar layouts. |
| `src/scripts/api.js`, `src/scripts/members.js` | Project request adapter and page extensions. Offer starter files if absent. Preserve existing files. |

Use semantic HTML and import [Table](data.md), [Form](forms.md), [DetailPage](applications.md#detail-dashboard-and-masterdetail) and dialogs as needed. The layout owns the only `main` and `h1`. Initialize each controller once, cancel pending requests and remove listeners on teardown. Pass the project's request function to generated modules explicitly. Keep contract interpretation, application state and transport policies outside the UI core.

## Preview, review and publication

- Start an optional editor service alongside the [Rust development loop](../compiler/rust/src/dev/mod.rs). Keep [application preview](../compiler/rust/src/dev/preview.rs) limited to GET and HEAD. Bundle the editor independently. Render temporary examples with controlled components and local data, leaving application scripts untouched.
- Keep drafts in memory. Produce deterministic candidate files and expected digests for review. Check the staged project in isolation. Applying a plan requires the current session's plan ID. Recheck settings, paths and input digests, rejecting stale plans, symlink traversal and paths outside approved roots.
- Serialize application through the existing build worker. Stage and back up affected sources, publish one build and retain concurrent external edits. On failure roll back only still-matching writes from this operation and keep the last good preview. Record generated digests on success. Repeating the same plan must produce an empty diff.
- Preserve confirmed field labels, order and action placement across contract updates. List additions, removals, changed types and required fields. Confirm any removal. On manual edits to managed output, stop replacement and offer to keep, save separately or merge manually. Ordinary builds never regenerate sources.
- Bind the editor to loopback even if the preview is shared. Authorize each development session separately, validate Host and exact Origin and require a session-bound anti-forgery token for mutations. Deny cross-origin writes. Follow [OWASP origin verification guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html#verifying-the-origin-with-standard-headers). Avoid general file writers, remote proxies and command endpoints.
- Bound document size, depth and reference expansion. Treat descriptions as plain text, escape HTML and JS literals and constrain filenames, CSS properties and values. Never evaluate extensions or contact declared servers automatically. Keep credentials and real responses out of project state. Exclude Studio, contracts, mock data and development session information from production.

## Delivery and acceptance

1. **Themes and review.** Check three modes, three densities, keyboard focus, narrow screens and contrast feedback in the blank shell. Cancel without edits, apply and reload, then build independently with Studio disabled.
2. **API operations.** Use equivalent OpenAPI 3.0, 3.1 and Swagger 2.0 fixtures for Members. Verify parameters, pagination, edits, disabling, cancellation, 204, validation and network failures. Preview must make zero business requests.
3. **Regeneration.** Test empty repeat diffs, contract changes, protected custom files, collisions and rollback. Exercise custom paths, base prefixes, concurrent saves and shutdown. Verify Chromium, Firefox, WebKit and standalone packaging.
4. **Further coverage.** Evaluate YAML, remote documents, bulk actions, nested inputs, cursors and an optional CI consistency check against actual projects.
