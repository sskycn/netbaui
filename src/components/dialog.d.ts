import type { Host, Controller } from '../types.js';
export interface DialogOptions { modal?: boolean; backdrop?: boolean }
export interface Dialog extends Controller {
  open(invoker?: Element | null, source?: string): boolean;
  close(source?: string): boolean;
  toggle(invoker?: Element | null, source?: string): boolean;
}
type Target = Host<HTMLDialogElement>;
export const dialog: {
  init(target: Target, options?: DialogOptions): Dialog;
  open(target: Target, options?: DialogOptions): boolean;
  close(target: Target): boolean;
  toggle(target: Target, options?: DialogOptions): boolean;
};
