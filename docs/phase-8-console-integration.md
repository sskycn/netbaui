# 0.8.0 application integration review

## Scope

The standalone Netba Console 0.1.0 project consumes a private pnpm archive. It runs eight native pages against a local NetbaIAM host and a dedicated persistent catalog. Password sign-in, a remote directory, account editing, role membership, global permission changes, profile and client administration exercise production browser modules. The UI library has no account types, API routes, backend dependencies or application policies. The starting point is 0.7.2 at `85f811c`, including the query, reentry, path and date corrections from `964f581` and the lifecycle work at `34d22e8`.

## Issues and ownership

|Finding|Owner and resolution|Evidence|
|---|---|---|
|The package excluded the command and compiler source|Compiler distribution. Include the CLI and source, expose the executable and describe its three optional build peers.|[Packaged consumer](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/tests/package.test.mjs), independent frozen install and output comparison|
|Restoring search, typed filters and sorting started intermediate remote loads|Public API. Add one optional `initialQuery` object to existing table configuration. Keep page and size in pagination.|[Table tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/data.spec.mjs) cover the first request, controls, reset, teardown, invalid configuration and local filtering.|
|A leaf-only group looked partially selected with all enabled children selected|Tree. Separate aggregate group state from actual values, including nested groups. Keep parent clicks as disclosure.|[Tree tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/advanced.spec.mjs) check the visible state and returned IDs.|
|A clicked button was not always the active element in WebKit|Caller usage. Pass the actual button to `panel.open(button)` so keyboard dismissal restores focus.|Six viewport checks across three engines|
|Reusing the same local archive path could retain old installed files|Consumer workflow. Put a digest in the filename and compare the installed tree with the build.|Clean installation, 23 identical output files|
|Data synchronization, authorization and request cancellation|Application and service. Keep the read model, tiny request adapter, URL parser, permission differences and write verification with the consumer.|Server persistence and browser tests|

The [table option](data.md#restore-a-query) carries an initial snapshot through an existing constructor. Markup cannot pass typed values to an asynchronous data source. A sequence of setters can dispatch several partial queries. No additional public method, routing system or persistence hook is needed. This benefits any bookmarked list. Existing callers keep their defaults. Reset still clears criteria. No existing API was removed. Maintaining one source of truth for form state and table queries eliminated the need for a second business-side state implementation.

## Consumer coverage

Of the 66 [inventory entries](public-api.json), the application exercises 36 and leaves 30 out of scope. Count each of the following once, including composition children. A styled pattern alone does not verify its JS controller.

- The 13 controllers and interactions include AppLayout, Menu, Dropdown, Drawer, Dialog, Toast, Confirm, Loading, Form, ListPage, Table, Pagination and Tree. Drawer, Table, Pagination and Loading are reached through composition.
- The 19 CSS patterns include typography, link, button, field, input, select-native, card, tag, badge, alert, table-native, grid, flex, stack, form-layout, header, sidebar, page-header and auth-layout.
- The four static presentations include breadcrumb, master-detail, detail descriptions and dashboard grid. The application does not instantiate the four corresponding JS factories.

Seven pages share a shell. The six-line directory page generates 4633 bytes of HTML. Its 61-line entry supplies columns, a data source, links and actions. Create and edit share form markup and submission handling. The grants page still has 33 DOM call sites by a source scan. Wait for a second comparable consumer before adding new rendering APIs.

## Distribution and measurements

Node 24.22.3, pnpm 12.4.1, Apple M4, macOS arm64. The public inventory still has 38 controllers, 34 package export paths, 73 JS modules and 303 method occurrences including adapter hooks. The runtime has zero third-party dependencies. The compiler remains optional. The independent consumer check reported 100 reproducible files, 24 standalone entries and 38 controller contracts.

|Production file|0.7.2 bytes|0.8.0 bytes|gzip before → after|
|---|---:|---:|---:|
|Minified CSS|39521|39521|7886 → 7886|
|Minified auto|21094|21094|7823 → 7823|
|Minified data|32989|33436|12660 → 12780|
|Minified hierarchy|21214|21282|8321 → 8341|
|Minified pages|54102|54544|20323 → 20441|

Compiler benchmark, five runs, 1 / 10 / 100 / 1000 pages. Full builds took 3.43 / 18.62 / 152.73 / 385.98 ms. Single-page changes took 7.00 / 8.27 / 10.99 / 7.72 ms. The review benchmark measured 100k local rows at 0.5 ms for paging and 86.3 ms for name sorting. Prefer remote sorting at this scale. The 775-cycle teardown probe finished with one document, 27 nodes, zero JS listeners and 1,329,480 bytes of used heap.

The consumer enabled existing shared ESM output and immutable caching for hashed chunks. Its directory went from 34 to 6 JS modules and 37,573 to 30,199 estimated gzip bytes of JS. First list access after login took 25.6 ms and a repeat took 13.3 ms on loopback. Login and dashboard timings varied upward in this sample. These are observations from two builds, with different cache policies. They are unsuitable as universal latency guarantees.

Ten full workflows exercised real writes and readback. Fifty same-page edit, reset, close and refresh cycles produced exactly 50 directory requests. Attached elements stayed at 261. Listener counts settled at 90. After GC the JS heap rose from 2.05 to 2.55 MB. The browser's node count rose by about one per edited input after warm-up. A native input with Playwright fill and form reset showed the same trend, plateauing after 1000 fills in the control. Longer application runs remain advisable. Fixture measurements at 100k users or 10k permissions refer only to client-side behavior with intercepted responses.

## Verification

Run `pnpm lint`, `pnpm build`, `pnpm build:compiler`, `pnpm test:compiler`, `pnpm test` and `pnpm check`. Additional scripts used were `review:consumer`, `review:api`, `review:profile`, `benchmark`, `benchmark:review`, `benchmark:compiler`, `benchmark:forms`, `benchmark:inputs` and `benchmark:layout`.

The unmodified three-engine run could not complete locally because Firefox did not start reliably on this Mac. Verification was split across macOS Chromium and WebKit and Linux Firefox with the same application code and tests. The macOS check used an isolated test configuration selecting those engines with retries. Final counts by test case, excluding duplicate attempts, were 66 compiler, 18 Node, 194 Chromium, 193 WebKit and 193 Firefox. Two existing forced-colors skips apply outside Chromium. One additional compiler test and three browser tests per engine account for ten new executions. In a separate single-worker WebKit run three navigations timed out before assertions and passed on retry. Seven affected cases across runs passed together without retries. Keep tracking navigation reliability. No physical mobile, Windows or production-service validation was performed.

## 中文摘要

0.8.0 支持从私有归档安装可选编译器。新增的表格初始查询选项支持一次恢复搜索、筛选和排序。树分组能准确反映全选状态，提交值仍只含叶子。Console 的业务、服务和权限判断独立维护。三引擎分环境验证合计 664 项通过，2 项原有条件跳过。WebKit 的间歇导航超时和更长周期的内存表现仍需跟踪。
