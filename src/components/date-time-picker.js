import { control } from '../advanced/shared.js';
import { time } from '../advanced/time.js';

export const createDateTimePicker = control('input[type=datetime-local]', time);
