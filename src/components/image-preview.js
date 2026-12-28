import { create, registry } from '../core/dom.js';
import { button } from '../advanced/control.js';
import { dialog } from './dialog.js';

export const createImagePreview = registry('*', (host, config, signal) => {
  const modal = create('dialog','nb-dialog nb-image-preview');
  modal.setAttribute('aria-label', config.label ?? 'Image preview');
  const stage = create('div','nb-preview-stage');
  const status = create('p','nb-help');
  status.setAttribute('role','status');
  const actions = create('div','nb-flex');
  const previous = button('Previous', () => move(-1));
  const next = button('Next', () => move(1));
  actions.append(previous, next, button('Close', () => view.close()));
  modal.append(stage, status, actions);
  document.body.append(modal);
  const view = dialog.init(modal);
  let images = config.images ?? [], index = 0, current, url;
  function release() {
    if (current) {
      current.onload = current.onerror = null;
      current.removeAttribute('src');
      current.remove();
      current = null;
    }
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  function show() {
    release();
    const item = images[index];
    const image = current = create('img','');
    image.alt = item.alt || item.name || 'Image ' + (index + 1);
    status.textContent = 'Loading…';
    previous.disabled = next.disabled = images.length < 2;
    image.onload = () => {
      if (image === current) status.textContent = (index + 1) + ' / ' + images.length + ' · ' + image.alt;
    };
    image.onerror = () => { if (image === current) status.textContent = 'Image unavailable'; };
    stage.replaceChildren(image);
    const src = item instanceof Blob ? (url = URL.createObjectURL(item)) : item.src;
    if (src) image.src = src;
    else image.onerror();
  }
  function move(step) {
    if (signal.aborted || !modal.open || images.length < 2) return;
    index = (index + step + images.length) % images.length;
    show();
  }
  function open(at = 0, trigger = host) {
    if (signal.aborted || !images[at]) return false;
    index = at;
    show();
    if (!modal.open && !view.open(trigger)) { release(); return false; }
    return true;
  }
  if (config.bind !== false) host.addEventListener('click', () => open(), { signal });
  modal.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  }, { signal });
  modal.addEventListener('nb:close', release, { signal });
  return {
    open, close: () => view.close(), next: () => move(1), previous: () => move(-1),
    update(options) { if (signal.aborted) return; view.close(); release(); images = options.images ?? []; },
    destroy() { release(); images = []; view.destroy(); modal.remove(); }
  };
}).init;
