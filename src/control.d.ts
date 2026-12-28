import type { Controller } from './types.js';
export interface Control<E extends HTMLInputElement | HTMLSelectElement, Value, Result = void, Input = Value> extends Controller {
  readonly element: E;
  readonly target: HTMLElement;
  getValue(): Value;
  setValue(value: Input): Result;
  clear(): Result;
  reset(): Result;
  focus(): void;
  setDisabled(disabled: boolean): void;
  /** Reserved for form integration. */
  sync(): void;
  /** Reserved for form integration. */
  own(): void;
}
