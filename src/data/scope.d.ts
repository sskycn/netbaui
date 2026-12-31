import type { State } from '../state.js';
import type { Resource } from '../resource.js';

export interface Scope {
  readonly name: string;
  readonly signal: AbortSignal;
  child(name: string): Scope;
  state<T>(key: string, initial: T): State<T>;
  resource<K, T>(key: string, load: (key: K, context: {signal: AbortSignal}) => T | PromiseLike<T>,
    options?: {maxAge?: number}): Resource<K,T>;
  resource<K, T>(key: string): Resource<K,T>;
  invalidate(key: string): void;
  on<T>(topic: string, fn: (value: T) => void, owner?: AbortSignal): () => void;
  emit<T>(topic: string, value: T): void;
  destroy(): void;
}
export function createScope(name: string, options?: {signal?: AbortSignal; report?: (error: unknown) => void}): Scope;
