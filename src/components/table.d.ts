import type { Awaitable, Controller, Host, Id, OnCleanup, RequestContext } from '../types.js';
import type { PageSettings } from './pagination.js';

export type TableRow = Record<string, unknown>;
export type Direction = 'asc' | 'desc';
export type Sort = Readonly<{ field: string; direction: Direction }>;
export type FilterValue = Id | boolean | Readonly<{ min?: Id | null; max?: Id | null }>;
export type Filters = Readonly<Record<string, FilterValue>>;
export interface TableQuery {
  readonly pageSize: number;
  readonly search: string;
  readonly filters: Filters;
  readonly sort: Sort | null;
}
export interface PageQuery extends TableQuery { readonly page: number }
export interface CursorQuery extends TableQuery { readonly cursor: string | undefined }
export interface PageResult<R> { rows: R[]; total: number }
export interface CursorResult<R> { rows: R[]; nextCursor?: string | null; previousCursor?: string | null }
export type DataSource<R, Q extends TableQuery = PageQuery> =
  (query: Q, context: RequestContext) => Awaitable<Q extends CursorQuery ? CursorResult<R> : PageResult<R>>;
export type TableState<Q extends TableQuery = PageQuery> = Readonly<Q & {
  mode: 'local' | 'remote';
  status: 'initial' | 'loading' | 'refreshing' | 'empty' | 'noResults' | 'ready' | 'error';
  selectedKeys: readonly Id[];
  visibleColumns: readonly string[];
} & (Q extends CursorQuery ? {
  hasPrevious: boolean; hasNext: boolean; previousCursor?: string; nextCursor?: string;
} : { total: number })>;

type FilterType = 'text' | 'boolean' | 'number' | 'date';
export type ColumnFilter<R> = FilterType | ({
  predicate?(value: unknown, filter: FilterValue, row: R): boolean;
} & ({ type: FilterType } | { type: 'select'; options: { value: Id | boolean; label: string }[] }));
export interface Column<R = TableRow> {
  field: string;
  title?: string;
  align?: 'start' | 'center' | 'end';
  visible?: boolean;
  sortable?: boolean;
  searchable?: boolean;
  width?: string;
  minWidth?: string;
  filter?: ColumnFilter<R>;
  value?(row: R): unknown;
  format?(value: unknown, row: R): unknown;
  render?(value: unknown, row: R, onCleanup: OnCleanup): Node | string | number | null;
  compare?(a: unknown, b: unknown, left: R, right: R): number;
}
export interface TableAction<R> {
  label: string;
  variant?: 'primary' | 'danger' | 'ghost' | 'secondary' | 'outline';
  ariaLabel?: string | ((row: R) => string);
  visible?(row: R): boolean;
  disabled?(row: R): boolean;
  onClick(row: R, button: HTMLButtonElement): void;
}
type Selection = 'single' | 'multiple';
type RowKey<R> = Extract<keyof R, string> | ((row: R) => Id);
type TableSettings<R, Q extends TableQuery> = {
  columns: Column<R>[];
  rowNumbers?: boolean;
  actions?: TableAction<R>[];
  search?: boolean | { enabled?: boolean; caseSensitive?: boolean; debounce?: number; placeholder?: string };
  toolbar?: boolean | { refresh?: boolean; columns?: boolean; content?: HTMLElement };
  caption?: string;
  locale?: string;
  labels?: Record<string, string>;
  maxHeight?: string;
  sticky?: boolean;
  retry?: boolean;
  renderEmpty?(state: 'empty' | 'noResults', query: Q, onCleanup: OnCleanup): Node | string;
} & ({ selection?: 'none' | false; rowKey?: RowKey<R> } | {
  selection: Selection | { mode: Selection; crossPage?: boolean; disabled?(row: R): boolean };
  rowKey: RowKey<R>;
});
type InitialQuery = { search?: string; filters?: Filters; sort?: Sort | null };
type Numbered = PageSettings & { mode?: 'page'; page?: number; jump?: boolean };
export type PageTableOptions<R> = TableSettings<R, PageQuery> & { initialQuery?: InitialQuery } & (
  { data: R[]; dataSource?: never; pagination?: boolean | Numbered } |
  { data?: never; dataSource: DataSource<R>; pagination?: true | Numbered }
);
export type CursorTableOptions<R> = TableSettings<R, CursorQuery> & {
  initialQuery?: InitialQuery & { cursor?: string | null | undefined };
  data?: never;
  dataSource: DataSource<R, CursorQuery>;
  pagination: PageSettings & { mode: 'cursor'; cursor?: string | null };
};
export type TableOptions<R = TableRow, Q extends PageQuery | CursorQuery = PageQuery | CursorQuery> =
  Q extends CursorQuery ? CursorTableOptions<R> : PageTableOptions<R>;
type Change = false | Promise<boolean>;
export interface Table<R = TableRow, Q extends TableQuery = PageQuery> extends Controller {
  getState(): TableState<Q>;
  refresh(): Promise<boolean>;
  reset(): Promise<boolean>;
  setData(rows: Q extends CursorQuery ? never : R[]): Promise<boolean>;
  setDataSource(source: DataSource<R, Q>): Promise<boolean>;
  setPage(page: Q extends CursorQuery ? never : number): Change;
  setPageSize(size: number): Change;
  setSearch(search: string): Change;
  setFilter(field: string, value: FilterValue | null | undefined): Change;
  clearFilters(): Change;
  setSort(field: string, direction: Direction): Change;
  clearSort(): Change;
  setColumnVisible(field: string, visible: boolean): boolean;
  getSelectedKeys(): readonly Id[];
  getSelectedRows(): readonly R[];
  clearSelection(): boolean;
}
type Target = Host<HTMLTableElement>;
export function createTable<R extends object = TableRow>(target: Target, options: PageTableOptions<R>): Table<R>;
export function createTable<R extends object = TableRow>(target: Target, options: CursorTableOptions<R>): Table<R, CursorQuery>;
export function createTable<R extends object = TableRow>(target: Target, options: TableOptions<R>): Table<R> | Table<R, CursorQuery>;
