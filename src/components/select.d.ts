import type { Host, Id, Awaitable, RequestContext } from '../types.js';
import type { Control } from '../control.js';

export interface Choice { value: Id; label?: string; disabled?: boolean; group?: string }
export interface ChoiceGroup<T> { label: string; disabled?: boolean; options: T[] }
export interface ChoiceQuery { search: string; page: number; pageSize: number }
export interface ChoiceOptions<T> {
  options?: (T | ChoiceGroup<T>)[];
  getValue?(item: T): Id;
  getLabel?(item: T): string;
  render?(item: T): string | Node;
  listLabel?: string;
  placeholder?: string;
  dataSource?(query: ChoiceQuery, context: RequestContext): Awaitable<{ options: T[]; total?: number }>;
  pageSize?: number;
  minLength?: number;
  maxResults?: number;
  debounce?: number;
  context?: unknown;
}
export interface SelectOptions<T = Choice> extends ChoiceOptions<T> {
  multiple?: boolean;
  value?: Id | Id[] | null;
  searchable?: boolean;
  clearable?: boolean;
  maxTags?: number;
  maxSelections?: number;
  resolveValues?(values: Id[], context: RequestContext): Awaitable<T[]>;
}
export type SelectUpdateOptions<T = Choice> = Omit<SelectOptions<T>, 'multiple'> & { multiple?: never };
export interface ChoicePopup {
  open(): void;
  close(): void;
  loadMore(): void | Promise<boolean>;
  retry(): 0 | void | Promise<boolean>;
}
export interface Select<T = Choice, V = Id | Id[] | null> extends Control<HTMLSelectElement, V, void, V | null>, ChoicePopup {
  update(patch: SelectUpdateOptions<T>): void;
}
export function createSelect<T = Choice>(host: Host<HTMLSelectElement>, options: SelectOptions<T> & { multiple: true }): Select<T, Id[]>;
export function createSelect<T = Choice>(host: Host<HTMLSelectElement>, options: SelectOptions<T> & { multiple: false }): Select<T, Id | null>;
export function createSelect<T = Choice>(host: Host<HTMLSelectElement>, options?: SelectOptions<T>): Select<T>;
