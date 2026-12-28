import type { Host, Controller } from '../types.js';
export interface TabsOptions { initial?: number; activation?: 'auto' | 'manual'; orientation?: 'horizontal' | 'vertical' }
export interface Tabs extends Controller { readonly index: number; select(index: number, source?: string): boolean }
export const tabs: { init(root: Host, options?: TabsOptions): Tabs };
