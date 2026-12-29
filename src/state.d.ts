export interface State<T> {
  get(): T;
  set(value: T): boolean;
  subscribe(callback: (value: T) => void, options?: { signal?: AbortSignal }): () => void;
  destroy(): void;
}
export function createState<T>(initial: T): State<T>;
