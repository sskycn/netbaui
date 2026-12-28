import type { Controller, Host } from '../types.js';
import type { PageOptions } from '../page.js';
import type { Form, FormOptions, FormValues, FormWrite } from './form.js';
import type { DataFormOptions } from './data-form.js';
export interface FormPageOptions<T = FormValues> extends PageOptions {
  form?: FormOptions<T> | DataFormOptions<T> | Form<T>;
  formElement?: Host<HTMLFormElement>;
  formInstance?: Form<T>;
  footer?: boolean;
  sticky?: boolean;
  submitLabel?: string;
  resetLabel?: string;
  cancelLabel?: string;
  data?: Partial<T>;
  onCancel?(form: Form<T>, event: MouseEvent): void;
}
export interface FormPage<T = FormValues> extends Controller {
  readonly form: Form<T>;
  load(record: Partial<T>): FormWrite | false;
  reset(): boolean;
  isDirty(): boolean;
  getState: Form<T>['getState'];
}
export function createFormPage<T extends object = FormValues>(host: Host, options?: FormPageOptions<T>): FormPage<T>;
