import { createState } from '../state.js';
import { createResource } from '../resource.js';

// A root belongs to one application instance. Sharing always requires an
// explicit reference to an owner, never a process-wide state lookup.
export function createScope(name, {signal, report = error => console.error(error)} = {}) {
  const controller = new AbortController();
  const states = new Map(), children = new Map(), cache = new Map(), listeners = new Map();
  const sending = new Set();
  function check(key) {
    controller.signal.throwIfAborted();
    if (typeof key !== 'string' || !key.trim()) throw new TypeError('Expected a scope key');
  }
  check(name);
  function child(key) {
    check(key);
    if (children.has(key)) throw new Error('Scope already active: ' + key);
    const scope = createScope(key, {report});
    children.set(key, scope);
    scope.signal.addEventListener('abort', () => children.delete(key), {once:true});
    return scope;
  }
  function state(key, initial) {
    check(key);
    if (!states.has(key)) states.set(key, createState(initial));
    return states.get(key);
  }
  function resource(key, load, options) {
    check(key);
    const entry = cache.get(key);
    if (entry && load && load !== entry.load) throw new Error('Resource already defined: ' + key);
    if (!entry) cache.set(key, {load, value:createResource(load, options)});
    return cache.get(key).value;
  }
  function invalidate(key) {
    check(key);
    cache.get(key)?.value.clear();
  }
  function on(topic, fn, owner = controller.signal) {
    check(topic);
    if (typeof fn !== 'function') throw new TypeError('Expected an event listener');
    owner.throwIfAborted();
    if (!listeners.has(topic)) listeners.set(topic, new Map());
    const group = listeners.get(topic);
    if (group.has(fn)) {
      const existing = group.get(fn);
      if (existing.owner !== owner) throw new Error('Listener has another owner');
      return existing.off;
    }
    const off = () => {
      owner.removeEventListener('abort', off);
      if (group.get(fn)?.off !== off) return;
      group.delete(fn);
      if (!group.size) listeners.delete(topic);
    };
    owner.addEventListener('abort', off, {once:true});
    group.set(fn, {owner, off});
    return off;
  }
  function emit(topic, value) {
    check(topic);
    if (sending.has(topic)) throw new Error('Circular notification: ' + topic);
    sending.add(topic);
    try {
      const group = listeners.get(topic);
      if (group) for (const [fn, item] of [...group]) {
        if (group.get(fn) !== item) continue;
        try { Promise.resolve(fn(value)).catch(report); } catch (error) { report(error); }
      }
    } finally {
      sending.delete(topic);
    }
  }
  function destroy() {
    if (controller.signal.aborted) return;
    signal?.removeEventListener('abort', destroy);
    controller.abort();
    for (const scope of children.values()) scope.destroy();
    for (const group of listeners.values()) for (const item of group.values()) item.off();
    for (const item of cache.values()) item.value.destroy();
    for (const item of states.values()) item.destroy();
    cache.clear();
    states.clear();
  }
  if (signal?.aborted) destroy();
  else signal?.addEventListener('abort', destroy, {once:true});
  return {name, signal:controller.signal, child, state, resource, invalidate, on, emit, destroy};
}
