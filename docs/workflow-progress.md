# Seven-stage implementation update

[简体中文](workflow-progress.zh-CN.md) · [Original 65 checks](audit-0.12.0.md) · [Development workflow](workflow.md)

See the [26 follow-up checks, scope and results](workflow-increments.md) for the latest work. The following record describes `bff0fa4`.

This update starts at main `4e617e7`. Version fields remain at 0.13.0. The historical checklist stays intact. Local project management (4.1) moved from partial to done. Studio creation and switching (4.2) moved from missing to done. Cross-process caching (5.7) moved from missing to partial. The other ratings still apply. That gives **39 done, 23 partial and 3 missing**. These results apply to the local candidate build. No new package has been published.

## Acceptance checks and limits

| Stage | Verified in this round | Remaining scope |
| --- | --- | --- |
| 1 Engineering | [Release and preview verification](serve-cli.md) return JSON. Template errors agree with `check` on file, position and code. Studio keeps the original error text and last successful routes. OpenAPI retains `level`. | Running listeners still log text. Errors without a location use `project` at 1:1. |
| 2 Templates | [SSG and SSR](ssr-templates.md) support whole native label attributes, loops, fallbacks and quote escaping in all three output modes. Release validation rejects text markers moved into attributes or labels changed to handlers. | No dynamic URLs, styles, concatenated expressions or component arguments. CSR stays in the page script. |
| 3 Data | [OpenAPI](openapi-cli.md) maps nested rows, counts and details. Tests cover local references, recursion, ambiguity and write-only fields. Generated pages requested rows, passed the page number and opened details against a mock HTTP API. | Applications own cursor traversal. Paging protocols differ across services. |
| 4 Studio | The [project launcher](dev-studio.md) creates, starts, switches and stops projects. Editor and preview origins and draft state are isolated. All eight static blocks round-trip. Theme history covers continuous changes and reset. | Direct child projects only. No arbitrary handwritten HTML import, reference-aware page renaming or general event editor. |
| 5 Compilation | Verified encoding pairs can be reused on restart. Tests cover old records, missing variants, corruption, unmanaged edits and single-page changes. Every file is compared to a clean build. | Parsing, transforms and linking still run. Applications manage computed resource URLs. |
| 6 Delivery | `test` checks visible frames and disclosure summaries. NetbaServer 0.1 `4c4c414` and NetbaRuntime `7769724` passed root and `/ops/` tests for identity, Brotli, Gzip, 406, HEAD wire lengths, mount boundaries and standalone SSR. | No general JS hot replacement, production source maps or remote traffic switch. The host example serves static files. |
| 7 Compatibility | `scripts/pack-compiler.mjs` compares a new release with two separate builds with an empty PATH. The rollback check verifies original assets, routes and the exact generator write set. | Private pre-1.0 distribution. No universal upgrade command, public installation channel or 1.0 deprecation schedule. |

## Check upgrades and rollback

Use verified, extracted kits for the same platform. Supply the original 0.12.0 Fleetdesk fixture with local `operations.yaml` and its managed files. The last argument is optional. Run from the checkout with trusted samples. All changes are applied to temporary copies.

```sh
node scripts/review/upgrade.mjs "$KIT_012" "$KIT_NEW" "$FLEETDESK_012" "$KIT_0111"
```

| Input | Verified outcome |
| --- | --- |
| Shell created with 0.11.1 | The candidate checks and releases the project. Switching back to the old executable and output preserved hashes for all 13 original files. |
| Fleetdesk and native 0.12.0 | All 8 changes were predicted and confined to managed files. The next sync was clean. All six routes matched. The old tool reverified all 46 original SSR release files. |
| Candidate kit | Keep the executable, `ui/` and optional wrapper together. The new binding locations and host helpers require a matching build. |

For a real project, start from a copy. Review `openapi --json` before applying `--write --expect HASH`. Keep the prior kit, source, `.netbaui/`, configuration and release together. Use a new directory for `release` and run `preview --check`. Restore the prior set together if necessary. Save editor drafts before closing a tab or stopping a project.

## Repeat the performance check

From the checkout, pass two extracted kits for the same platform. The script copies identical Fleetdesk sources from the baseline kit, clears PATH, alternates the tools and checks SHA-256 for every output after each build. Each median includes process startup and uses ten runs after two warmups. The edit case changes the shift preview text. Site totals use the original bytes for files without a smaller encoding. They do not measure a single navigation.

```sh
node scripts/review/restart.mjs "$KIT_BASE" "$KIT_NEW"
```

Measured on macOS arm64 with the `4e617e7` kit and the candidate. Both report 0.13.0. Node 24.22.3 drove the comparison.

| Operation | Baseline ms | Candidate ms | Time change |
| --- | ---: | ---: | ---: |
| Clean build | 100.03 | 101.69 | +1.7% |
| Unchanged build after restart | 100.26 | 37.38 | -62.7% |
| Check with existing output | 99.57 | 38.32 | -61.5% |
| List OpenAPI operations | 3.16 | 3.15 | -0.4% |
| Restart after a one-page edit | 100.99 | 39.98 | -60.4% |

The clean median rose by 1.66 ms. Gains were concentrated in builds that could reuse encodings. All 46 files matched byte for byte on every build. Site totals stayed at 119,032 B raw, 35,193 B with Brotli and 41,031 B with Gzip.

In 24 concurrent macOS startup trials, two watchers received creation events from before registration and compiled an extra page. The startup filter reduced this to zero across 24 debug and 24 release trials. Deletions, renames, rescans and indeterminate timestamps still reach invalidation.

## Regression results

The all-features Rust workspace passed 58 tests. All 701 golden cases matched in both exact and minimal comparisons. The native project suite passed 101 tests, the compiler suite 71 and the component and related unit suites 42.

Out of 546 Chromium and WebKit tests on macOS, 542 passed on the first attempt, three WebKit navigations timed out and passed on retry, and one was skipped. All six cases with navigation timeouts across two runs passed with one worker and no retries. Firefox on the Linux test machine passed 272 tests and skipped one. Both skips cover a forced-colors emulation test specific to Chromium.
