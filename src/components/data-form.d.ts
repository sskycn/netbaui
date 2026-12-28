import type { Host } from '../types.js';
import type { Condition, FieldName, FieldParser, Form, FormOptions, FormValues, NativeField, Rules } from './form.js';

export type Field<T = FormValues> = {
  [K in FieldName<T>]: {
    name: K;
    type?: 'text' | 'textarea' | 'select' | 'email' | 'number' | 'checkbox' | 'radio' | 'password' |
      'date' | 'datetime-local' | 'file' | 'hidden' | 'range' | 'color' | 'search' | 'time' | 'url' | 'tel' | 'month' | 'week';
    label?: string;
    help?: string;
    placeholder?: string;
    defaultValue?: T[K];
    required?: boolean | Condition<T>;
    readOnly?: boolean | Condition<T>;
    disabled?: boolean | Condition<T>;
    visible?: Condition<T>;
    min?: number | string;
    max?: number | string;
    step?: number | string;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
    multiple?: boolean;
    autocomplete?: string;
    options?: { label: string; value: string | number; disabled?: boolean }[];
    rules?: Rules<T, K>;
    parse?: FieldParser<T[K]>;
    render?: NativeField | ((context: { name: string }) => NativeField);
  }
}[FieldName<T>];
export interface DataFormOptions<T = FormValues> extends FormOptions<T> { fields: Field<T>[]; submitLabel?: string }
export function createDataForm<T extends object = FormValues>(host: Host, options: DataFormOptions<T>): Form<T>;
