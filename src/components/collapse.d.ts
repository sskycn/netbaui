import type { Host, Controller } from '../types.js';
export interface Collapse extends Controller { open(): boolean; close(): boolean; toggle(): boolean }
export const collapse: { init(target: Host<HTMLDetailsElement>): Collapse };
