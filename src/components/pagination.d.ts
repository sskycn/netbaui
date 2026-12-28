import type { Host, Controller } from '../types.js';

export interface PageState { page: number; pageSize: number; total: number; pageCount: number }
export interface CursorState { mode: 'cursor'; pageSize: number; hasPrevious: boolean; hasNext: boolean }
export type PaginationChange<S = PageState | CursorState> = Readonly<S & {
  source: 'api' | 'user';
  direction?: 'previous' | 'next';
}>;
export interface PageSettings { pageSize?: number; pageSizes?: number[] }
type Settings<S> = PageSettings & {
  locale?: string;
  labels?: Record<string, string>;
  onChange?(detail: PaginationChange<S>): void;
};
export type PaginationOptions = Settings<PageState> & { mode?: 'page'; page?: number; total?: number; jump?: boolean };
export type CursorPaginationOptions = Settings<CursorState> & { mode: 'cursor'; hasNext?: boolean; hasPrevious?: boolean };
export interface Pagination<S extends PageState | CursorState = PageState> extends Controller {
  getState(): Readonly<S>;
  update(patch: Partial<Omit<S, 'mode' | 'pageCount'>>, options?: { silent?: boolean }): boolean;
  setPage(value: number): boolean;
  setPageSize(value: number): boolean;
}
export function createPagination(host: Host, options: CursorPaginationOptions): Pagination<CursorState>;
export function createPagination(host: Host, options?: PaginationOptions): Pagination;
