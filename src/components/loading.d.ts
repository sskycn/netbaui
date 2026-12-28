import type { Host } from '../types.js';
export interface LoadingOptions { text?: string; overlay?: boolean }
export interface Loading { hide(): boolean }
export const loading: { show(target: Host, options?: LoadingOptions): Loading; clear(target: Host): void };
