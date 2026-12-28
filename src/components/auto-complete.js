import { control } from '../advanced/control.js';
import { choices } from '../advanced/choices.js';

export const createAutoComplete = control('input:is([type=text], [type=search], [type=email], [type=tel], [type=url], :not([type]))', choices);
