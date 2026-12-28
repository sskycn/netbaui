import type { Host, Controller } from '../types.js';
export interface AccordionOptions { multiple?: boolean }
export interface Accordion extends Controller {
  open(index: number): boolean;
  close(index: number): boolean;
  toggle(index: number): boolean;
}
export const accordion: { init(root: Host, options?: AccordionOptions): Accordion };
