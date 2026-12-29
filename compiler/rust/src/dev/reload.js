// Only served by dev --reload. Read the revision that accompanied this HTML.
const url = new URL(import.meta.url);
const [content, initial] = url.search.slice(1).split('.');
const endpoint = new URL('revision', url);
let styles = initial;
let timer;
let request;

function schedule() {
  clearTimeout(timer);
  if (!document.hidden && !request) timer = setTimeout(refresh, 750);
}

async function refresh() {
  const current = new AbortController();
  request = current;
  try {
    const response = await fetch(endpoint, { cache: 'no-store', signal: current.signal });
    if (!response.ok) return;
    const revision = await response.text();
    if (current.signal.aborted || !/^[a-f0-9]{16}\.[a-f0-9]{16}$/.test(revision)) return;
    const [next, css] = revision.split('.');
    if (content !== next) {
      location.reload();
    } else if (styles !== css) {
      styles = css;
      for (const link of document.querySelectorAll('link[rel~="stylesheet"][href]')) {
        const href = new URL(link.href);
        if (href.origin !== location.origin) continue;
        href.searchParams.set('__nb_css', css);
        link.href = href.href;
      }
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
