import type { Host } from '../types.js';
import type { Control } from '../control.js';
export interface DatePickerOptions {
  value?: string | null;
  min?: string;
  max?: string;
  label?: string;
  locale?: string;
  firstDay?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  today?: string;
  enhanced?: boolean;
  disabledDate?(isoDay: string): boolean;
  clearable?: boolean;
  message?: string;
}
export interface DatePicker<V = string> extends Control<HTMLInputElement, V | null, boolean> {
  open(): void;
  close(): void;
  validate(): true | string;
}
export function createDatePicker(host: Host<HTMLInputElement>, options?: DatePickerOptions): DatePicker;
