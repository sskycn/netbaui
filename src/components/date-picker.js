import { control } from '../advanced/control.js';
import { picker } from '../advanced/calendar.js';

export const createDatePicker = control('input[type=date]', picker);
