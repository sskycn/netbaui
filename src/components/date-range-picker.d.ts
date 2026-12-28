import type { Host } from '../types.js';
import type { DatePicker, DatePickerOptions } from './date-picker.js';
export interface DateRange { start: string | null; end: string | null }
export interface DateRangePickerOptions extends Omit<DatePickerOptions, 'value'> {
  value?: DateRange | null;
  end: Host<HTMLInputElement>;
  maxDays?: number;
  shortcuts?: ('today' | 'yesterday' | 'last7Days' | 'last30Days' | 'thisMonth' | 'lastMonth')[];
}
export type DateRangePicker = DatePicker<DateRange>;
export function createDateRangePicker(start: Host<HTMLInputElement>, options: DateRangePickerOptions): DateRangePicker;
