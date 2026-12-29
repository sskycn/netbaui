import type { Host, Controller } from '../types.js';
import type { Form, FormValues } from './form.js';
import type { Field } from './data-form.js';

// Distribute over field names to keep each default value paired with its key.
type NativeOptions<F> = F extends unknown ? Omit<F, 'required' | 'readOnly' | 'disabled' | 'visible' | 'parse' | 'rules'> & {
  required?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  visible?: never;
  parse?: never;
  rules?: never;
} : never;
export type RepeatField<T = FormValues> = NativeOptions<Field<T>>;

export interface RepeatOptions<T = FormValues> {
  form: Pick<Form, 'refreshFields' | 'getValue'>;
  /** For compatibility this accepts Field<T>. Use satisfies RepeatField<T>[] to check native options. */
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
