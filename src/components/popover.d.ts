import type { Host, Controller, Placement } from '../types.js';
export interface PopoverOptions { target?: Host; placement?: Placement }
export interface Popover extends Controller {
  open(source?: string): boolean;
  close(source?: string): boolean;
  toggle(source?: string): boolean;
}
export const popover: { init(anchor: Host, options?: PopoverOptions): Popover };
