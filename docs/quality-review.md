# Compiler and Studio quality review

[简体中文](quality-review.zh-CN.md) · [Workflow](workflow.md) · [Studio](dev-studio.md)

## Findings

The starting point was main `d16767d`, already at 0.13.0. The checksum-verified 0.12.0 macOS arm64 kit and the starting revision both reported NB7004 for an image in an inactive SSG branch. The measurements below use the starting revision as the control. No package version, public component contract, configuration or SSR manifest format changed.

| Area | Observation | Resolution and regression coverage |
| --- | --- | --- |
| `test` | The pre-render tree included inactive arms and missed empty text after substitution. | Check final SSG HTML with the renderer’s actual control flow. Map elements to original locations, including layouts. Deduplicate repeating diagnostics. `compiler/rust/tests/project.test.mjs` covers nested conditions, loops, empty collections, escaped text and empty names. |
| SSR and CSR | Neither has a build-time request or browser model. | Preserve conservative SSR checks on all arms and static CSR checks without executing scripts. These are regression controls. |
| CSS updates | A failed request advanced the revision and never retried. Changing media on a staged link also downloaded it twice in Chromium. | Wait for all enabled local sheets, then commit the group. Retain the old links on failure, timeout or cancellation. `tests/dev-reload.spec.mjs` checks retry, consistency and download counts. |
| Refresh scope | A global fingerprint reloaded unrelated pages and lost edits. | Use final page assets, including indirect imports. Keep the global revision for legacy clients and missing paths. No client is injected into production output. |
| Studio sync | An incompatible linked GET parameter was accepted and losing a parent could leave a bound descendant. | Validate field location, scalar compatibility, source and required query mappings. Review dependent removals in any field order. Conflicts leave the saved metadata and scripts intact. See `tests/studio-batch.test.mjs` and `tests/studio.test.mjs`. |
| Operation lookup | Repeated full scans were expensive. Stable ID priority already worked. | Index IDs and method/path pairs once per document. Preserve duplicate and ambiguity diagnostics, stable IDs before route fallback, and the existing order of controls. |

## Build boundaries

`project/graph.rs` owns dependency indexing, invalidation and the last published caches. Model-only edits reuse compilation, invalidate the rendered output and preserve pending source changes after failures. A JSON file explicitly referenced as an asset still goes through packing. Adjacent pages may share one parsed model during a build. `assets.rs` borrows retained transformations. `output.rs` reuses canonical state only after checking ownership and destinations. Studio checks an isolated candidate and skips copying bytes the candidate will replace.

The source graph feeds the packer and its removal decisions. The published manifest exposes the final page edges to transfer analysis, preview and Studio. Navigation targets remain validation dependencies, separate from assets fetched on page load. The regression in `compiler/rust/tests/project.rs` compares both the manifest and original, Brotli and Gzip files after model edits, failed builds, mixed edits, directory changes and unrelated edits.

## Measurements

Apple M4, macOS 27.3.1 arm64, Rust 1.100.0 release builds, warm OS file cache. The CLI measurements alternate versions for 11 measured pairs after one warmup pair. Times include launching `/usr/bin/time -l` and the CLI with an empty PATH. RSS is the median maximum resident set size in MiB. Each build used a new output directory. The OpenAPI 3.0.3 fixture has 500 GET array resources with integer IDs. Half are selected by operation ID and half by method and path. The two `openapi --batch batch.json --list --json` reports matched byte for byte.

| Scenario | Baseline | Updated | Change |
| --- | ---: | ---: | ---: |
| CLI · OpenAPI 500 (ms) | 27.191 | 12.567 | -53.8% |
| CLI · OpenAPI RSS (MiB) | 17.500 | 17.500 | 0.0% |
| CLI · Fleetdesk (ms) | 139.688 | 140.187 | +0.4% |
| CLI · Fleetdesk RSS (MiB) | 22.422 | 22.188 | -1.0% |
| 1,000 pages · full (ms) | 129.94 | 130.58 | +0.5% |
| 1,000 pages · one page (ms) | 3.83 | 3.96 | +3.4% |
| 1,000 pages · layout (ms) | 275.57 | 277.31 | +0.6% |
| 1,000 pages · no changes (ms) | 3.17 | 3.08 | -2.8% |
| 11 shared examples · full (ms) | 33.20 | 33.08 | -0.4% |
| 11 shared examples · one page (ms) | 2.27 | 2.45 | +7.9% |
| 11 shared examples · layout (ms) | 2.62 | 2.64 | +0.8% |
| 11 shared examples · module (ms) | 23.35 | 23.67 | +1.4% |
| 11 shared examples · no changes (ms) | 0.45 | 0.50 | +11.1% |
| 200 SSG pages · one consumer (ms) | 1.22 | 1.18 | -3.3% |
| 200 SSG pages · shared model (ms) | 61.92 | 45.62 | -26.3% |
| Project benchmark RSS (MiB) | 32.422 | 31.688 | -2.3% |

The project rows use the same updated `compiler/rust/examples/benchmark.rs` for both revisions. Each value is the median of five process medians, each computed over five builds without startup. The shared-model case rewrites all 200 pages. The project RSS covers the whole benchmark process. Small differences on one machine are descriptive. There is no general cold-build speedup.

All 46 Fleetdesk files matched across builds, including the manifest. The 15 original assets total 129,692 bytes. Their Brotli and Gzip alternatives total 36,271 and 42,321 bytes respectively. These totals exclude the manifest. The native CLI grew from 12,806,848 to 12,823,392 bytes. Three of the six pages remain script-free.

Chromium 141.0.7390.37, five fresh contexts per page via `pnpm benchmark:workflow`. The dashboard received 17,176 encoded body bytes on both builds. Median load changed from 24.2 to 23.0 ms and script time from 1.39 to 1.44 ms. The orders page received 29,991 bytes, with load changing from 25.9 to 25.2 ms and script time from 7.50 to 7.65 ms. These are local observations with sample data.

For seven CSS edits made just after a revision poll, median write-to-published-file time changed from 106.14 to 106.84 ms and time to computed style from 763.82 to 762.48 ms. Both versions requested 14 sheets across those edits. An unrelated CSS edit and a separate unrelated HTML edit produced two extra requests and one document reload before the fix, then zero of each with the draft intact. The 750 ms poll interval is unchanged. Updates are scoped to a page. All enabled same-origin linked sheets on an affected page are refreshed together.
