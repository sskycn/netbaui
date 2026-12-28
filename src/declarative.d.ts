import type { Controller, Host } from './types.js';
export interface Bindings extends Controller { scan(subtree?: Document | Element): void }
export function init(root?: Document | Host): Bindings;
