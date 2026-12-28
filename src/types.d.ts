export type Host<E extends HTMLElement = HTMLElement> = string | E;
export type Id = string | number;
export type Awaitable<T> = T | Promise<T>;
export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';
export interface Controller { destroy(): void }
export interface RequestContext { signal: AbortSignal }
export type OnCleanup = (dispose: () => void) => void;
