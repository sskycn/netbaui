# TypeScript consumers

[简体中文](typescript.zh-CN.md)

Build the checkout before linking it, or install the [private archive](compiler.md#install-from-a-private-archive). The declarations ship with the package. No compiler peers or extra type package are needed for UI imports. Use a browser project with DOM libraries. The package root is a stylesheet. Import JavaScript from an explicit subpath.

```ts
import '@netba/ui/styles.css';
import { createTable, type CursorTableOptions } from '@netba/ui/table';

interface Farm { id: number; name: string }

export function mount(table: HTMLTableElement, load: CursorTableOptions<Farm>['dataSource']) {
  const farms = createTable<Farm>(table, {
    columns: [{ field: 'name' }],
    pagination: { mode: 'cursor' },
    dataSource: load
  });
  return () => farms.destroy();
}
```

Use a CSS-aware build for the stylesheet import. A native ESM application can link the CSS in HTML instead. For strict checking of side-effect CSS imports, enable `allowArbitraryExtensions`. The archive tests use TypeScript 5.9.3, ES2022, strict mode and one of these pairs.

| Project | module | moduleResolution |
|---|---|---|
| ESM package with `"type": "module"` or an `.mts` consumer | NodeNext | NodeNext |
| Bundled browser application | ESNext | Bundler |

## Choosing types

- `@netba/ui/core` supplies the 12 interaction APIs and `init`. `@netba/ui/auto` also initializes the document and exposes `bindings`. Import a single interaction through `@netba/ui/components/dialog` or another component path.
- For separately declared table options use `PageTableOptions<Row>` or `CursorTableOptions<Row>` to give provider callbacks the correct query shape. Equivalently use `TableOptions<Row, PageQuery>` or `TableOptions<Row, CursorQuery>`. The unqualified `TableOptions<Row>` accepts both modes for forwarding. Its nested pagination flag cannot contextually type an inline provider under strict checking. A page result requires `total`. A cursor result can include `nextCursor` and `previousCursor`. A local table accepts `data`. A remote table accepts `dataSource`. Read frozen state while the controller is live.
- Supply the field model explicitly to `createForm<T>` or `createDataForm<T>`. Callback snapshots freeze the record and array fields. Use a copy such as `[...(values.path ?? [])]` for edits. Values are partial because disabled or absent fields can be omitted. Await lazy patches, validation and submission. The caller is responsible for matching the model to native values and parsers.
- Use `import type` for interfaces. Package exports resolve declarations beside the corresponding ESM files. This includes component aliases, public source modules, family entries and the 12 standalone pairs under `dist/`. Keep the relative declaration tree intact for type checking. Static serving requires only the runtime assets.

Declarations describe live handles. After `destroy()`, discard the handle and any detached methods. A stale call can return false. Selectors, numeric limits, uniqueness and supplied data are validated at runtime where supported. Internal helper paths, the optional CLI implementation and legacy TypeScript module resolution are outside the typed API. See the [public index](public-api.md) and [upgrade notes](../CHANGELOG.md).

## Repeated fields

Use `satisfies RepeatField<Row>[]` to check the [native options supported by Repeat](forms.md). The broader `Field<Row>[]` remains accepted for compatibility with existing callers. A generic type alone does not convert a text control into a numeric value.

```ts
import { createForm } from '@netba/ui/form';
import { createRepeat, type RepeatField } from '@netba/ui/repeat';

type Row = { quantity: number };
const fields = [
  { name: 'quantity', type: 'number', required: true, min: 1 }
] satisfies RepeatField<Row>[];
const form = createForm('#order');
const rows = createRepeat<Row>('#lines', { form, fields });
rows.add({ quantity: 2 });
rows.destroy();
form.destroy();
```

Start with `<form id="order"><div id="lines"></div></form>`. A blank number control reads as `null`. Include that case in your row type when reading incomplete records. DataForm callbacks such as `parse`, `rules` and `visible` are outside the native subset.
