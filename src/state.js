// One value per owner. Consumers decide when to render and what to update.
export function createState(initial) {
  let value = initial;
  const events = new EventTarget();
  const lifetime = new AbortController();
  function get() {
    if (lifetime.signal.aborted) throw new Error('State destroyed');
    return value;
  }
  function subscribe(callback, { signal } = {}) {
    get();
    if (typeof callback !== 'function') throw new TypeError('Expected a subscriber');
    const notify = event => {
      // A previous listener can publish a newer value during this dispatch.
      if (Object.is(event.detail.value, value)) callback(value);
    };
    const active = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
    events.addEventListener('change', notify, { signal:active });
    return () => events.removeEventListener('change', notify);
  }
  function set(next) {
    if (Object.is(get(), next)) return false;
    value = next;
    events.dispatchEvent(new CustomEvent('change', { detail:{ value:next } }));
    return true;
  }
  function destroy() {
    lifetime.abort();
    value = undefined;
  }
  return { get, set, subscribe, destroy };
}
