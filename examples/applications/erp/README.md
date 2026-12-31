# Seven-module ERP on SQLite

[简体中文](README.zh-CN.md) · [Studio module guide](../../../docs/studio-modules.md)

Use a fresh [Studio inventory project](../../inventory/README.md) with the three OpenAPI page groups and server sessions enabled. Keep the three OpenAPI files in its root. In **应用 → 业务模块** create a module with ID `system`, title `系统管理`, template **角色分配**, endpoint `/api/members`, array path `items` and fields `name,role`. Review the generated files. The membership API expects the previous role for optimistic concurrency.

From this directory run the following commands with the native CLI available. Replace the input and output paths. The assembler takes an optional `--approval` path to a separately authored [purchase workspace](../purchasing/README.md). The default uses the checked-in Studio project.

```sh
python3 -B assemble.py /path/to/inventory /path/to/erp
cd /path/to/erp
netbaui-rs build
netbaui-rs test
netbaui-rs check --deep
python3 -B erp.py --db ../erp.sqlite --account reviewer --role admin
python3 -B erp.py --db ../erp.sqlite --account buyer --role clerk
python3 -B erp.py --db ../erp.sqlite --root dist
```

Open [login](http://127.0.0.1:8080/login.html). The host binds to loopback. Use a private, separate database and passwords of at least 12 characters. Create a category, supplier and product as the administrator. Submit a purchase request as the buyer, then review it as the administrator in another session. Approval retains the submitted price. Goods receipts and sales are separate inventory transactions. Check quantities and amounts in stock and reports. Administrators can change another account's role. Stale changes and demotion of an assigned reviewer with pending decisions are rejected.

Back in the checkout, run `node examples/applications/erp/verify.mjs /path/to/erp` with the development Playwright dependencies. This creates a private temporary database for each engine, uses real HTTP and discards the accounts on exit. The built frontend has no Node.js or Studio dependency.

The assembly step expects the standard source layout. It creates a new project with catalog, purchasing, sales, stock, approvals, reports and system ownership in `src/modules.json`. It wires two additional pages into the inventory session gate and uses an optional extension on the home page for stock refresh. Review these integration files when regenerating an application. Existing inputs are left alone. Use only reviewed source trees. Do not expose the project root, Studio or the loopback example host as a public service.
