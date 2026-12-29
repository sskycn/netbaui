# NetbaUI 0.7.2 lifecycle and performance review

The clean 0.7.1 stability branch at `964f5813ca11f4b7ec3176f0e31fa681d9fd3463` includes the query invalidation, synchronous reentry, path and date fixes missing from local main `487f064` and fetched origin/main `4edef63`. All four suites remain in place. Measurements use separate git archives, the frozen lockfile and the same machine. The tested production snapshot is `34d22e8`.

## Boundaries

- [Inventory](public-api.json) and [usage](public-api.md) cover 28 markup patterns, 38 controllers, 34 package keys, 40 high-level exports, 24 factory helpers and 283 user-facing method slots. Another 20 method slots are adapter hooks. A component's test link identifies a covering suite, which may be shared. Async includes scheduled work. Ownership describes what requires cleanup.
- The 73-module browser graph remains acyclic with 178 local edges, up from 176. The added edges reuse lifecycle handling. No new JS module, production dependency, CSS change, document scan or global registry. `addClass` and `constraints` are reachable via wildcard paths. The package mappings, high-level exports, documented options, methods, events, selectors, tokens and properties compare equal.
- Modular imports share their registries. Self-contained bundles necessarily carry separate copies. Use the dialog exported by `@netba/ui/auto` for the same declarative host, or use the modular graph with `init(root)`. Do not bind a single trigger through multiple bundles.
- Native elements keep submission, constraint validation and focus semantics. Layout retains CSS breakpoints, scoped themes, compact density, existing overlay positioning and observer lifetimes. No persistent layout cache, virtual list or cross-query row index was added. Pure paging reuses a successful ordered result. Existing counter tests cover no repeated predicates or comparisons.
- The optional Node compiler retains all 35 mappings, 7 commands and its existing defaults. A clean example build produced 11 pages with 17,243 HTML, 40,451 CSS, 88,856 JS and 271 other bytes. The lookup, handwritten lookup and two static guides need no script. Browser tests serve the generated site independently.

## Findings and regression coverage

| ID | Risk | Change and evidence |
|---|---|---|
| 01 | P0 | `core/dom` reserves a host during setup and frees failed reservations. A nested constructor can no longer install two owners. |
| 02 | P0 | `core/handle` releases setup closures, preserves fields and guards detached calls. Old field, repeat and tree handles cannot modify replacement instances. |
| 03 | P0 | Tree, calendar and form setup unwind failed renders, constraints and conditions. Adapter adoption follows successful discovery. Retry tests use the same native hosts. |
| 04 | P0 | `advanced/forest` rechecks per-node work after abort and normalization. A lazy result cannot enter a replacement forest. Independent siblings still finish. |
| 05 | P0 | `advanced/panel` and `choices` check the current job across abort and label callbacks. Changing dataset clears discarded results and visible rows. |
| 06 | P0 | `advanced/upload` tolerates removal during cancellation, drops discarded files and results, and releases image URLs once. Independent file jobs remain live. |
| 07 | P0 | `form` and `validation` keep unrelated field checks valid and stop obsolete sibling validation after reset. Submission remains single-flight. |
| 08 | P0 | Tree render and selection, detail formatting, input/change, master/detail and floating focus callbacks check for replacement or teardown before continuing. |
| 09 | P1 | Shared class cleanup, select attributes, date, time and upload constraints, disabled state and split sizing respect later application edits. Host tests distinguish absent and empty class attributes. |
| 10 | P1 | Select and hierarchy updates stop retaining obsolete source aliases. Held-handle weak-reference checks cover one sentinel per 10k-record dataset. |
| 11 | P1 | Repeat prepares rows before replacement and discovers fields once per load. Dirty checks start with affected groups. Simple fields avoid duplicate reads. |
| 12 | P1 | Multiple selection updates mounted option state. Static tree disclosure replaces only the affected descendants. Preserve full rendering for custom content, lazy trees, search and focus recovery. A touch test covers leaf ARIA after collapse. |
| 13 | P2 | Local search and combined filters short-circuit without per-row callback creation. Date validation, comparison and paging contracts remain intact. |

See [ownership regressions](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/ownership.spec.mjs), [workflow](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/workflow.mjs), [query counters](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/table-query.spec.mjs) and [consumer checks](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/scripts/review/consumer.mjs). Release components before unmount. Destroy children created by the owner and leave borrowed page controllers to their caller. Cancel old work before publishing new results. An application adapter ignoring abort may keep a network operation alive and occupy an upload slot until settlement.

## Reproduction

Use macOS 27.3.1 arm64, M4 (10 cores, 16 GiB), Node 24.22.3, pnpm 12.4.1 and Playwright 1.56.1. Run the normal suite on a host with all three browser engines, or split browser projects by platform. The review tools require free loopback ports. Keep the two builds separate.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm build
pnpm build:compiler
pnpm test:compiler
pnpm test
pnpm check
pnpm review:consumer
pnpm review:api
pnpm review:profile
pnpm benchmark
pnpm benchmark:review
pnpm benchmark:forms
pnpm benchmark:inputs
pnpm benchmark:layout
pnpm benchmark:compiler
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
```

Run the following from the historical `34d22e8` checkout to compare revisions. Use the same candidate probes for both. Compare screenshots with `cmp`. The profile rebuilds the input distribution. GC runs outside timing samples.

```sh
work=$(mktemp -d)
for ref in 964f581 34d22e8; do
  mkdir "$work/$ref"
  git archive "$ref" | tar -xf - -C "$work/$ref"
  (cd "$work/$ref" && pnpm install --frozen-lockfile && pnpm build && pnpm build:compiler)
  node scripts/review/benchmark.mjs "$work/$ref" "$work/$ref-review"
  node scripts/review/profile.mjs "$work/$ref" "$work/$ref-review"
done
for pair in 964f581-1 34d22e8-1 34d22e8-2 964f581-2 964f581-3 34d22e8-3; do
  dir="$work/${pair%-*}"
  node scripts/review/lifecycle.mjs "$dir" > "$work/$pair-extra.json"
  node scripts/review/query-stability.mjs "$dir" > "$work/$pair-page.json"
  node --expose-gc scripts/review/date-filter.mjs "$dir" > "$work/$pair-date.json"
  (cd "$dir" && node --expose-gc compiler/benchmark.mjs > "$work/$pair-compiler.json" &&
    node scripts/benchmark-inputs.mjs > "$work/$pair-inputs.log" &&
    node scripts/benchmark.mjs > "$work/$pair-table.log" &&
    node scripts/benchmark-layout.mjs > "$work/$pair-layout.log")
done
```

## Distribution

Bytes per profile, baseline → candidate. Entry sums the readable entry files. Min, gzip and Brotli use an esbuild ES2022 projection of the entire entry graph, or the actual minified CSS. Transfer counts distinct uncompressed response bodies observed in Chromium. JS rows exclude CSS and documents. Agri covers eight application routes with unique URLs counted once. Its bundle projection uses the four application entries. File counts refer to transfers.

| Profile | Entry | Min | gzip | Brotli | Transfer | Files | gzip change |
|---|---:|---:|---:|---:|---:|---:|---:|
| css | 46319 | 39521 | 7886 | 7047 | 39521 | 1 | +0.0% |
| interactions | 657 | 20941 → 21059 | 7753 → 7806 | 6957 → 6999 | 40010 → 40649 | 19 | +0.7% |
| dialog | 3651 | 4477 → 4576 | 1910 → 1953 | 1697 → 1721 | 9463 → 10052 | 3 | +2.3% |
| auto | 37654 → 37876 | 20935 → 21053 | 7773 → 7824 | 6951 → 6991 | 37654 → 37876 | 1 | +0.7% |
| autoAndDialog | 41305 → 41527 | 25613 → 25830 | 8153 → 8206 | 7223 → 7263 | 47117 → 47928 | 4 | +0.7% |
| tableAndForm | 29608 → 30213 | 46559 → 47224 | 17741 → 17956 | 16131 → 16341 | 90797 → 92572 | 18 | +1.2% |
| dialogToast | 4018 | 7556 → 7655 | 3196 → 3243 | 2835 → 2865 | 14333 → 14922 | 5 | +1.5% |
| pagination | 6006 → 6044 | 4776 → 5056 | 2268 → 2372 | 2063 → 2140 | 14263 → 14890 | 3 | +4.6% |
| table | 15239 | 32559 → 32966 | 12507 → 12655 | 11371 → 11546 | 61919 → 62848 | 14 | +1.2% |
| form | 14369 → 14974 | 15086 → 15480 | 6228 → 6370 | 5645 → 5778 | 33332 → 34859 | 6 | +2.3% |
| data-form | 1544 | 17334 → 17728 | 7007 → 7155 | 6345 → 6465 | 37179 → 38706 | 8 | +2.1% |
| select | 157 | 15367 → 16599 | 6202 → 6630 | 5628 → 6020 | 33264 → 36826 | 9 → 10 | +6.9% |
| tree | 9800 → 11165 | 7972 → 9217 | 3505 → 3981 | 3135 → 3606 | 18620 → 22630 | 4 → 5 | +13.6% |
| date-picker | 170 | 12307 → 12989 | 5292 → 5557 | 4777 → 5007 | 28284 → 30614 | 9 → 10 | +5.0% |
| upload | 168 | 6814 → 7534 | 3008 → 3280 | 2669 → 2915 | 14655 → 16905 | 4 → 5 | +9.0% |
| app-layout | 4971 | 7579 → 7678 | 3140 → 3181 | 2810 → 2841 | 14573 → 15162 | 5 | +1.3% |
| list-page | 689 | 34414 → 34670 | 13173 → 13283 | 11981 → 12056 | 65537 → 66278 | 17 | +0.8% |
| agri | 9869 | 86595 → 87223 | 32561 → 32767 | 28785 → 29030 | 161415 → 163238 | 50 | +0.6% |

The shipped self-contained `netbaui.min.js` is 20,976 → 21,094 bytes, gzip 7,772 → 7,823, Brotli 6,969 → 7,014. The auto projection above re-minifies the readable bundle. The distribution contains 100 files, 951,559 → 981,418 bytes including alternative formats. Rebuilding in a new Node process after one warm-up took 606 → 603 ms median of nine, excluding package-manager startup.

The extra module requested by some controls is the existing guarded handle. Tree adds a partial disclosure path, teardown and reentry checks. Select adds a mounted-option update path and cancellation checks. These have a measurable cost on small imports. Keep native controls for simple inputs. No stylesheet or unrelated feature is needed to use a single JS component.

## Acceptance and coverage

| Suite | Baseline pass / skip | Candidate pass / skip |
|---|---:|---:|
| Compiler | 65 / 0 | 65 / 0 |
| Other Node | 18 / 0 | 18 / 0 |
| Chromium 141.0.7390.37 | 166 / 0 | 191 / 0 |
| WebKit 26.0 | 165 / 1 | 190 / 1 |
| Firefox 142.0.1 | 165 / 1 | 190 / 1 |
| Total | 579 / 2 | 654 / 2 |

Zero failures in the final runs. Added 25 browser cases per engine. Counts exclude repeated executions under `check` and focused reruns. Forced colors emulation is Chromium-only. Chromium and WebKit used a two-project selection in temporary macOS copies. Firefox ran with the repository configuration on Rocky Linux 10.3 x64, Node 22.18.0, using Playwright's fallback Linux build. No production test or skip condition changed. No native Windows session, physical touch device or assistive technology session was run. Windows paths are simulated in compiler tests. No CI configuration was present.

Touch taps at 390 px verify tree expansion, selection and leaf semantics. Chromium screenshots of Agri and Admin at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 px were byte-identical across revisions. All 11 compiled example HTML files were identical. Generated site JS rose from 87,287 to 88,856 bytes in 54 files. CSS-only consumption requested no JS. A separate source-free consumer checked 100 reproducible files, 24 standalone entries and 38 controller contracts, including repeated initialization and recreation for 34 host-bound controllers. Toast, notification, loading and confirmation use their own close or settlement paths.

During development the new profile initially requested a nonexistent `dist/auto.js`. The corrected harness reads the actual package export for both versions. The touch and native constraint tests first reproduced failures, then passed after the fixes.

## Timings

Milliseconds, median of three run medians. The new lifecycle probe uses 3 warm-ups then 21 samples per operation. Table sizes range from 100 through 100,000, form sizes from 10 through 1,000 and input sizes from 100 through 10,000. Query recovery uses 5 warm-ups then 21 samples, each paging sample averages 40 moves with layout. The existing table, layout and input scripts use 2 warm-ups and 9 timed samples. A compiler run uses 5 repetitions. Layout measurements force style calculation and layout where indicated. Timing control methods alone excludes deferred paint. Short samples can round to zero.

| Operation | Baseline | Candidate | Change |
|---|---:|---:|---:|
| Table 100k init / first layout | 3.2 / 0.8 | 3.3 / 0.8 | +3.1% / 0% |
| Search CPU / with layout | 3.0 / 3.6 | 2.9 / 3.4 | −3.3% / −5.6% |
| Boolean filter CPU / UI after search | 0.9 / 1.4 | 0.9 / 1.3 | 0% / −7.1% |
| Date filter CPU (Node) / browser setter | 2.913 / 4.3 | 2.900 / 4.2 | −0.4% / −2.3% |
| Date + boolean CPU / setter | 5.24 / 5.3 | 4.92 / 5.0 | −6.1% / −5.7% |
| Number / text sort with layout | 17.7 / 88.9 | 17.7 / 89.0 | 0% / +0.1% |
| Cached page with layout / recovery | 0.590 / 4.7 | 0.615 / 4.7 | +4.2% / 0% |
| Change page size / select visible page | 0.05 / 0.01 | 0.05 / 0.01 | 0% / 0% |
| Replace with layout / refresh / destroy | 3.3 / 2.8 / 0.1 | 3.4 / 2.8 / 0.1 | +3% / 0% / 0% |
| Pagination, 100 moves, per move | 0.006 | 0.006 | 0% |
| Form 1k init / load | 0.4 / 0.3 | 0.4 / 0.2 | 0% / −33% |
| Last-field edit, per input in 40 edits | 0.050 | 0.0025 | −95% |
| Conditional visibility | 0.22 | 0.16 | −27% |
| One field / full validation | 0.2 / 0.5 | 0.2 / 0.4 | 0% / −20% |
| Submit / reset | 0.9 / 0.4 | 0.9 / 0.3 | 0% / −25% |
| Repeat load, 100 records | 3.7 | 1.3 | −65% |
| Select 10k init + open with layout, 50 rows | 3.3 | 2.9 | −12% |
| Select 10k typing / toggle | 0.15 / 0.15 | 0.1667 / 0.01 | +11% / −93% |
| AutoComplete 10k typing / arrow | 0.1667 / 0.06 | 0.15 / 0.06 | −10% / 0% |
| Tree 10k init / 20 expand-collapse pairs | 3.8 / 10.8 | 3.9 / 4.8 | +2.6% / −56% |
| Calendar 20 open-close pairs / 100 uploads | 11.6 / 3.9 | 11.8 / 3.9 | +1.7% / 0% |
| Layout 1k flat / 1k hidden | 7.9 / 1.7 | 8.1 / 1.6 | +2.5% / −5.9% |
| List mount / 100 detail mount-destroy pairs | 3.0 / 4.1 | 2.6 / 4.1 | −13% / 0% |
| Compiler 1k full / page edit / layout edit | 259.96 / 7.56 / 313.24 | 258.59 / 7.47 / 310.26 | −0.5% / −1.2% / −1.0% |

Median of per-run p95 values (21 samples) for combined filter CPU was 5.36 → 5.04, paging 0.7225 → 0.735, recovery 4.9 → 5.1, input 0.0525 → 0.0025, repeat 3.8 → 1.4 and toggle 0.16 → 0.02 ms. The separate review suite measured single-row selection with 100k rows at 0.1 → 0.1 ms (p95 0.2 → 0.2). One input run rounded to zero. Treat sub-millisecond ratios as estimates.

### Investigation of variation

The separate-process 20-link menu test varied from 0.3 to 1.1 ms at baseline and 1.2 to 1.3 ms on the candidate. The 1k-row page selection increased from 0.1 to 0.2 ms. Only these two cases exceeded +5% in all three matched pairs. Both use unchanged update logic. To check scheduling and timer resolution, a diagnostic run alternated both module graphs in one Chromium page for 31 rounds after five warm-ups. Six menu mounts with layout and teardown per batch gave 0.183 → 0.183 ms each. Forty page selections with layout averaged 0.1175 → 0.115 ms each. This check uses a different workload, so the separate-process results remain relevant.

Shell collapse/expand ×20 rose 2.7 → 2.9 ms, active changes ×100 rose 0.8 → 0.9 ms and 100-option Select open with initialization rose 1.0 → 1.1 ms. In the diagnostic run these measured 1.4 → 1.4, 0.2 → 0.2 and 0.75 → 0.75 ms including disposal for Select. Typing at 10k options took 0.160 → 0.164 ms in batches of 50. Fresh options avoid two attribute reads. Only mounted rows check for existing state. No further cache was justified. The compiler's 50-card layout edit varied from 1.82 to 1.97 ms (+8.2% median, third pair 1.81 → 1.80). Compiler code was unchanged. Recheck on target devices before attributing small differences to production changes.

## Memory and ownership

Each of three Chromium runs mounted and disposed a list, selection, detail, dialog, async editor and select for 10 + 100 + 5 × 200 cycles. Each cycle required one save and one validation despite duplicate submit attempts. Median time per cycle across complete runs rose 1.629 → 1.681 ms (+3.2%). At every post-GC checkpoint the document count was one, node count 19 and JS listener count zero. Median used heap in bytes follows.

| Cumulative cycles | 10 | 110 | 310 | 510 | 710 | 910 | 1110 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Baseline | 1721096 | 1764240 | 1800416 | 1847588 | 1859368 | 1863732 | 1864164 |
| Candidate | 1738020 | 1780684 | 1822264 | 1871536 | 1882972 | 1884720 | 1887884 |

The final difference was +23,720 bytes (+1.3%). In the independent 775-cycle four-control probe, heap ended at 1,329,820 → 1,328,704 bytes with 27 nodes and zero JS listeners. With handles retained, the first of 10k old Table records was collectable in both builds. Select and Tree sentinels survived replacement and destruction before the fixes and cleared at both checkpoints in all three final runs. These probes cover sampled records and JS heap. They cannot exclude other retained objects, browser-native allocation, JIT effects or application-owned promises.

Five existing 1,000-cycle suites instrument resources for interactions, data, forms, advanced inputs and layout. They cover timers, frames, observers, scroll locks, requests and temporary DOM as applicable. Keep explicit teardown. Run a longer pilot with real data, low-power devices and application cancellation before considering background sorting or virtualization. The 100k text sort remains a main-thread cost.

## 中文摘要

本次沿用 0.7.1 稳定性分支，保留四项前置修复。组件优先使用原生标记，按需导入。卸载前释放自己创建的实例，借用的控制器由调用方管理。自包含包和独立模块请勿在同一宿主重复绑定。重点改进了表单输入、重复字段、多选和树节点展开，部分小组件传输体积增加。三种浏览器执行合计 571 项通过，另有 83 项 Node 与编译器测试通过。真实 Windows、触摸设备和长时间生产负载仍待验证。
