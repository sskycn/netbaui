// Only served by dev --reload. Read the revision that accompanied this HTML.
const url = new URL(import.meta.url);
const [content, initial] = url.search.slice(1).split('.');
const endpoint = new URL('revision', url);
const page = location.pathname;
let styles = initial;
let timer;
let request;

function schedule() {
  clearTimeout(timer);
  if (!document.hidden && !request) timer = setTimeout(refresh, 750);
}

// Stage the complete replacement set without applying partial updates.
// A failed or aborted attempt leaves both the DOM and the revision intact.
async function replaceSheets(version, current) {
  const { signal } = current;
  const staged = [];
  const timeout = setTimeout(() => current.abort(), 10000);
  try {
    const ready = [];
    for (const link of document.querySelectorAll('link[rel~="stylesheet" i][href]')) {
      const href = new URL(link.href);
      if (link.disabled || href.origin !== location.origin) continue;
      const next = link.cloneNode(false);
      next.removeAttribute('id');
      href.searchParams.set('__nb_css', version);
      next.href = href.href;
      staged.push({link, next, original: link.href});
      ready.push(new Promise((resolve, reject) => {
        next.onload = () => {
          if (!next.sheet) return reject();
          // Changing link.media can fetch a no-store stylesheet a second time.
          // Hold each parsed sheet until the entire group is ready.
          next.sheet.disabled = true;
          resolve();
        };
        next.onerror = reject;
        link.after(next);
      }));
    }
    await Promise.race([Promise.all(ready), new Promise((_, reject) => {
      signal.addEventListener('abort', reject, { once: true });
    })]);
    if (signal.aborted || staged.some(({link, next, original}) =>
      !link.isConnected || link.href !== original || link.disabled || link.media !== next.media ||
      !next.sheet || next.previousSibling !== link)) return false;
    for (const {link, next} of staged) {
      next.onload = next.onerror = null;
      next.sheet.disabled = false;
      if (link.hasAttribute('id')) next.id = link.id;
      link.remove();
    }
    staged.length = 0;
    return true;
  } finally {
    clearTimeout(timeout);
    for (const {next} of staged) {
      next.onload = next.onerror = null;
      next.remove();
    }
  }
}

async function refresh() {
  const current = new AbortController();
  request = current;
  try {
    const response = await fetch(endpoint, { cache: 'no-store', signal: current.signal,
      headers: { 'X-NetbaUI-Page': page } });
    if (!response.ok) return;
    const revision = await response.text();
    if (current.signal.aborted || !/^[a-f0-9]{16}\.[a-f0-9]{16}$/.test(revision)) return;
    const [next, css] = revision.split('.');
    if (content !== next) {
      location.reload();
    } else if (styles !== css && await replaceSheets(css, current)) {
      styles = css;
    }
  } catch {
    // Keep the last good page when the development server restarts.
  } finally {
    if (request === current) {
      request = undefined;
      schedule();
    }
  }
}

function stop() {
  clearTimeout(timer);
  request?.abort();
  request = undefined;
}
document.addEventListener('visibilitychange', () => document.hidden ? stop() : schedule());
window.addEventListener('pagehide', stop);
window.addEventListener('pageshow', schedule);
schedule();
