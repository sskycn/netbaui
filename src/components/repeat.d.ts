import type { Host, Controller } from '../types.js';
import type { Form, FormValues } from './form.js';
import type { Field } from './data-form.js';

export interface RepeatOptions<T = FormValues> {
  form: Pick<Form, 'refreshFields' | 'getValue'>;
  fields: Field<T>[];
  legend?: string;
}
export interface Repeat<T = FormValues> extends Controller {
  add(record?: Partial<T>): string | false;
  remove(id: string): boolean;
  clear(): void;
  load(records: Partial<T>[]): string[] | false;
  getValues(): Partial<T>[];
}
export function createRepeat<T extends object = FormValues>(host: Host, options: RepeatOptions<T>): Repeat<T>;
