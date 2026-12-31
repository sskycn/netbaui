import type { Operations } from './devices.types.js';

type Input<T extends Operations[keyof Operations]> =
  Pick<T, Extract<keyof T, 'id'>> &
  ({} extends T['query'] ? { query?: T['query'] } : { query: T['query'] }) &
  ({} extends T['body'] ? { body?: T['body'] } : { body: T['body'] }) &
  { signal?: AbortSignal };

export type Requests = {
  [K in keyof Operations]: (input: Input<Operations[K]>) => Promise<unknown>;
};

export function createRequests(request: (options: {
  operation: keyof Operations;
  method: Operations[keyof Operations]['method'];
  path: string;
  query: Operations[keyof Operations]['query'];
  body?: Operations[keyof Operations]['body'];
  signal?: AbortSignal;
}) => Promise<unknown>): Requests;
