# NetbaUI compiler review · 0.7.1

[Using the compiler](compiler.md) · [Mapping inventory](compiler-components.md) · [中文指南](compiler-optimization.zh-CN.md) · [Measurement data](compiler-review-0.7.1.json) · [Historical 0.7.0 report](compiler-performance.md)

## Baseline and method

The clean local `main` tree at `4edef63839b0c43f64182ea8f47d372f71a24c42` (0.7.0) was isolated before editing. Both checkouts used the same lockfile, Node 24.22.3, pnpm 12.4.1, macOS 27.3.1, Apple M4 arm64 (10 cores, 16 GiB) and local temporary storage. Filesystem caches were allowed to warm. No network is required by the compiler. The earlier documentation describes a separate run.

The unchanged [benchmark](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark.mjs) measures five fresh builders per case, each with empty output, a page edit and a layout edit. Pages call one shared layout, two nested includes and a repeated custom card containing a labelled input. Settings include minification, full CSS, automatic modular initialization and no public manifest. Wall time includes discovery, output validation, hashing and publication. Explicit GC, fixture writes and final byte and manifest comparisons are outside timing. Retained heap is the post-GC delta after the full build. No p95 is inferred.

| Pages × cards | Full ms | One page ms | Layout ms | Retained MiB |
| --- | ---: | ---: | ---: | ---: |
| 1 × 3 | 2.21 → 2.08 | 1.61 → 1.38 | 1.44 → 1.20 | 0.07 → 0.15 |
| 10 × 3 | 7.42 → 5.15 | 1.95 → 1.28 | 6.11 → 4.04 | 0.11 → 0.17 |
| 100 × 3 | 47.49 → 31.90 | 5.81 → 1.89 | 52.14 → 33.23 | 0.84 → 0.73 |
| 1,000 × 3 | 394.03 → 250.30 | 40.62 → 8.07 | 460.76 → 295.62 | 8.26 → 6.38 |
| 1 × 50 | 5.14 → 3.51 | 4.39 → 2.95 | 3.21 → 1.74 | 0.33 → 0.28 |

Process peak RSS was 230,144 → 226,768 KiB. Small fixtures retained slightly more heap. Both 1,000-page builds generated 860,890 HTML bytes, 39,521 CSS bytes and zero JS bytes. The 10 ms single-edit goal was exploratory. Timings on other machines will vary.

[Additional runs](https://github.com/sskycn/netbaui/blob/487f064916f0d617a78724bd529741d85c3a184f/compiler/review/measure.mjs) warm up on 50 pages, then report five medians per case. This sequence includes a warm full build with existing output and fresh parse caches, followed by a no-change build before editing. It times the build call separately from constructing its builder. The JSON includes CPU time and page counts where collected. Node launch with an empty program took 20.718 → 20.691 ms. One cold dynamic import sample took 11.07 → 11.80 ms. These values do not measure the whole CLI.

| Workload | 0.7.0 ms | 0.7.1 ms | Pages rebuilt in 0.7.1 |
| --- | ---: | ---: | ---: |
| 1,000 fresh | 442.059 | 240.741 | 1,000 |
| Warm full | 343.005 | 141.127 | 1,000 |
| No change | 38.250 | 6.053 | 0 |
| Page | 38.644 | 6.699 | 1 |
| Layout | 519.519 | 290.491 | 1,000 |
| Shared component | 518.119 | 293.744 | 1,000 |
| Replace image | 46.040 | 6.880 | 1 |
| Create | 45.240 | 12.406 | 1 |
| Rename | 45.498 | 12.202 | 1 |
| Delete | 46.583 | 11.870 | 0 |
| Correct invalid component | 46.545 | 12.267 | 1 |
| Clean verification build | 435.453 | 240.337 | 1,000 |
| 25 pages, 16 nested navigation files and 150 links | 42.974 | 15.152 | 25 |
| Replace their shared image | 38.339 | 8.032 | 25 |
| 5,000 lightweight pages | 987.836 | 875.575 | 5,000 |
| Lightweight warm full | 495.937 | 390.981 | 5,000 |
| Lightweight no change | 193.510 | 30.995 | 0 |
| Lightweight edit | 192.720 | 31.248 | 1 |

## Architecture and findings

The CLI converts flags to builder settings. `html.mjs` validates HTML5 source trees and expands local composition. `components.mjs` reserves IDs, emits native elements, checks associations and collects actions. `assets.mjs` resolves static dependencies and injects CSS and ESM references. `styles.mjs` selects source modules. `chunks.mjs` optionally links the resolved JS graph. `index.mjs` joins page records into a sorted manifest. `output.mjs` verifies ownership and stages publication. `dev.mjs` handles watching and preview. No compiler package enters the browser.

The [inventory](compiler-components.md) covers 35 mappings, two structural children and four composition tags. The 11-page example uses 92 instances and 13 shared types. Native UI sources, exports, controllers, public classes and tokens stay unchanged. No new runtime or build dependency was introduced.

| ID and priority | Source and evidence | Cause and resolution | Verification, limit and status |
| --- | --- | --- | --- |
| C01 P0 | `index.mjs project`, `dev.mjs watchProject`. Config edits previously required restart. | Builder settings and the source watcher had separate lifetimes. Re-read JSON, reset changed settings and observe the config path including replacements. | Atomic saves, invalid config, recovery and renamed directories verified. Host and port still require restart. Fixed. |
| C02 P0 | `html.mjs compose`. An early optimization missed entity-encoded parameter delimiters. | Testing only raw markers skipped substitution after decoding. Check sources containing ampersands too. | Regression covers text, attribute and missing parameter. Fixed before release. |
| C03 P1 | `output.mjs publish`. One edit caused 2,002 hashes and 1,003 reads. | Every page and prior output was rehashed. Retain generated hashes and verified file snapshots. Recheck changed and retired bytes. | Two hashes and three reads. External edits, deletion and rollback verified. Still checks each destination. Fixed. |
| C04 P1 | `html.mjs parse, cloneTree, compose`. Cloning cost 64.62 ms on a full profile. | General deep copying duplicated cyclic location records. Retain coordinates and copy mutable nodes, attributes and parent links. Skip redundant document tokenization when unambiguous. | Clone 4.13 ms. Mapping fixtures and differential builds pass. Ambiguous document starts may still parse twice. Fixed. |
| C05 P1 | `index.mjs project`, `assets.mjs assets`. Repeated source discovery and shared-path checks. | Reuse the page map, reverse dependency sets and resource buffers. Invalidate changed names, rediscover structural edits and recheck removed link targets. | No scans on ordinary edits. Shared asset changes still rebuild consumers. Fixed. |
| C06 P1 | `index.mjs build`. Error recovery prototype reached 227,328 KiB peak RSS. | Discarding immutable UI CSS on every error stranded successive buffers in retained page results. Keep previously committed live UI resources. | Stress peak 150,464 KiB. Finite stress coverage. Fixed. |
| C07 P2 | `components.mjs expandComponents`, `assets.mjs interaction`. Comment-only wrappers and repeated listener bodies. | Separate comments from visible content and share the trigger helper for multiple actions. | Comments survive. Modular initializer total 1,556 → 1,415 bytes. Required field and region structure retained. Fixed. |
| C08 P2 | `index.mjs configure`, `assets.mjs assets`. Generic config errors and stale importer locations. | Carry the current importer chain and derive source positions when needed. | Nested module and config fixtures pass. Repeated identical references can point at the first occurrence. Improved. |
| C09 P2 | `styles.mjs selection`, `chunks.mjs splitModules`. A button loaded all CSS and the Agri route required 51 requests. | Select whole modules and optionally split ESM once across entries. | 12,320 CSS bytes for the button. 31 Agri requests with shared JS. See mode costs below. Implemented as options. |
| C10 P3 | `output.mjs publish`, `chunks.mjs splitModules`. Metadata work scales with outputs and shared JS re-links the graph. | Investigate portable change tracking and incremental linking with explicit invalidation. | Deferred pending ownership, identity and memory evidence. |

## Incremental work, ownership and memory

A builder owns one graph. Its immutable source cache is keyed by source-relative path. Resource keys distinguish checkout and project files and file versus module processing. Page-specific option rewrites are excluded from reuse. Entries track transitive source dependencies separately from navigation. A content edit follows reverse edges. A removed page also invalidates referrers. Full builds and checks clear parse and resource caches. A configuration change resets the graph. Explicit incremental callers must supply the entire change set, including both sides of moves.

Only successful publication commits page records. Failed edits remain pending, abandoned resources are discarded, and a retry rediscovers entries. Successful builds prune cached sources and assets against live references. Binary files stay as buffers. `check` validates without publishing. The private ownership record is read on every build. Every destination and its parent directories are checked, rejecting links, collisions and escapes. An untouched output can reuse a verified hash only within that builder when the recorded digest, device, inode, size, mtime and ctime in nanoseconds match. Full builds, checks, replacement and deletion verify existing bytes. Missing outputs can be restored. Publication stages changes and rolls back ordinary rename errors. Use one writer on a local filesystem. Coarse metadata, concurrent mutations and machine crashes are outside the snapshot guarantee.

[Profiling](https://github.com/sskycn/netbaui/blob/487f064916f0d617a78724bd529741d85c3a184f/compiler/review/profile.mjs) uses Node 24 load hooks and synchronous API counters in a separate process. These count JS calls including state I/O. Native library internals and kernel calls are outside the probe. One instrumented 1,000-page sequence follows warm-up.

| Operation | Directory scans | stat + lstat | Reads | Read bytes | Writes | Hashes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full | 1 → 1 | 20,041 → 3,041 | 1,005 → 1,005 | 290,750 → 290,750 | 1,002 → 1,002 | 1,001 → 1,001 |
| No change | 1 → 0 | 12,036 → 1,034 | 1,002 → 1 | 978,440 → 78,029 | 0 → 0 | 2,002 → 0 |
| Page | 1 → 0 | 12,044 → 1,037 | 1,003 → 3 | 978,689 → 79,137 | 2 → 2 | 2,002 → 2 |
| Layout | 1 → 0 | 19,037 → 2,036 | 1,003 → 1,002 | 978,598 → 939,077 | 1,001 → 1,001 | 2,002 → 2,000 |

The three page-edit reads cover source, state and the old target. Writes remain the changed HTML and state. Full-build realpath calls fell from 7,002 to 1,008 and mkdir calls from 1,003 to 4. Each of 1,004 sources parsed once on both versions. Tokenizer passes went from 1,005 to 1,004. Sampled parse, clone, expansion and serialization times in ms were 19.63 → 20.75, 64.62 → 4.13, 27.69 → 23.17 and 3.80 → 3.30. The main saving came from copying and filesystem work.

The 100-page watch probe takes ten independent edit medians. The first parallel observer event took 0.847 → 0.690 ms, detection including the 90 ms debounce 93.054 → 92.810 ms, build 19.616 → 7.130 ms and total 113.020 → 101.005 ms. Keep the debounce to coalesce editor writes. During verification, atomic config replacements could lose the next event. Polling only the config at 100 ms passed 12 consecutive targeted repetitions. Source observation remains native and recursive. Events during a build queue behind it. Closing releases timers and watchers.

The 50-page stress run used 1,000 rounds of rotating and repeated edits, unique includes, image changes, deletions, failed builds and recovery, plus layout edits every tenth round. Post-GC checkpoints every 100 rounds ended at 10.26 → 10.47 MiB heap, 6.39 → 4.64 MiB external memory and 161,136 → 150,464 KiB process peak RSS. Candidate checkpoints held 54 sources, one resource, 250 reverse edges, 50 pages and 51 outputs. All counts reached zero after disposal. This bounded run cannot rule out all leaks.

## Native output and deployment

For example, `compileHTML` with `htmlMode: "compact"` transforms the following field.

```html
<nb-input label="农场" name="farm" required></nb-input>
```

```html
<div class=nb-field><label class=nb-label for=nb-1>农场</label><input class=nb-input name=farm required id=nb-1></div>
```

HTML attribute ranges come from parsing serialized output. Quoted text, whitespace between elements, comments and inert content are preserved where changing them could alter meaning. A comment-only card gives `<section class="nb-card"><!--marker--></section>` in readable mode. The lookup examples each contain 17 elements, depth 8, 21 attributes and 11 class tokens. Label focus, required validation, submission, computed styles and geometry matched without scripts. Handwritten markup uses an explicit ID and `main` landmark. The existing `nb-container` mapping produces a div. Authors can supply a native main for that landmark.

[Site inventory](https://github.com/sskycn/netbaui/blob/487f064916f0d617a78724bd529741d85c3a184f/compiler/review/site.mjs) counts unique referenced files, including 271 bytes of SVG, excluding the optional public report and private state. Initialization entry bytes are a subset of JS. Compression is summed per file using Node gzip and Brotli defaults. Each example profile has 341 elements, maximum depth 10, 533 attributes, 224 class tokens and zero empty card or drawer regions.

| Site configuration | Files | HTML | CSS | JS | init | Raw | gzip | Brotli |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.7.0 examples | 68 | 17,243 | 40,451 | 86,531 | 1,556 | 144,496 | 59,578 | 50,472 |
| 0.7.1 unchanged settings | 68 | 17,243 | 40,451 | 86,390 | 1,415 | 144,355 | 59,602 | 50,489 |
| Preset | 68 | 16,343 | 40,451 | 86,390 | 1,415 | 143,455 | 59,383 | 50,637 |
| Preset + page CSS | 72 | 16,315 | 112,078 | 86,390 | 1,415 | 215,054 | 76,180 | 65,508 |
| Preset + shared JS | 42 | 16,343 | 40,451 | 83,740 | 6,397 | 140,805 | 53,225 | 46,215 |

The [JSON](compiler-review-0.7.1.json) records each page and group across six profiles, including `guide` (page CSS, shared JS, `/guide/` base). Missing file categories are zero. Per-page CSS preserves source order with whole modules including theme, density, focus, disabled and forced-color rules. Public token pruning was excluded because custom overrides can be consumed outside the source graph. Unknown dynamic content falls back to full CSS as described in [production options](compiler.md#production-options).

| Baseline → preset + page CSS | HTML | CSS | JS | Raw | Elements / depth |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single button | 179 → 175 | 39,521 → 12,320 | 0 → 0 | 39,700 → 12,495 | 6 / 3 |
| Lookup | 697 → 662 | 39,521 → 17,122 | 0 → 0 | 40,218 → 17,784 | 17 / 8 |
| Handwritten lookup | 757 → 722 | 39,521 → 17,122 | 0 → 0 | 40,278 → 17,844 | 17 / 8 |
| Two-page guide | 1,630 → 1,566 | 39,521 → 32,271 | 0 → 0 | 41,151 → 33,837 | 42 / 7 |
| Interactions | 3,013 → 2,788 | 39,521 → 22,234 | 16,869 → 16,728 | 59,403 → 41,750 | 48 / 9 |
| Searchable select | 755 → 710 | 39,521 → 39,521 | 18,816 → 18,816 | 59,092 → 59,047 | 18 / 7 |

The five-page Agri subset has 8,841 authored dependency bytes on each revision. Its isolated minified modular builds took 43.839 → 41.315 ms full, 4.172 → 1.780 ms for farm details and 8.843 → 5.606 ms for layout changes. In the complete examples, switching from baseline to preset with shared JS changes Agri inventory from 51 to 32 files, HTML 10,391 → 9,882, CSS 40,451 → 40,451, JS 69,192 → 67,574 and total 120,305 → 118,178 bytes. The application script fallback keeps the full theme.

## Browser transfer and rejected trade-offs

[Network measurements](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/review/network.mjs) use Chromium on loopback, one warm-up and five new contexts per route. HTML is uncached. Other resources are cacheable for 600 seconds. Counts include documents. Bytes sum successful response bodies without compression or headers. The JSON also records browser transferSize estimates and DOMContentLoaded end times. The interval from DOMInteractive to that event includes module work and other delays. Neither metric isolates JS execution. Timing differences on loopback have limited predictive value.

| Route, baseline → preset + shared JS | Requests | Payload bytes |
| --- | ---: | ---: |
| Interactive, cold | 14 → 8 | 59,403 → 58,141 |
| Searchable select, cold | 13 → 7 | 59,092 → 58,226 |
| Agri dashboard, cold | 17 → 14 | 60,952 → 60,634 |
| Farms, next | 16 → 8 | 32,981 → 31,909 |
| Details, next | 4 → 3 | 3,099 → 3,111 |
| Devices, next | 4 → 3 | 2,488 → 2,696 |
| Settings, next | 10 → 3 | 20,785 → 19,751 |
| Agri five-page path | 51 → 31 | 120,305 → 118,101 |
| Dashboard revisit | 1 → 1 | 3,142 → 3,025 |

Dashboard DOMContentLoaded was 30.3 → 24.7 ms. The shared inventory includes a 77-byte options entry that the route did not request. Static pages preserve script-free operation. The production tree is independently deployable, with no requirement to ship the compiler, source fragments or development modules.

- Keep modular JS by default. Shared chunks reduce requests, but move dependency code into entry files, increasing total initializer file bytes to 6,397. Two intermediate Agri pages transferred more bytes. Separate per-entry bundles were excluded to avoid duplicated module state. Their size was not measured.
- Prefer page CSS for a small isolated page. Keep site-wide sharing for related pages. Page selection increased example CSS by 71,627 bytes. The two-page static guide needed four requests instead of three. The preset alone slightly increased total Brotli bytes. Leave compact output optional.
- Discard the failed-build cache-clearing prototype. Test variants reverting tree handling, reducing timestamp precision or skipping configuration checks still peaked above 227,000 KiB. Keeping live UI buffers addressed that workload without giving up precision or config reloads.
- Keep validation and deterministic output on the measured path. Persistent cross-process caches and worker pools remain unmeasured proposals. The next useful work is cross-filesystem verification, larger real application traces, and evaluating shared graph relinking costs before adding cache complexity.

## Acceptance

- Frozen install, UI and example builds, analysis, compiler tests, Node tests and lint ran. Compiler cases increased from 52 to 61. The other 16 Node tests passed on both trees. Consumer review reproduced 100 files, 24 standalone entries and 38 controller contracts. The CLI retains `init compile build check analyze watch dev`, existing flags and JSON defaults. With standard directories no config file is necessary. Generated files can be inspected or copied independently. Edit sources or deploy a separate copy to avoid ownership conflicts.
- Differential seed 710031 compares the manifest, file set and bytes to a fresh build through 32 edits, failure recovery, a directory rename and config change. Separate tests exercise file tampering with restored mtime, obsolete outputs, staging failure, event queueing, literals, nested diagnostics and dynamic style selection. The benchmark also compares the final build with fresh output.
- Playwright 1.56.1 ran Chromium 141.0.7390.37 and WebKit 26.0 on macOS. Local Firefox startup failed at sandbox initialization. The isolated local `pnpm check` used those two projects and Firefox 142.0.1 ran separately on Rocky Linux 10.3 with Node 22.18. Baseline and final suites each had 283 local passes, 141 Linux passes and two existing forced-colors skips. The console also reported a harmless NO_COLOR / FORCE_COLOR conflict. No Windows or physical mobile testing.
- An additional 17 cases per engine passed against isolated static output mounted at `/guide/` with page CSS and shared JS. Tests include the existing stand-alone site cases and [comparisons](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/review/compare.spec.mjs) for layout, action states and module identity. All seven Agri viewport comparisons per engine matched at 360, 390, 768, 1024, 1280, 1440 and 1920 px. Screenshot differences are logged for manual review. The final run logged none. Representative 390 px drawer and 1280 px desktop captures were inspected. Comparisons include light, dark, system, compact, long Chinese text, validation, disabled, hover, keyboard focus, inserted controls, an empty list and open overlays. Wait for transitions to settle before sampling styles.
- The dashboard, shared header and sidebar, farm list, detail, devices and settings use local demonstration behavior. No separate application repository is needed. Clean default, shared JS and non-root deployment outputs were compared byte-for-byte with the browser fixtures after the final parameter regression fix. The paired measurements precede that last guard for entity-containing sources. Those synthetic timing inputs contain no encoded parameters. A separate five-run benchmark on the final checkout confirmed 236.78 / 7.02 / 290.64 ms for 1,000-page full / edit / layout, 6.38 MiB retained and 226,416 KiB process peak RSS. The table keeps the original paired measurements.

## Reproduce

Run from the 0.7.1 checkout at `487f064` with the Git baseline available locally and the matching Playwright browser builds installed. Use the same shell for each block. For a machine without all browsers, run the relevant Playwright projects separately with `--project=chromium --project=webkit` or `--project=firefox`. Keep the repository configuration unchanged.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm build:compiler
pnpm test:compiler
pnpm benchmark:compiler
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
pnpm check
pnpm review:consumer
```

The comparison uses this checkout's development-only probes for both revisions. The archive shares the exact installed dependencies. The final two commands need browser access and loopback ports.

```sh
review=$(mktemp -d)
review=$(cd "$review" && pwd -P)
mkdir "$review/base"
git archive 4edef63839b0c43f64182ea8f47d372f71a24c42 | tar -xf - -C "$review/base"
ln -s "$PWD/node_modules" "$review/base/node_modules"
(cd "$review/base" && node scripts/build.mjs && node --expose-gc compiler/benchmark.mjs)
for root in "$review/base" .; do
  for mode in timing profile large watch stress; do
    node --expose-gc compiler/review/measure.mjs "$root" "$mode"
  done
  node compiler/review/site.mjs "$root" "$review/sites"
done
node compiler/review/network.mjs "$review/sites"
REVIEW_SITES="$review/sites" pnpm exec playwright test --config compiler/review/playwright.config.mjs --output="$review/screens"
```

The stored JSON pairs baseline and candidate in that order. Profile data summarize the per-source parse map as unique source count and maximum calls per source. Rerunning the probe emits the complete map.
