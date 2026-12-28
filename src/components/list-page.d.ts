import type { Controller, Host } from '../types.js';
import type { PageOptions } from '../page.js';
import type { Table, TableRow, PageQuery, CursorQuery, PageTableOptions, CursorTableOptions } from './table.js';

export type ListPageOptions<R = TableRow, Q extends PageQuery | CursorQuery = PageQuery> = PageOptions & (
  { table: Table<R, Q> | (Q extends CursorQuery ? CursorTableOptions<R> : PageTableOptions<R>) } |
  { tableInstance: Table<R, Q> }
);
export interface ListPage<R = TableRow, Q extends PageQuery | CursorQuery = PageQuery> extends Controller {
  readonly table: Table<R, Q>;
  refresh(): Promise<boolean> | false;
  getState: Table<R, Q>['getState'];
}
export function createListPage<R extends object = TableRow>(host: Host, options: ListPageOptions<R>): ListPage<R>;
export function createListPage<R extends object = TableRow>(host: Host, options: ListPageOptions<R, CursorQuery>): ListPage<R, CursorQuery>;
