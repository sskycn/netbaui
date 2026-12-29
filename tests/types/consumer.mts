import '@netba/ui';
import '@netba/ui/styles.css';
import '@netba/ui/reset.css';
import '@netba/ui/dist/netbaui.min.css';
import { dialog, toast, confirm, init } from '@netba/ui/core';
import { bindings } from '@netba/ui/auto';
import { createTable, type TableOptions, type CursorTableOptions, type CursorQuery } from '@netba/ui/table';
import { createPagination } from '@netba/ui/pagination';
import { createListPage } from '@netba/ui/list-page';
import { createForm } from '@netba/ui/form';
import { createRepeat, type RepeatField } from '@netba/ui/repeat';
import { createTreeSelect } from '@netba/ui/tree-select';
import { createDataForm } from '@netba/ui/data-form';
import { createFormPage } from '@netba/ui/form-page';
import { createCascader } from '@netba/ui/cascader';
import { createSelect } from '@netba/ui/components/select';
import { createUpload } from '@netba/ui/dist/netbaui-files.min.js';
import { createTree } from '@netba/ui/tree';
import { createDateRangePicker } from '@netba/ui/date-range-picker';
import { createMenu } from '@netba/ui/menu';

type Line = { qty: number; title: string };
const lineFields = [{ name: 'qty', type: 'number', required: true, defaultValue: 2 }] satisfies RepeatField<Line>[];
createRepeat<Line>('#lines', { form: createForm('form'), fields: lineFields });
// @ts-expect-error Only DataForm installs parsers.
const parsed: RepeatField<Line> = { name: 'qty', parse: Number };
// @ts-expect-error Repeat uses boolean native constraints.
const conditional: RepeatField<Line> = { name: 'qty', required: () => true };
// @ts-expect-error Repeat does not register DataForm rules.
const ruled: RepeatField<Line> = { name: 'qty', rules: { required: true } };
// @ts-expect-error The default value must match the chosen key.
const wrong: RepeatField<Line> = { name: 'title', defaultValue: 42 };
createTreeSelect('select', { nodes: [{ id: 0 }], disabled: true, value: 0 }).update({ disabled: false });
import { createDashboard } from '@netba/ui/dashboard';

bindings.scan(document.body);
init('#root').destroy();
dialog.init(document.createElement('dialog'), { modal: true }).toggle();
toast.success('Saved').dismiss();
const decision: boolean = await confirm({ variant: 'danger' });
// @ts-expect-error CSS is a side-effect entry with no JS exports.
import { createTable as rootTable } from '@netba/ui';
// @ts-expect-error A native dialog is required.
dialog.open(document.createElement('input'));

interface Farm { id: number; name: string }
function mount(options: TableOptions<Farm>) {
  return createTable('#configured', options).getSelectedRows();
}
const farms: Farm[] = [{ id: 1, name: 'Hill' }];
const columns = [{ field: 'name', sortable: true }];
const table = createTable('#farms', {
  data: farms, columns, rowKey: row => row.id, selection: 'multiple',
  actions: [{ label: 'Open', onClick(row, button) { button.title = row.name; } }]
});
const selected: readonly Farm[] = table.getSelectedRows();
const count: number = table.getState().total;
// @ts-expect-error Records keep their declared field types.
table.setData([{ id: '1', name: 'Hill' }]);
// @ts-expect-error State snapshots are frozen.
table.getState().page = 2;
// @ts-expect-error Only ascending and descending directions are supported.
table.setSort('name', 'up');
// @ts-expect-error Selection needs stable keys.
createTable('#bad', { data: farms, columns, selection: 'single' });
// @ts-expect-error Choose exactly one source.
createTable('#bad', { columns, data: farms, dataSource: () => ({ rows: farms, total: 1 }) });
// @ts-expect-error Numbered remote pages need a total.
createTable('#bad', { columns, dataSource: () => ({ rows: farms }) });
const remote = createTable<Farm>('#remote', {
  columns, dataSource(query, { signal }) {
    const page: number = query.page;
    return { rows: signal.aborted ? [] : farms, total: 1 };
  }
});
const options: CursorTableOptions<Farm> = {
  columns, pagination: { mode: 'cursor' }, initialQuery: { cursor: undefined },
  async dataSource(query, { signal }) {
    const cursor: string | undefined = query.cursor;
    return { rows: farms, nextCursor: signal.aborted ? null : cursor };
  }
};
const cursorConfig: TableOptions<Farm, CursorQuery> = {
  columns, pagination: { mode: 'cursor' },
  dataSource(query, { signal }) {
    // @ts-expect-error A cursor query has no page number.
    query.page;
    return { rows: farms, nextCursor: signal.aborted ? null : query.cursor };
  }
};
const cursorTable = createTable<Farm>('#cursor', options);
const state: CursorQuery = cursorTable.getState();
const next: boolean = createListPage('#list', { tableInstance: cursorTable }).getState().hasNext;
// @ts-expect-error Cursor sources do not have numbered pages.
cursorTable.setPage(2);
// @ts-expect-error Cursor mode requires a remote provider.
createTable('#bad', { columns, data: farms, pagination: { mode: 'cursor' } });
createPagination('#pages', { total: 3, onChange(detail) { detail.page.toFixed(); } });
createPagination('#more', { mode: 'cursor', hasNext: true }).update({ hasNext: false });

interface RecordValues { name: string; path: number[] }
const path = createCascader('#path', { options: [{ id: 1 }], loadChildren: async node => [{ id: node.id + 1 }] });
const form = createForm<RecordValues>('#form', {
  controls: { path },
  rules: { name: { async validate(value, values, { signal }) {
    return !signal.aborted && !!value?.trim() || 'Enter a name';
  } } },
  onSubmit(values, { setErrors, formData }) {
    if (!values.name) setErrors({ name: 'Required' });
    formData.get('path');
    // @ts-expect-error Submission snapshots freeze arrays as well as the record.
    values.path?.push(3);
  }
});
await form.setValues({ path: [1, 2] });
const name: string | undefined = form.getValue('name');
// @ts-expect-error A path consists of numeric IDs.
form.setValue('path', ['wrong']);
// @ts-expect-error Unknown field.
form.validateField('missing');
const generated = createDataForm<RecordValues>('#editor', { fields: [{ name: 'name', required: true }] });
createFormPage('#page', { formInstance: generated }).load({ name: 'Hill' });
createSelect('#select', { multiple: true, options: [{ value: 1 }] }).getValue().map(String);
const single = createSelect('#single', { multiple: false, options: [{ value: 'a' }] });
single.update({ searchable: true, value: 'a' });
// @ts-expect-error Changing the selection shape requires a new controller.
single.update({ multiple: true, value: ['a'] });
createUpload('#upload').update({ accept: '.png', multiple: true, concurrency: 1 });
createTree('#tree', { checkable: true, strategy: 'cascade' }).getPath(1);
createUpload('#file', { upload: async (file, { onProgress }) => {
  onProgress(50);
  return { name: file.name };
} }).getResults()[0].name.toUpperCase();
// @ts-expect-error A range needs two date inputs.
createDateRangePicker('#start', {});
createMenu('nav', { items: [{ id: 1, label: 'Home', href: '/' }] }).setActive(1);
createDashboard('#dashboard', { metrics: [{ label: 'Farms', value: 1 }] }).update(0, { loading: true });
createTable<Farm>('#feed', {
  columns, pagination: { mode: 'cursor' },
  dataSource(query, { signal }) {
    return { rows: farms, previousCursor: signal.aborted ? null : query.cursor };
  }
});

import { createState } from '@netba/ui/state';
import { createResource } from '@netba/ui/resource';
const shared = createState(0);
shared.subscribe(count => count.toFixed());
shared.set(1);
// @ts-expect-error State is numeric.
shared.set('1');
shared.destroy();
const items = createResource(async (name: string, {signal}) => ({name, stopped:signal.aborted}));
items.subscribe(result => { if (result.status === 'ready') result.data.name.toUpperCase(); });
void items.read('example');
// @ts-expect-error The loader expects a string key.
void items.read(2);
items.destroy();
