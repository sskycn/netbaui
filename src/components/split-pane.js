import { create, emit, identify, registry, remember } from '../core/dom.js';

export const createSplitPane = registry('.nb-split', (host, config, signal) => {
  if (host.children.length !== 2) throw new TypeError('Expected two panes');
  const [first, second] = host.children;
  const vertical = config.direction === 'vertical';
  const axis = vertical ? 'clientY' : 'clientX';
  const size = vertical ? 'clientHeight' : 'clientWidth';
  const { min = 96, max = Infinity, minEnd = 96, maxEnd = Infinity, ratio = .5, breakpoint = 480 } = config;
  if (![min, minEnd, ratio, breakpoint].every(n => Number.isFinite(n) && n >= 0) ||
      ratio > 1 || ![max, maxEnd].every(n => typeof n === 'number' && n >= 0) || max < min || maxEnd < minEnd) {
    throw new RangeError('Invalid pane constraints');
  }
  const restore = remember(host, 'data-nb-direction', 'data-nb-stacked');
  const restoreId = remember(first, 'id');
  const style = host.style;
  const hadStyle = host.hasAttribute('style');
  const original = style.getPropertyValue('--nb-pane-size');
  const priority = style.getPropertyPriority('--nb-pane-size');
  const handle = create('div', 'nb-separator');
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-label', config.label || 'Resize panels');
  handle.setAttribute('aria-controls', identify(first));
  handle.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');
  host.dataset.nbDirection = vertical ? 'vertical' : 'horizontal';
  second.before(handle);
  let preferred = ratio, low, high, total, current, written, drag, sign;
  const getSizes = () => Object.freeze({ start: current ?? 0, end: total - (current ?? 0), stacked: handle.hidden });
  function apply(value, notify = true) {
    if (signal.aborted || handle.hidden || !Number.isFinite(value)) return;
    const next = Math.round(Math.max(low, Math.min(high, value)));
    if (notify && total) preferred = next / total;
    if (current === next) return;
    current = next;
    written = next + 'px';
    style.setProperty('--nb-pane-size', written);
    handle.setAttribute('aria-valuenow', String(next));
    if (notify) emit(host, 'paneresize', getSizes());
  }
  function finish(event) {
    if (!drag || event && event.pointerId !== drag.id) return;
    const { id } = drag;
    drag = null;
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
  }
  function resize() {
    if (signal.aborted) return;
    const stacked = host.clientWidth < breakpoint;
    if (stacked !== handle.hidden) current = undefined;
    host.toggleAttribute('data-nb-stacked', stacked);
    handle.hidden = stacked;
    sign = !vertical && getComputedStyle(host).direction === 'rtl' ? -1 : 1;
    total = Math.max(0, host[size] - handle[size]);
    if (stacked) {
      finish();
      current = undefined;
      total = 0;
      return;
    }
    low = Math.max(0, Math.ceil(min), Math.ceil(total - maxEnd));
    high = Math.min(total, Math.floor(max), Math.floor(total - minEnd));
    // If both constraints cannot fit, share the available space proportionally.
    if (low > high) {
      const portion = total < min + minEnd ? min / (min + minEnd) : max / (max + maxEnd);
      low = high = Math.round(total * (Number.isFinite(portion) ? portion : .5));
    }
    handle.setAttribute('aria-valuemin', String(low));
    handle.setAttribute('aria-valuemax', String(high));
    apply(preferred * total, false);
  }
  handle.addEventListener('keydown', event => {
    const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const step = event.shiftKey ? 40 : 10;
    const value = { [keys[0]]: current - sign * step, [keys[1]]: current + sign * step, Home: low, End: high }[event.key];
    if (!Number.isFinite(value)) return;
    event.preventDefault();
    apply(value);
  }, { signal });
  handle.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, origin: event[axis], initial: current };
  }, { signal });
  handle.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) apply(drag.initial + sign * (event[axis] - drag.origin));
  }, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, finish, { signal });
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  return {
    getSizes, setSize: value => apply(value),
    reset() { preferred = ratio; apply(ratio * total); preferred = ratio; },
    destroy() {
      observer.disconnect();
      finish();
      handle.remove();
      if (style.getPropertyValue('--nb-pane-size') === written) {
        style.setProperty('--nb-pane-size', original, priority);
      }
      if (!hadStyle && !style.length) host.removeAttribute('style');
      restoreId();
      restore();
    }
  };
}).init;
