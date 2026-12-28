import type { Host } from '../types.js';
import type { Control } from '../control.js';
export interface TimePickerOptions {
  value?: string | null;
  min?: string;
  max?: string;
  step?: number | 'any';
  seconds?: boolean;
  clearable?: boolean;
}
export interface TimePicker extends Control<HTMLInputElement, string | null, boolean> { validate(): true | string }
export function createTimePicker(host: Host<HTMLInputElement>, options?: TimePickerOptions): TimePicker;
