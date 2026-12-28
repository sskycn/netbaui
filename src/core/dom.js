export function element(value, selector = '*') {
  const node = typeof value === 'string' ? document.querySelector(value) : value;
  if (!(node instanceof HTMLElement) || !node.isConnected || !node.matches(selector)) {
    throw new TypeError('Expected a connected element matching ' + selector);
  }
  return node;
}

export function options(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected options object');
  return value;
}

export function delay(value) {
  if (!Number.isFinite(value) || value < 0 || value > 2147483647) throw new RangeError('Invalid duration');
  return value;
}

export function create(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

export function identify(node) {
  if (!node.id) node.id = 'nb-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
  return node.id;
}

export function emit(node, name, detail = {}) {
  return node.dispatchEvent(new CustomEvent('nb:' + name, {
    bubbles: true, cancelable: name.startsWith('before'), detail
  }));
}

export function focus(node) {
  if (node instanceof HTMLElement && node.isConnected && !node.matches(':disabled, [inert]')) node.focus({ preventScroll: true });
}

// Undo just our token when an application has edited the host class list.
export function addClass(node, name) {
  if (node.classList.contains(name)) return () => {};
  const restore = remember(node, 'class');
  node.classList.add(name);
  const written = node.className;
  return () => {
    if (node.className === written) restore();
    else if (node.classList.contains(name)) node.classList.remove(name);
  };
}

// Capture only attributes this interaction owns.
export function remember(node, ...names) {
  const values = names.map(name => node.getAttribute(name));
  return () => names.forEach((name, index) => {
    const value = values[index];
    if (node.getAttribute(name) === value) return;
    if (value == null) node.removeAttribute(name);
    else node.setAttribute(name, value);
  });
}

// A bound instance is reachable through its host, never a global element list.
export function registry(selector, setup) {
  const entries = new WeakMap();
  function init(target, config = {}) {
    const host = element(target, selector);
    const existing = entries.get(host);
    if (existing) return existing;
    if (existing === null) throw new Error('Component initialization already in progress');
    entries.set(host, null);
    const controller = new AbortController();
    let instance;
    try {
      instance = setup(host, options(config), controller.signal);
    } catch (error) {
      controller.abort();
      entries.delete(host);
      throw error;
    }
    const dispose = instance.destroy;
    instance.destroy = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      entries.delete(host);
      dispose?.();
    };
    entries.set(host, instance);
    return instance;
  }
  return { init };
}

// Only active work needs automatic cleanup if the host disappears.
export function watchRemoval(nodes, dispose) {
  const observer = new MutationObserver(() => {
    if (nodes.some(node => !node.isConnected)) dispose();
  });
  observer.observe(document, { childList: true, subtree: true });
  return () => observer.disconnect();
}

// Portaled panels inherit from their trigger at open time. Only override
// differences, leaving explicitly themed panels and inline overrides intact.
export function inheritScope(node, trigger) {
  if (!(trigger instanceof HTMLElement) || trigger === document.body ||
      node.parentElement === trigger.parentElement || node.matches('[data-nb-theme], [data-nb-density]')) return;
  const source = getComputedStyle(trigger);
  const target = getComputedStyle(node);
  const changes = [];
  for (const name of source) {
    if (!name.startsWith('--nb-') || node.style.getPropertyValue(name)) continue;
    const value = source.getPropertyValue(name);
    if (value !== target.getPropertyValue(name)) changes.push([name, value]);
  }
  const hadStyle = node.hasAttribute('style');
  for (const [name, value] of changes) node.style.setProperty(name, value);
  return () => {
    for (const [name, value] of changes) {
      if (node.style.getPropertyValue(name) === value) node.style.removeProperty(name);
    }
    if (!hadStyle && !node.style.length) node.removeAttribute('style');
  };
}
