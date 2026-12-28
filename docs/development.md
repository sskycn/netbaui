# Development and distribution

Use Node.js 22 or 24 and the pnpm version pinned in `package.json`. Run commands from the repository root.

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install the locked development tools |
| `pnpm exec playwright install chromium firefox webkit` | Download the browser engines for the current platform |
| `pnpm build` | Resolve local imports, generate four CSS assets and report compressed sizes |
| `pnpm dev` | Build once and serve the examples on loopback port 4173. Set PORT to change it |
| `pnpm lint` | Parse source CSS, check naming and prohibited resources and resolve imports |
| `pnpm test` | Build, run Node distribution checks and start Playwright with its own temporary server on port 4186 |
| `pnpm check` | Run lint followed by the complete test pipeline |

Run `pnpm build` after changing source CSS. The preview server has no watcher. Run `pnpm exec playwright test --project=firefox` to isolate one engine after building. Other project names are `chromium` and `webkit`. Browser binaries need compatible host libraries. An engine startup failure leaves its tests unverified.

## Source and distribution

- `src/netbaui.css` is the core entry point. Edit its imported files and regenerate `dist/`. The reset stays separate. Lightning CSS handles parsing, import resolution and minification. Playwright is test-only.
- Serve either readable or minified core CSS as `text/css` over HTTP. A Rust application can embed the same file with `include_bytes!` and return its bytes with that content type. Consumers need no Node.js process.
- The local package exports `@netba/ui/styles.css`, `@netba/ui/reset.css`, `@netba/ui/dist/*` and `@netba/ui/src/*`. Link it from a neighboring project with `pnpm add link:../netbaui` after building. The reset intentionally affects unclassed elements. Load it only with host approval.
- For modular use, keep the source directory structure and load the foundation followed by the required files. These paths illustrate direct use from the repository root.

```html
<link rel="stylesheet" href="src/foundation.css">
<link rel="stylesheet" href="src/components/button.css">
<button type="button" class="nb-button nb-button-primary">Save</button>
```

The foundation includes tokens, themes, typography and common states. Controls share `controls.css`. Labels and help use `field.css`. Tags, badges and alerts share `status.css`. Layouts share `layouts/layout.css`. The remaining components use files named after the component.

## Build measurements

Version 0.1.0, measured in bytes with Node.js 24.22.3 and its default synchronous gzip and Brotli settings. The 15 KiB gzip goal applies to the core and is an optimization target. Compare the same tool versions when reviewing regressions.

| File in dist | Bytes | gzip | Brotli |
| --- | ---: | ---: | ---: |
| netbaui.css | 14,849 | 3,234 | 2,796 |
| netbaui.min.css | 12,876 | 3,064 | 2,693 |
| netbaui-reset.css | 214 | 171 | 126 |
| netbaui-reset.min.css | 163 | 148 | 101 |

## Review

The browser suite loads the production styles at 360, 768, 1280 and 1920 CSS pixels. Page JavaScript defaults to disabled. A separate test enables optional showcase controls. Forced colors are exercised in Chromium only. Tests save local screenshots under `test-results/`. Inspect them for clipped content, contrast, wrapping, focus, alignment and table overflow. Screenshots are regenerated on each run.

Use the [accessibility checklist](accessibility.md) and keep the [showcase](../examples/showcase/index.html), reference pages and both READMEs in sync. This CSS project has no TypeScript or separate formatting task.

## Phase 1 verification

The 0.1.0 clean build matched the four distribution files byte for byte. Both Node checks passed. Browser runs used matching CSS files across hosts.

| Engine | Host | Passed | Not applicable |
| --- | --- | ---: | ---: |
| Chromium 141 | macOS | 11 | 0 |
| WebKit 26.0 | macOS | 10 | 1 |
| Firefox 142 | Linux | 10 | 1 |

The two exclusions are the Chromium-only forced-colors test. Firefox could not start on the development Mac, so its suite ran separately on Linux. Chromium also opened all five pages directly from disk with page JavaScript disabled, retained focus at 2× emulated visual zoom and loaded the standalone foundation and button modules. These checks do not certify other browser versions, hardware devices or screen readers.
