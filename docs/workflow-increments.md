# Follow-up on 26 NetbaUI checks

[简体中文](workflow-increments.zh-CN.md) · [Original checklist](audit-0.12.0.md) · [Previous assessment](workflow-progress.md)

The base is main `bff0fa4`, a private 0.13.0 build. Of the original 65 checks, 39 were already done. This update moves 4.8 and 5.7 from partial to done, and 4.9 and 6.9 from missing to done within the documented scope. That gives **43 done, 21 partial and 1 missing**. The other 39 ratings carry forward. The version and public UI packages have not been released again.

## Acceptance scope

- [Handwritten pages](dev-studio.md#edit-a-handwritten-page) use the original source as the draft. Lossless import means that untouched source ranges survive, including unsupported markup. Only recognized literal ranges have visual controls. The source editor accepts trusted project entries up to 4 MiB.
- [Cross-process reuse](compiler-rust.md#reuse-a-dependency-graph-after-a-restart) covers verified unchanged publications and linked JavaScript with matching inputs. Changing one module can require linking the affected bundle again. No claim of a faster first build is implied.
- [Deployment](serve-cli.md#deploy-static-files-over-ssh) means explicit upload, activation and rollback of a static site on a dedicated Linux host. SSR application management and arbitrary hosting providers are outside this adapter.
- The already accepted 3.6 now includes [local, numbered, offset, boolean and cursor pagination](openapi-cli.md#choose-a-list-protocol). Browser tests exercise next, retry, previous, filter, clear, fixed limits and size changes. No NetbaServer requirement was added.

## All previously open checks

| ID | Status | Evidence and remaining limits |
| --- | --- | --- |
| 1.2 | Partial | Studio reuses SWC, staged compilation and ownership checks. The two static block serializers and transitive dependencies still need parity checks. |
| 1.5 | Partial | Release and deployment offer JSON errors. Reviews retain diagnostics. Live servers still log text. |
| 2.6 | Partial | Template expressions stay editable as source. Binding remains limited to supported text and attribute contexts. |
| 2.9 | Partial | Existing error documents and development 404 previews work. Static hosts still map error codes and paths. |
| 3.4 | Partial | Lists connect requests, filters and paging. Applications still manage arbitrary DOM changes. |
| 3.8 | Partial | Generated ListResponse covers mapped fields. Token and boolean paths are checked. External references, complex unions and deeply nested forms remain limited. |
| 4.3 | Partial | Open handwritten entries from the page list. Cross-file renames, reference updates and deletion remain manual. |
| 4.4 | Partial | Insert common components before the selection or append them. Edit complex nested layouts in source. |
| 4.5 | Partial | Edit literal text, variants, gaps, accessible names and existing custom parameters. The inspector covers a subset of attributes. |
| 4.6 | Partial | Adjacent literal blocks support drag, keyboard moves, undo and redo in the source editor. API mapping lacks a full history. |
| 4.8 | Done | One draft drives source and properties. A rescan updates the outline. Saving requires a staged check, review and version checks. |
| 4.9 | Done | Compilable UTF-8 entries round-trip. Tests preserve untouched BOM, mixed line endings, comments, scripts, layouts, slots, unknown tags and expressions. |
| 4.11 | Partial | Buttons can open a target or close a dialog without replacing custom scripts. Applications handle arbitrary cross-component events. |
| 5.2 | Partial | Page and module edges persist with model and UI inputs. Runtime-computed URLs cannot be inferred statically. |
| 5.3 | Partial | Extra paging is emitted on demand. The editor is development-only. Cycles and potentially effectful modules remain conservative. |
| 5.4 | Partial | Matching load groups can reuse linked output. A changed module set still requires new packing and compression decisions. |
| 5.7 | Done | Both manifest settings pass restart, configuration and content invalidation, damaged index fallback and clean-output comparisons. Audits always run. |
| 6.2 | Partial | Fleetdesk reloads after Studio and external edits. Arbitrary JS replacement with application state retention remains unsupported. |
| 6.3 | Partial | A review error can select its source line. Production source maps and runtime traces remain incomplete. |
| 6.4 | Partial | Cached projects still receive a full audit. Keyboard operations and empty image alternatives are tested. Rules cover a subset of browser and WCAG requirements. |
| 6.8 | Partial | Verified static hosting under `/` and `/ops/` with NetbaServer `4c4c414` plus separate SSR requests to its fixture API. In-process SSR remains outside this work. |
| 6.9 | Done | An isolated Linux host passed two explicit SSH static deployments, rollback and rejection of a damaged target. Host configuration, SSR services and DNS remain operator responsibilities. |
| 7.2 | Partial | Packaging checks warm restarts. Timings, memory and transfer use the same source. Physical devices and constrained networks need wider coverage. |
| 7.3 | Partial | Bilingual compiler, Studio, OpenAPI, deployment and upgrade notes are updated. Some other topics lack parallel coverage. |
| 7.4 | Partial | Public inventory, declarations, standalone consumers and rollback are checked. Private 0.x has no long-term compatibility window. |
| 7.5 | Missing | Rollback checks cover copies of 0.11.1 and 0.12.0 projects. General automatic migration and stable public distribution are still missing. |

## Consumer verification

The [Fleetdesk](../examples/applications/fleetdesk/README.md) scenario generates the device and order pages, runs the maintenance flow, retries HTTP errors, validates forms, tests the mobile layout and verifies three script-free pages out of six. In Studio the test changes a metric parameter and a section title, compares every other source byte, checks a subsequent external edit and runs `openapi --check` again.

The [upgrade and rollback procedure](workflow-progress.md) uses verified copies with an empty PATH. From 0.12.0 the ten changed files match the plan, repeat sync is clean, all six routes match and the 46 old release files retain their hashes. The 0.11.1 shell keeps all 13 release files. An isolated Linux static host received 45 public files, switched twice and rolled back. A subsequent rollback to a modified revision failed without changing the active tree.

## Native Fleetdesk comparison

Both macOS arm64 kits report 0.13.0. The earlier kit corresponds to `bff0fa4`. Follow the [restart procedure](workflow-progress.md) with `node scripts/review/restart.mjs "$KIT_BASE" "$KIT_NEW"`. The native processes run with an empty PATH. Measurements include process startup and alternate between kits. Each median uses ten samples after two warmups. Separate runs under `/usr/bin/time -l` measure median peak resident memory. Clean builds remove output and journal files while retaining the OS file cache. The edit changes only the shift brief preview text.

| Scenario | Base ms | Candidate ms | Base peak MiB | Candidate peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Clean output | 100.280 | 100.031 | 22.91 | 23.15 |
| Restart unchanged | 36.209 | 6.167 | 18.88 | 8.27 |
| Restart check | 36.225 | 6.167 | Unmeasured | Unmeasured |
| Restart after a single page edit | 39.072 | 22.527 | 19.61 | 16.95 |
| OpenAPI listing | 2.886 | 2.983 | Unmeasured | Unmeasured |

All 46 published file hashes matched in every build with identical sources. Elapsed time fell by 83.0% for unchanged restarts and 42.3% for single-page edits. Clean build times overlapped, with an increase of about 0.24 MiB in peak memory. The OpenAPI listing cost about 0.10 ms more. The private journal grew from 4,980 to 9,737 bytes. The macOS executable grew from 13,287,568 to 13,587,184 bytes.

| Site assets in bytes | Identity | Brotli | Gzip |
| --- | ---: | ---: | ---: |
| Identical prior sources with either tool | 119,032 | 35,193 | 41,031 |
| Pages regenerated by the candidate | 119,182 | 35,244 | 41,091 |

Each asset counts once, using the original when no variant exists. The manifest and private journal are excluded. Default lists omit `_paging.js`. Their shared helper adds a small hook for optional pagination. These are site-wide totals. First paint was not measured in this round.

## Regression results

The macOS arm64 and Linux x64 candidate archives were extracted and verified against SHA-256 checksums. These are local builds. The native compiler ran with an empty PATH in the package checks. SSH and tar are only used for explicit remote deployment.

| Check | Result |
| --- | --- |
| Rust | 58 project tests on macOS and 57 on Linux. The 701 compiler fixtures match in exact and minimal comparisons. |
| Project and library | 104 native project checks passed on macOS. The Linux-only activation check passed on Linux. The compiler suite passed 71 tests and the library suite 43. |
| Browser | Chromium passed 282. WebKit passed 277 immediately and 3 after navigation timeouts. All three passed again without retries. Firefox 142.0.1 on Linux passed 281 without retries. Only Chromium runs the forced-colors emulation check. |
| Production and API | Formatting, Clippy, lint, type checking, generated declarations, the public API comparison and the standalone consumer passed. The consumer reproduced 181 files and exercised 24 standalone entries and 38 controllers. |
| Optional host | `scripts/review/netbaserver.mjs` passed both bases, content negotiation, HEAD lengths, private-file exclusions, 404 responses and shutdown. The isolated host copy used a local path to the exact pinned NetbaRuntime commit `7769724`. |
