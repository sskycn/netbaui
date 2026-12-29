# NetbaUI contributor guide

**Simple to write. Simple to understand. Native by default. No unnecessary runtime. No unnecessary abstraction.**

This guide applies to all contributors and coding agents across the repository.
**MUST** marks a requirement, **SHOULD** a recommendation that warrants justification for exceptions, and **MAY** an option.

At the time this guide was added, the repository had no implementation, build configuration, or test commands. The rules below define the target architecture. Examples illustrate design choices and make no claims about available components, packages, or files.

## Purpose and boundaries

NetbaUI is a lightweight, framework-independent, native-first Web UI library for reusable components, design tokens, layouts, interaction patterns, and optional build tooling. Intended consumers include Netba Console, Agri, enterprise management applications, IoT management platforms, data management applications, independent websites, and Web applications.

- The core MUST work with plain HTML, vanilla JavaScript, TypeScript, React, Vue, server-rendered or Rust-generated HTML, static sites, and embedded Web interfaces. Framework adapters MUST be optional and isolated. Keep framework lifecycle hooks, rendering models, and state management out of the core and its public API.
- The library MUST remain independent of applications, services, and databases, including NetbaIAM, NetbaDB, NetbaIoT, NetbaNotify, NetbaServer, Netba Console, and Agri.
- Applications own authentication, authorization, tenants, workspaces, user management, business rules, workflows, and API contracts. Components MAY provide generic controls for these tasks. Data-driven components MUST accept caller-supplied data, callbacks, or adapters. Never hard-code endpoints or response formats.

## Decide before implementing

Every feature MUST solve a concrete consumer problem and justify its complexity. Prefer readable code, explicit control, predictable behavior, composition over inheritance, and stable solutions. Avoid speculative abstractions, new layers without demonstrated need, and premature optimization.

Before writing code, answer these questions in order.

1. What can semantic HTML handle? Can CSS cover the rest?
2. Is JavaScript necessary? Would a small native function suffice?
3. What concrete problem justifies a new abstraction or external dependency?
4. Can work move to build time? Can consumers exclude unused functionality?
5. Does the API stay simple and framework-independent?

Choose the simplest solution that meets correctness, accessibility, maintainability, and performance requirements.

## Three independently usable layers

1. **Native CSS** MUST work with standard HTML and no JavaScript. It owns tokens, colors, typography, spacing, borders, shadows, layouts, responsive behavior, themes, basic controls, visual components, and utilities.
2. **Native JavaScript** SHOULD progressively enhance only behavior that HTML and CSS cannot reasonably provide. Examples include dialog management, dropdowns, notifications, interactive navigation, pagination, tables, trees, dynamic forms, and complex selection. Enhancements SHOULD load independently wherever practical.
3. **Optional build tooling** MAY expand concise component syntax into native output. Compile away static syntax wherever practical. Consumers MUST be able to use CSS and JavaScript directly without a compiler. Do not build a general-purpose language, framework, application runtime, or unnecessary template engine.

For example, a build tool could replace `<nb-button variant="primary">Save</nb-button>` with the following directly usable markup.

```html
<button class="nb-button nb-button-primary">Save</button>
```

## Component contracts

Each component MUST have one clear responsibility, a minimal and consistently named API, predictable defaults, accessible interaction, and documented customization. Components SHOULD work independently and use standard attributes, properties, and browser events.

### HTML and accessibility

- Prefer native elements and preserve browser behavior. Use `button` for actions, `a` with `href` for navigation, `input` for entry, `select` for simple choices, `form` with native validation for submission, `dialog` for modals, `details` and `summary` for disclosure, and `table` for tabular data.
- Keep the DOM shallow. Avoid redundant wrappers. Replace native controls only for a clear functional or accessibility benefit.
- Basic visual components MUST work with HTML and CSS alone. Use custom elements only when simpler markup and scripts cannot reasonably provide the required behavior. Use Shadow DOM only when strong encapsulation outweighs styling and integration costs.
- Accessibility is mandatory. Target WCAG 2.2 AA where applicable. Preserve keyboard operation, visible focus, appropriate focus placement and restoration, accessible names, sufficient contrast, screen reader compatibility, reduced motion preferences, correct disabled states, and accessible validation feedback.
- Prefer native semantics. Use ARIA only when necessary and follow established interaction patterns. Visual customization MUST preserve accessibility.

### CSS and design tokens

- Public classes MUST use `nb-` (e.g., `.nb-button`, `.nb-input`, `.nb-table`). Public custom properties MUST use `--nb-` (e.g., `--nb-color-primary`, `--nb-spacing-md`, `--nb-radius-md`).
- Use CSS custom properties for scoped light, dark, and brand themes. Make colors, spacing, typography, radii, and density configurable without recompilation wherever practical.
- Prefer Grid, Flexbox, logical properties, media queries, supported container queries, and native transitions and animations. Keep layouts responsive, hierarchy clear, density appropriate, and interactions consistent. Avoid visual clutter, large gradients, heavy shadows, and gratuitous motion.
- Keep styles modular and easy to override. Limit specificity and nesting. Avoid unnecessary `!important`, application-specific styling, and global rules that surprise host applications. Offer resets or base styles only as opt-in stylesheets.
- Do not require preprocessors or use runtime CSS-in-JS. Avoid unnecessary CSS frameworks.

### JavaScript and resource ownership

- TypeScript MAY be used during development. Ship standard JavaScript as ES modules. Prefer small functions, local state, native DOM APIs, native events, `CustomEvent`, and event delegation where useful.
- Interactive components MUST make initialization and cleanup explicit, prevent duplicate initialization, and isolate instances. On destruction, remove listeners, cancel timers, disconnect observers, and release other resources. Prefer `AbortController` and native observers where appropriate.
- A complex component MAY expose a small API such as `createTable(element, options)` returning an object with `setData(rows)`, `update(options)`, and `destroy()`.
- Avoid global mutable application state and hidden dependency injection. Use reactive systems, polling, or background work only when necessary.

### Security and reliability

Treat external content and caller data as untrusted. Insert text with safe DOM APIs such as `textContent`. Never inject untrusted HTML, execute data as code, generate code at runtime, or use `eval()`. Preserve compatibility with restrictive Content Security Policies wherever practical. Handle invalid input predictably and surface failures. The library MUST NOT store credentials, authentication tokens, or sensitive application data.

## Dependencies and performance

- Target **zero runtime dependencies**. Prefer native APIs. For every proposed dependency, assess necessity, bundle size, runtime overhead, maintenance, license compatibility, security, long-term compatibility, and replacement or removal cost. Convenience alone is insufficient.
- Optional advanced components MAY use a dependency when a native implementation would be unreasonably complex. Such dependencies MUST stay isolated so consumers who omit the feature incur no additional bundle cost. Keep build dependencies minimal and justify their benefits.
- Support CSS-only use, independent imports, tree shaking, and optional loading. Minimize initial render time, bundle size, memory, and CPU use. Update only affected DOM nodes, avoid repeated layout calculations, and keep event handling and large-data rendering efficient.
- Measure and document bundle sizes and meaningful performance regressions. Establish lasting performance budgets only from measurements.

## Production and distribution

Production output MUST consist only of standard HTML, CSS, JavaScript, ES modules, and static assets that run directly in supported browsers. Keep output portable, inspectable, and debuggable. Provide readable development assets and optimized production assets, with modular outputs wherever practical.

NetbaUI MUST run without React, Vue, Angular, Svelte, or any other framework runtime or renderer. Do not implement a virtual DOM or runtime template compiler. Never require global reactivity, client-side hydration, a Node.js production server, or external CDN resources.

Assets MUST support direct static use, ordinary HTTP servers, and embedding in Rust binaries. A static distribution could be consumed as follows.

```html
<link rel="stylesheet" href="netbaui.css">
<script type="module" src="netbaui.js"></script>
```

When package distribution is available, support granular imports such as these.

```js
import "@netba/ui/styles.css";
import { createTable } from "@netba/ui/table";
```

## Development priorities

Validate the foundation with real consumers before expanding the catalog. Use actual application needs to select components within this suggested sequence.

1. **Foundation** — tokens, typography, colors, spacing, layout, themes.
2. **Basic controls and visuals** — Button, Input, Textarea, Select, Checkbox, Radio, Switch, Card, Badge, Tag, Alert.
3. **Interaction** — Dialog, Dropdown, Tabs, Tooltip, Drawer, Notification, Pagination.
4. **Data** — Table, DataTable, SearchForm, DataForm, Tree, DetailView.

## Change workflow and definition of done

Before editing, inspect the relevant source, documentation, configuration, tests, and repository conventions. Reuse existing implementations where appropriate. Keep changes focused and preserve working behavior and backward compatibility wherever practical. Document intentional breaking changes. Avoid unrelated refactoring. Never assume commands, paths, dependencies, or tools exist.

A feature is complete only when all applicable checks below are satisfied.

- **Scope** — Verify requested behavior and edge cases, a minimal native-first API, framework independence, accessibility, resource cleanup, and the absence of unnecessary dependencies or unrelated changes.
- **Tests** — Add or update component tests for default rendering, public APIs, user and keyboard interaction, accessibility, disabled and error states, initialization and teardown, multiple instances, dynamic updates, themes, and standalone use.
- **Browsers** — Test browser-dependent behavior in real browsers. Cover supported Chromium, Firefox, and WebKit environments where practical. Do not run Firefox tests on macOS; use Linux for Firefox coverage. Include representative examples that run without a framework.
- **Documentation** — Write public documentation and source comments in English. Add Simplified Chinese documentation where appropriate. Update docs when public behavior changes. For each public component, explain its purpose, minimal native HTML usage, JavaScript API if applicable, properties, attributes, events, CSS customization, accessibility, cleanup, and limitations. Keep examples short, complete, runnable, and accurate. Never present planned functionality as available.
- **Verification** — Run applicable repository formatting, linting, type-checking, build, and test commands. Inspect and exercise actual production assets in a framework-free page. Verify that no unintended framework runtime or unused optional feature ships.
- **Git workflow** — After completing each task, commit its changes, merge the task branch into the intended target branch, push the target branch, and clean up the merged task branch locally and remotely where applicable. Preserve unrelated changes and branches, and report any step that could not be completed.
- **Report** — State what ran, what passed or failed, and what remains unverified and why. Never claim an unexecuted check passed.
