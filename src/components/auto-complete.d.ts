import type { Host } from '../types.js';
import type { Control } from '../control.js';
import type { Choice, ChoiceOptions, ChoicePopup } from './select.js';
export interface AutoCompleteOptions<T = Choice> extends ChoiceOptions<T> { value?: string }
export interface AutoComplete<T = Choice> extends Control<HTMLInputElement, string, void, string | null>, ChoicePopup {
  update(patch: Partial<AutoCompleteOptions<T>>): void;
}
export function createAutoComplete<T = Choice>(host: Host<HTMLInputElement>, options?: AutoCompleteOptions<T>): AutoComplete<T>;
