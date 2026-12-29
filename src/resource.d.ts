import type { State } from './state.js';
export type ResourceState<K, T> =
  | { status: 'idle' }
  | { status: 'loading'; key: K }
  | { status: 'ready'; key: K; data: T }
  | { status: 'error'; key: K; error: unknown };
export interface Resource<K, T> extends Omit<State<ResourceState<K, T>>, 'set'> {
  read(key: K): Promise<T>;
  clear(): void;
}
export function createResource<K, T>(
  load: (key: K, context: { signal: AbortSignal }) => T | PromiseLike<T>,
  options?: { maxAge?: number }
): Resource<K, T>;
