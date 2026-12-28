import { control } from '../advanced/shared.js';
import { picker } from '../advanced/calendar.js';

export const createDatePicker = control('input[type=date]', picker);
