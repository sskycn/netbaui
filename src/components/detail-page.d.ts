import type { Controller, Host } from '../types.js';
import type { PageOptions } from '../page.js';
export interface DetailField<R> {
  label: string;
  field?: Extract<keyof R, string>;
  span?: number;
  get?(record: R): unknown;
  format?(value: unknown, record: R): unknown;
}
export interface DetailPageOptions<R = Record<string, unknown>> extends PageOptions {
  columns?: number;
  sections: { title?: string; columns?: number; fields: DetailField<R>[] }[];
  data?: R;
  placeholder?: string;
}
export interface DetailPage<R = Record<string, unknown>> extends Controller { setData(record?: R): void }
export function createDetailPage<R extends object = Record<string, unknown>>(host: Host, options: DetailPageOptions<R>): DetailPage<R>;
