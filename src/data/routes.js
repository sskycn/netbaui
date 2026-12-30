// A route describes a view of the current document. The HTTP host owns
// pathname rewrites. Hash routes also work on a plain static file server.
import { convert } from './values.js';

export function routeState(routes, url) {
  const fragment = url.hash.startsWith('#/') ? new URL(url.hash.slice(1), url.origin) : null;
  for (const route of routes) {
    const hash = route.path.startsWith('#');
    if (hash !== !!fragment) continue;
    const current = fragment || url;
    const segments = current.pathname.split('/').filter(Boolean);
    const pattern = route.path.replace(/^#/, '').split('/').filter(Boolean);
    if (pattern.length !== segments.length || pattern.some((key,i) => !key.startsWith(':') && segments[i] !== key)) continue;
    const values = new Map();
    try {
      pattern.forEach((key,i) => {
        if (key.startsWith(':')) values.set(key.slice(1), decodeURIComponent(segments[i]));
      });
      for (const field of route.params || []) {
        const value = values.get(field.name) ?? current.searchParams.get(field.name) ?? field.value;
        values.set(field.name, convert(value, field));
      }
      return { name:route.name, params:Object.fromEntries(values), title:route.title, description:route.description };
    } catch { break; }
  }
  return { name:'notFound', params:{}, title:'404' };
}

export function router(routes, update, signal) {
  const initialTitle = document.title;
  const meta = document.querySelector('meta[name="description"]') || document.createElement('meta');
  const initialDescription = meta.content;
  let current, frame;
  const positions = new Map();
  const previous = history.scrollRestoration;
  history.scrollRestoration = 'manual';
  function sync() {
    if (current === location.href) return;
    if (current) {
      if (positions.size > 128) positions.delete(positions.keys().next().value);
      positions.set(current, [scrollX, scrollY]);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => window.scrollTo(...(positions.get(location.href) || [0,0])));
    }
    current = location.href;
    const value = routeState(routes, new URL(current));
    document.title = value.title || initialTitle;
    meta.name = 'description';
    meta.content = value.description || initialDescription;
    if (!meta.isConnected && meta.content) document.head.append(meta);
    update(value);
  }
  for (const type of ['popstate','hashchange']) window.addEventListener(type, sync, { signal });
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    positions.clear();
    history.scrollRestoration = previous;
  }, { once:true });
  sync();
}
