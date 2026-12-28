import type { Host, Controller, Placement } from '../types.js';
export interface TooltipOptions { text?: string; placement?: Placement; showDelay?: number; hideDelay?: number }
export interface Tooltip extends Controller { show(): boolean; hide(): boolean }
export const tooltip: { init(anchor: Host, options?: TooltipOptions): Tooltip };
