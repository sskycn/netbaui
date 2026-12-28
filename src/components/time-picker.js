import { control } from '../advanced/shared.js';
import { time } from '../advanced/time.js';

export const createTimePicker = control('input[type=time]', time);
