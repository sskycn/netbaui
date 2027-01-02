# NetbaUI contributor guide

Simple to write and understand. Native by default; no unnecessary runtime or abstraction. These instructions apply throughout the repository.

## Architecture

- NetbaUI is a framework-independent UI library with an optional Netba CLI adapter. Keep the core usable with plain HTML, CSS and JavaScript, frameworks, server-rendered pages and Rust-embedded assets. Framework adapters must be optional and isolated.
- Keep applications, services, databases, authentication, authorization, business rules and API contracts outside the library. Data-driven components accept caller-supplied data, callbacks or adapters; do not hard-code endpoints or response formats.
- Prefer semantic HTML, then CSS, then small progressive JavaScript enhancements. Basic visuals must work without JavaScript. The compiler is optional: direct CSS and ESM use must remain supported. Compile static syntax away where practical; do not introduce a framework runtime, virtual DOM or runtime template compiler.
- Solve concrete consumer needs with minimal, predictable APIs. Prefer composition and existing code over speculative abstractions. Keep dependencies minimal and target zero runtime dependencies; isolate and justify any optional dependency.
- Ship portable, inspectable standard HTML, CSS, ESM and static assets, including readable and optimized modular output. Do not require hydration, a Node.js production server or a CDN. Support independent imports and exclude unused features where practical.

## Implementation

- Prefer native controls and shallow markup; preserve browser behavior. Use custom elements, Shadow DOM or ARIA only when justified. Target WCAG 2.2 AA: support keyboard use, visible focus, focus management, accessible names and feedback, contrast, disabled states and reduced motion.
- Prefix public classes with `nb-` and custom properties with `--nb-`. Keep styles modular, responsive, themeable and easy to override; keep global reset and base styles opt-in. Avoid unnecessary specificity, `!important`, preprocessors and runtime CSS-in-JS.
- Use native DOM APIs and events, local state and standard ESM. Interactive instances must have explicit initialization and cleanup, prevent duplicate initialization, remain isolated and release listeners, timers and observers on destruction.
- Treat caller data as untrusted: use safe DOM APIs, never inject untrusted HTML or execute data as code, and preserve restrictive CSP compatibility. Handle invalid input predictably; never store credentials, tokens or sensitive application data.
- Avoid unnecessary work and allocations, especially for large data sets. Measure bundle sizes and meaningful regressions; base performance budgets on measurements.

## Repository and verification

- `src/` contains UI styles, controllers and declarations; `compiler/` contains the Node adapter, consumer examples and tests. NetbaCLI owns the Rust compiler; `docs/`, `examples/` and `tests/` contain guides, framework-free examples and tests. `dist/` is generated, not tracked. See `docs/development.md` and `package.json` for current workflows and commands.
- Before editing, inspect relevant source, documentation, configuration and tests. Keep changes focused and compatible where practical; document breaking changes. Update declarations, documentation, API inventory and consumer fixtures when public contracts change.
- Use Node.js 22 or 24, the pnpm version in `package.json` and Rust 1.100.0 as applicable. `pnpm build` generates production assets; `pnpm check` runs lint, builds, tests and type checks. Run relevant focused checks and Rust compiler checks for affected changes; consult CI and the development guide for details.
- Add or update tests appropriate to the change, covering public behavior, accessibility, interaction, error and disabled states, lifecycle, multiple instances, dynamic updates and standalone use as applicable. Exercise production assets in a framework-free page and test browser-dependent behavior in Chromium, Firefox and WebKit where practical. Do not run Firefox on macOS; the Linux test host is `ssh afxcn@192.168.2.101`.
- Write public documentation and source comments in English; add Simplified Chinese documentation where appropriate. Document component usage, API, customization, accessibility, cleanup and limitations. Examples must be complete, runnable and describe available behavior.
- After completing each task, commit the changes, merge the task branch into the intended target, clean up merged local and remote task branches where applicable, and push the target. Preserve unrelated work. Report checks run, failures and anything unverified or blocked; never claim an unexecuted check passed.
