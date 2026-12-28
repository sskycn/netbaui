import { control } from '../advanced/control.js';
import { picker } from '../advanced/calendar.js';

export const createDateRangePicker = control('input[type=date]', (input, config, signal) => picker(input, config, signal, true));
