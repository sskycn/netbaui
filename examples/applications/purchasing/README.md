# Purchase requests and approvals

[简体中文](README.zh-CN.md)

The project in this directory was authored in Studio. The browser loads the compiled HTML, CSS and module. A separate Python 3 host shares the inventory application's account, session and product implementation. Use the supplied host on loopback for local integration. A public deployment needs its own production HTTP server, transport security, account policies and audit controls.

## Run locally

From this directory run the native CLI, with its UI distribution installed alongside it. Keep the database outside the public root. Enter a different password of at least twelve characters for each account.

```sh
netbaui-rs build
netbaui-rs check --deep
python3 -B host.py --db ../requests.sqlite --account buyer --role clerk
python3 -B host.py --db ../requests.sqlite --account reviewer --role admin
python3 -B host.py --db ../requests.sqlite --root dist
```

Open [the login page](http://127.0.0.1:8080/login.html). An empty database has no products. Use a populated inventory database or add categories and products with the administrator's inventory interface. For an isolated deployment, the same authenticated, same-origin JSON endpoints accept `POST /api/categories` with `{"name":"Tea"}` followed by `POST /api/products` with `{"category":"Tea","name":"Green","price":"0.10"}`. The host never provisions accounts, products or approvals automatically.

## Edit and verify

1. Run `netbastudio dev` and open the workbench. The **数据** panel owns the recognized controller section of `src/pages/index.html.data.js`. Keep project hooks outside that section.
2. The detail table writes to `rows`. Choices come from `catalog`. Product selection fills the price and multiplication computes a two-place line amount. Quantities are positive integers. The server independently checks the current price, unique products and total in integer cents.
3. Select an approver and at least one item. Save, reload, select the row and reopen it. Submitting locks the request. A different, assigned administrator may approve or reject it. Rejection requires a reason. Reopen the returned request as its owner, edit and submit again. Query by status, name or ID. Totals cover all visible matches, with 50 headers by default and up to 200 per batch. Load lines on demand.
4. A write includes the request ID and expected version. The server records the original payload in the same transaction. Replay of the most recent identical action is safe. A stale or changed action returns 409. Reload the list and verify before resubmitting. Session expiration requires signing in again. Approval records a decision and does not move stock.
5. In a [NetbaStudio](https://github.com/sskycn/NetbaStudio) checkout, run `pnpm build` and `pnpm exec playwright test tests/studio-purchasing.spec.mjs --project=chromium`. The test imports static layout into a new minimal project, drags in the detail table and configures 17 sources, 25 bindings and eight events using Studio controls. It compares the generated module with the checked-in source and exercises the two-account flow over real HTTP.

## Pricing and recovery

Reopening a draft or a rejected request retains the saved price. **核对最新价格** refreshes the catalog. Review the old and new prices before accepting each change. Saving an unchanged historical price as a draft is allowed. Submission compares each price with the catalog inside the write transaction. Changing a stored price requires a matching `priceChange` with `from` and `to`. Approval uses the submitted snapshot even after a catalog change. An unconfirmed change or stale revision leaves the editor intact. After a lost response, retry the same request or open the record and inspect **处理历史** before retrying.

The list accepts `status`, `q`, `offset` and `limit`. The response returns the effective position. Exact status and unfiltered totals use transactional counters. Free text scans matching headers. Check or rebuild derived counters with `python3 -B host.py --db ../requests.sqlite --totals check` or `--totals rebuild`. Run `python3 -B test_http.py` and `python3 -B benchmark.py` for disposable multi-client and 100,000-record checks.

When copying this project independently, put `server.py` and `ledger.py` from the `examples/inventory` directory alongside `host.py`. Only serve the built directory.

## Import the four business controls

Open **Application → Component versions** in a second project. Import each JSON file under `controls/`, review the proposed files and build. Select a container on an editable page and insert the imported HTML fragment from the component panel. Accept private variables for independent instances. Reuse the catalog when both controls should share one source. Use the data panel to connect the inputs to your own endpoints before deployment.

| Version package | Inputs and outputs |
| --- | --- |
| `person-picker.html.json` | Approvers from `GET /api/people`. The selection writes the person's name to `person`. |
| `product-picker.html.json` | Product options from `GET /api/catalog`. The selection writes the product ID to `product`. |
| `order-lines.html.json` | Editable `rows` with quantity, catalog price confirmation and exact totals. |
| `request-table.html.json` | Filters, paging and totals from `GET /api/applications`. The selected record ID is available as `selected`. |

These source packages use the purchasing service contract. The host page owns login, styling and submission. Repeated instances receive fresh element IDs and variable names. Connect their outputs in the data panel. Keep the packages outside the public directory. The purchasing browser test imports all four into an empty project, inserts two people pickers, builds and runs against SQLite.
