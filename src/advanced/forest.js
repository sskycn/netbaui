// Internal handoff after an accepted load, before the new rows are painted.
export const childrenLoaded = Symbol('childrenLoaded');

export function forest(config, signal, redraw) {
  const nodes = new Map();
  const roots = [];
  const tasks = new Map();
  let revision = 0;
  function build(data, parent, replacing, settings = config) {
    const additions = new Map(), top = [];
    const stack = [];
    function push(items, owner, siblings) {
      if (!Array.isArray(items)) throw new TypeError('Expected an array of nodes');
      for (let i = items.length - 1; i >= 0; i--) stack.push([items[i], owner, siblings]);
    }
    push(data, parent, top);
    while (stack.length) {
      const [raw, owner, siblings] = stack.pop();
      const id = settings.getId ? settings.getId(raw) : raw.id ?? raw.value;
      if (typeof id !== 'string' && !Number.isSafeInteger(id)) throw new TypeError('Invalid node ID');
      const key = String(id);
      if (additions.has(key) || parent && nodes.has(key) && !replacing.has(key)) throw new TypeError('Duplicate or cyclic tree ID');
      const node = {
        raw, id, key, parent: owner, children: [], depth: owner ? owner.depth + 1 : 1,
        label: String(settings.getLabel ? settings.getLabel(raw) : raw.label ?? id),
        disabled: Boolean(raw.disabled),
        lazy: Boolean(settings.loadChildren && !raw.children && raw.hasChildren !== false && raw.leaf !== true)
      };
      additions.set(key, node);
      siblings.push(node);
      if (raw.children) push(raw.children, node, node.children);
    }
    return { additions, top };
  }
  function cancel(node) {
    const task = tasks.get(node);
    tasks.delete(node);
    task?.cancel();
  }
  function cancelAll() {
    const pending = [...tasks.values()];
    tasks.clear();
    for (const task of pending) task.cancel();
  }
  signal.addEventListener('abort', cancelAll, { once: true });
  function replace(data, patch) {
    const current = ++revision;
    const next = build(data, null, null, patch ? { ...config, ...patch } : config);
    if (current !== revision || signal.aborted) return false;
    cancelAll();
    if (current !== revision || signal.aborted) return false;
    nodes.clear();
    roots.length = 0;
    for (const node of next.top) roots.push(node);
    for (const [key, item] of next.additions) nodes.set(key, item);
    return true;
  }
  function load(node, refresh = false) {
    if (!node || !config.loadChildren || signal.aborted) return Promise.resolve(false);
    const previous = tasks.get(node);
    if (!refresh && previous) return previous.result;
    if (!refresh && !node.lazy) return Promise.resolve(false);
    // Publish the shared result before invoking reentrant providers or abort listeners.
    const controller = new AbortController();
    let finish;
    const result = new Promise(resolve => { finish = resolve; });
    const task = {
      result, signal: controller.signal,
      cancel() { finish(false); controller.abort(); }
    };
    tasks.set(node, task);
    previous?.cancel();
    fetchChildren(node, task).then(finish, () => finish(false));
    return result;
  }
  async function fetchChildren(node, task) {
    if (tasks.get(node) !== task) return false;
    node.error = false;
    try {
      redraw();
      if (tasks.get(node) !== task) return false;
      const items = await config.loadChildren(node.raw, { signal: task.signal });
      if (tasks.get(node) !== task || nodes.get(node.key) !== node) return false;
      const old = new Set();
      const stack = [...node.children];
      while (stack.length) {
        const child = stack.pop();
        old.add(child.key);
        for (const next of child.children) stack.push(next);
      }
      const next = build(items, node, old);
      if (tasks.get(node) !== task) return false;
      for (const key of old) {
        cancel(nodes.get(key));
        if (tasks.get(node) !== task) return false;
        nodes.delete(key);
      }
      for (const [key, item] of next.additions) nodes.set(key, item);
      node.children = next.top;
      node.lazy = false;
      config[childrenLoaded]?.();
      return true;
    } catch {
      if (tasks.get(node) === task) node.error = true;
      return false;
    } finally {
      if (tasks.get(node) === task) { tasks.delete(node); redraw(); }
    }
  }
  function path(node) {
    const result = [];
    while (node) { result.push(node); node = node.parent; }
    return result.reverse();
  }
  replace(config.nodes ?? config.options ?? []);
  return { nodes, roots, path, replace, load, cancel, cancelAll, busy: node => tasks.has(node) };
}

export const branch = node => Boolean(node.lazy || node.children.length);
