# Fleetdesk · 澄川运维

[简体中文](README.zh-CN.md)

A native NetbaUI operations console for a fictional water treatment plant. It started as an empty `netbaui-rs init fleetdesk --template shell` project with the 0.12.0 native kit. The hand-authored sources also work with 0.13.0. The interface is in Simplified Chinese.

## Run locally

Keep the extracted `netbaui-rs` executable and `ui/` together and put their directory on PATH. Copy the whole Fleetdesk folder to your own workspace. From that copy, run the following commands with a single matching kit. The source checkout contains the inputs. Native kits containing Fleetdesk already include the generated files. An unchanged sync has an empty diff.

```sh
netbaui-rs openapi operations.yaml --list
netbaui-rs openapi
netbaui-rs openapi --write
netbaui-rs openapi --check
netbaui-rs dev --reload
```

Open the application URL printed in the terminal, including `/ops/`. Studio runs at a different local URL. Select the saved devices or orders page to edit its fields, theme or actions. Review the changes before writing. Run `openapi --check` again after editing. Keep `.netbaui/studio.json` with the generated sources. The page entries, scripts next to `api.js` and shared layouts belong to the application. Edit generated fragments and request modules through the contract or Studio.

The example declares `card`, `data`, `modal` and `pages` in `styles` for the controls and dialogs created by scripts. Markup still selects its own groups. If you add a runtime component from another group, add that group or remove `styles` to restore full CSS fallback for dynamic markup. Existing projects can keep their current configuration.

## Exercise a shift

1. The dashboard starts with 18 devices and four open orders. Refresh, change the theme or try a narrow screen.
2. Open **设备台账**, search for `循环` and clear the query. Add a device with a unique name, area and state. Note its ID. The row menu opens details, edit and delete.
3. In **维护工单** create an order using that ID. Return to the dashboard to check the queue. From the order menu choose **完工**, enter a resolution and confirm. The order closes. Device status remains an independent decision.
4. A linked device cannot be removed until you delete its orders. Confirm the dashboard totals after removal. **值班手册** is generated at build time from `src/data/handbook.json`. The handover link opens a static preview or the current shift when SSR is enabled.

The default adapter persists fictional records in this browser under a `fleetdesk:sample:v1:` key scoped to the app home path. Remove that key in browser storage and refresh to reseed. Use only fictional data. The demo has no accounts, server storage, concurrent update handling or access control.

## Connect an API

Change `src/scripts/api.js` to the following export and rebuild. This drops `sample.js` from the production dependency graph. The example uses the same origin. Route `/api/` to your service independently of the `/ops/` site. Use `src/scripts/http.js` for application-owned request headers and response mapping. Enforce authorization and validation on the server.

```js
export { request } from './http.js';
```

- [operations.yaml](operations.yaml) and [the generation manifest](netbaui.openapi.json) define 11 resource operations. Lists return `{items, total}` for `page`, `limit`, `q` and `state`. Row paths use the returned ID. Field failures can return HTTP 422 with `{"errors":{"name":"Already used"}}`. Empty writes may return 204.
- The hand-coded dashboard reads `GET /api/summary`. Return integer `count`, `running`, `attention` and `pending` totals and three arrays. `queue` items have `task, device, owner, priority`. `zones` items have `name, count, running`. `inspections` items have `id, name, zone, inspection`. See [overview.ts](src/scripts/overview.ts) for the view and [sample.js](src/scripts/sample.js) for the fixture.
- Optional server rendering reads `GET /api/shifts/current` and `GET /api/shifts/:id` as `{"title":"Shift","note":"Checked","items":[{"text":"Inspect pump"}]}`. Set `FLEETDESK_ORIGIN` in the server environment. This variable controls the server-side GET only. Browser requests still use the application adapter.

## Verify and stage

Stop development with Ctrl+C. Use a new destination for each release.

```sh
netbaui-rs check
netbaui-rs test
netbaui-rs analyze --json
netbaui-rs build
netbaui-rs release site-v1
netbaui-rs preview --out-dir site-v1 --check
netbaui-rs preview --out-dir site-v1
```

Mount only public static assets at `/ops/` on a static host. Exclude the manifest from public access. Keep the full release directory for the native server. To enable SSR, set the upstream and run the following from the project folder.

```sh
export FLEETDESK_ORIGIN=http://127.0.0.1:9090
netbaui-rs release site-ssr --ssr netbaui.ssr.json
netbaui-rs serve --out-dir site-ssr --ssr netbaui.ssr.json
```

Keep [the route file](netbaui.ssr.json) private. Both `/ops/brief.html` and `/ops/shifts/8` now need a running upstream. Verification checks the configuration without calling it. No backend is bundled.
