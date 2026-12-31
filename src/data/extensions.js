// Install trusted project code only. Descriptors never come from responses,
// content, template archives or remote URLs.
const kinds = ['component','source','editor','validator','expression','step','template'];
const key = (kind, name) => kind + '/' + name;

export function createExtensions({signal, report = error => console.error(error)} = {}) {
  const installed = new Map();
  let closed = false, installing = false;
  function get(kind, name) {
    const entry = installed.get(key(kind,name));
    if (!entry) throw new Error('Missing extension: ' + key(kind,name));
    return entry.value;
  }
  function release(id) {
    const item = installed.get(id);
    installed.delete(id);
    item.controller.abort();
    try { item.dispose?.(); } catch (error) { report(error); }
  }
  function install(descriptors) {
    if (closed || installing) throw new Error('Extension registry is unavailable');
    const pending = new Map(), visiting = new Set(), added = [];
    for (const spec of descriptors) {
      const id = key(spec.kind,spec.name);
      if (spec.api !== 1 || !kinds.includes(spec.kind) || !/^[a-z][a-z0-9-]*$/.test(spec.name) ||
          typeof spec.setup !== 'function' || installed.has(id) || pending.has(id)) {
        throw new Error('Incompatible or duplicate extension: ' + id);
      }
      pending.set(id, spec);
    }
    function activate(id) {
      if (installed.has(id)) return;
      if (visiting.has(id)) throw new Error('Circular extension: ' + id);
      const spec = pending.get(id);
      if (!spec) throw new Error('Missing dependency: ' + id);
      visiting.add(id);
      const needs = new Set(spec.needs || []);
      for (const dep of needs) activate(dep);
      visiting.delete(id);
      const controller = new AbortController();
      try {
        const item = spec.setup({signal:controller.signal, get(kind, name) {
          if (!needs.has(key(kind,name))) throw new Error('Undeclared dependency: ' + key(kind,name));
          return get(kind, name);
        }});
        if (closed || typeof item?.value !== 'function' || item.dispose != null && typeof item.dispose !== 'function') {
          throw new TypeError('Invalid extension lifecycle: ' + id);
        }
        installed.set(id, {controller, value:item.value, dispose:item.dispose});
        added.push(id);
      } catch (error) {
        controller.abort();
        throw error;
      }
    }
    installing = true;
    try {
      for (const id of pending.keys()) activate(id);
    } catch (error) {
      for (const id of added.reverse()) if (installed.has(id)) release(id);
      throw error;
    } finally {
      installing = false;
    }
  }
  function destroy() {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', destroy);
    for (const id of [...installed.keys()].reverse()) release(id);
  }
  if (signal?.aborted) destroy();
  else signal?.addEventListener('abort', destroy, {once:true});
  return {install,get,destroy};
}
