import { control } from '../advanced/shared.js';
import { choices } from '../advanced/choices.js';

export const createSelect = control('select', choices);
