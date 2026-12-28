import type { Awaitable, Controller, Host, RequestContext } from '../types.js';

export type FormValues = Record<string, unknown>;
export type FieldName<T> = Extract<keyof T, string>;
export type NativeField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type SnapshotValue<V> = V extends readonly unknown[] ? Readonly<V> : V;
export type FormSnapshot<T> = { readonly [K in keyof T]?: SnapshotValue<T[K]> };
export type FormWrite = void | Promise<void[]>;
export interface FormControl extends Controller {
  readonly element: NativeField;
  readonly target: HTMLElement;
  getValue(): unknown;
  setValue(value: unknown): unknown;
  clear(): unknown;
  validate?(): boolean | string;
  sync?(): void;
  own?(): void;
}
export type Condition<T> = (values: FormSnapshot<T>) => unknown;
export type FieldParser<V> = (raw: string | boolean, control: NativeField) => V;
type Trigger = 'input' | 'change' | 'blur' | 'submit';
export interface Rule<T = FormValues, K extends FieldName<T> = FieldName<T>> {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: RegExp | string;
  message?: string;
  dependencies?: FieldName<T>[];
  debounce?: number;
  trigger?: Trigger | Trigger[];
  validate?(value: SnapshotValue<T[K]> | undefined, values: FormSnapshot<T>, context: RequestContext & { name: K }): Awaitable<boolean | string>;
}
export type Rules<T, K extends FieldName<T>> = Rule<T, K> | Rule<T, K>[];
export interface SubmitContext extends RequestContext {
  form: HTMLFormElement;
  formData: FormData;
  submitter: HTMLElement | null;
  setErrors(mapping?: Record<string, string>, message?: string): void;
}
export interface FormOptions<T = FormValues> {
  parse?: { [K in FieldName<T>]?: FieldParser<T[K]> };
  rules?: { [K in FieldName<T>]?: Rules<T, K> };
  conditions?: Partial<Record<FieldName<T>, Partial<Record<'visible' | 'required' | 'readOnly' | 'disabled', Condition<T>>>>>;
  controls?: Partial<Record<FieldName<T>, FormControl>>;
  debounce?: number;
  summary?: boolean;
  messages?: Record<string, string>;
  onSubmit?(values: FormSnapshot<T>, context: SubmitContext): Awaitable<boolean | void>;
}
export type FormState = Readonly<Record<'pristine' | 'dirty' | 'touched' | 'valid' | 'invalid' |
  'validating' | 'submitting' | 'submitted', boolean>>;
export interface Form<T = FormValues> extends Controller {
  getValue<K extends FieldName<T>>(name: K): T[K] | undefined;
  getValues(): Partial<T>;
  getChangedValues(): Partial<T>;
  getFormData(submitter?: HTMLElement): FormData;
  setValue<K extends FieldName<T>>(name: K, value: T[K]): FormWrite;
  setValues(patch: Partial<T>): FormWrite;
  load(record: Partial<T>): FormWrite;
  reset(): boolean;
  clear(): FormWrite;
  accept(): void;
  isDirty(): boolean;
  isSubmitting(): boolean;
  isValidating(): boolean;
  getState(): FormState;
  validate(): Promise<boolean>;
  validateField(name: FieldName<T>): Promise<boolean>;
  getErrors(): Record<string, string>;
  getFormErrors(): string[];
  setErrors(mapping?: Record<string, string>, message?: string): void;
  clearErrors(name?: FieldName<T>): void;
  submit(submitter?: HTMLElement): Promise<boolean>;
  cancelSubmit(): void;
  refreshFields(): void;
}
export function createForm<T extends object = FormValues>(target: Host<HTMLFormElement>, options?: FormOptions<T>): Form<T>;
