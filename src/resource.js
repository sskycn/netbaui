import { createState } from './state.js';

// Keep one active key per view. A new read supersedes the previous one.
export function createResource(load, { maxAge = 0 } = {}) {
  if (typeof load !== 'function' || !Number.isFinite(maxAge) || maxAge < 0) {
    throw new TypeError('Expected a loader and a nonnegative maxAge');
  }
  const state = createState({ status:'idle' });
  let pending, expires = 0;
  function read(key) {
    const current = state.get();
    if (pending && Object.is(key, pending.key)) return pending.promise;
    if (current.status === 'ready' && Object.is(key, current.key) && performance.now() < expires) {
      return Promise.resolve(current.data);
    }
    const previous = pending;
    const controller = new AbortController();
    const { signal } = controller;
    const promise = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return load(key, { signal });
    }).then(data => {
      signal.throwIfAborted();
      pending = undefined;
      expires = performance.now() + maxAge;
      state.set({ status:'ready', key, data });
      return data;
    }, error => {
      signal.throwIfAborted();
      pending = undefined;
      state.set({ status:'error', key, error });
      throw error;
    });
    pending = { key, controller, promise };
    state.set({ status:'loading', key });
    previous?.controller.abort();
    return promise;
  }
  function reset(destroy) {
    const previous = pending;
    pending = undefined;
    if (destroy) state.destroy();
    else state.set({ status:'idle' });
    previous?.controller.abort();
  }
  return { get:state.get, subscribe:state.subscribe, read, clear:() => reset(false), destroy:() => reset(true) };
}
