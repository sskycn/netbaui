import { create, delay, element, emit, options, watchRemoval } from './dom.js';

const lanes = new Set();
const placements = ['top-start', 'top-end', 'bottom-start', 'bottom-end'];
const statuses = ['info', 'success', 'warning', 'error'];

function laneFor(scope, placement, max) {
  const existing = [...lanes].find(lane => lane.scope === scope && lane.placement === placement);
  if (existing) return existing;
  const container = create('div', 'nb-messages');
  container.dataset.nbPlacement = placement;
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', 'Messages');
  scope.append(container);
  const lane = { scope, placement, max, container, visible: new Set(), queue: [] };
  lane.stop = watchRemoval([container], () => clearLane(lane));
  lanes.add(lane);
  return lane;
}

function clearLane(lane, type) {
  for (const item of [...lane.queue, ...lane.visible]) {
    if (!type || item.type === type) item.dismiss();
  }
}

export function clear(type) {
  for (const lane of [...lanes]) clearLane(lane, type);
}

export function message(type, config) {
  const { title, description, action, status = 'info', placement = 'top-end',
    duration = type === 'toast' ? 4000 : 0, max = 3, scope = document.body } = options(config);
  delay(duration);
  if (!Number.isInteger(max) || max < 1 || max > 10 || !placements.includes(placement) || !statuses.includes(status)) {
    throw new RangeError('Invalid message limit, placement or status');
  }
  if (action && (typeof action.run !== 'function' || !action.label)) throw new TypeError('Expected action label and run callback');
  const node = create('div', 'nb-' + type);
  node.dataset.nbStatus = status;
  const content = create('div', 'nb-message-content');
  content.setAttribute('role', 'status');
  const label = create('strong', '', title ?? status[0].toUpperCase() + status.slice(1));
  const text = create('div', '', description);
  const button = create('button', 'nb-button nb-button-icon nb-button-sm', '×');
  button.type = 'button';
  button.setAttribute('aria-label', 'Dismiss');
  node.append(content, button);
  const lane = laneFor(element(scope), placement, max);
  const controller = new AbortController();
  const { signal } = controller;
  let remaining = duration, started, timer, unwatch, hovering = false, inside = false;
  function pause() {
    if (timer == null) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(0, remaining - (performance.now() - started));
  }
  function resume() {
    if (!duration || hovering || inside || timer != null || signal.aborted) return;
    started = performance.now();
    timer = setTimeout(dismiss, remaining);
  }
  function show() {
    lane.visible.add(item);
    lane.container.append(node);
    unwatch = watchRemoval([node], dismiss);
    // Populate a mounted polite live region without moving focus.
    queueMicrotask(() => {
      if (!signal.aborted) content.append(label, text);
    });
    if (action) {
      const link = create('button', 'nb-button nb-button-sm', action.label);
      link.type = 'button';
      link.addEventListener('click', () => {
        dismiss();
        action.run();
      }, { signal });
      node.append(link);
    }
    button.addEventListener('click', dismiss, { signal });
    node.addEventListener('pointerenter', () => { hovering = true; pause(); }, { signal });
    node.addEventListener('pointerleave', () => { hovering = false; resume(); }, { signal });
    node.addEventListener('focusin', () => { inside = true; pause(); }, { signal });
    node.addEventListener('focusout', event => { inside = node.contains(event.relatedTarget); resume(); }, { signal });
    resume();
    emit(node, 'show', { status });
  }
  function dismiss() {
    if (signal.aborted) return false;
    controller.abort();
    pause();
    unwatch?.();
    if (lane.visible.delete(item)) {
      emit(node, 'hide', { status });
      node.remove();
      if (lane.visible.size < lane.max) lane.queue.shift()?.show();
    } else {
      const index = lane.queue.indexOf(item);
      if (index !== -1) lane.queue.splice(index, 1);
    }
    if (!lane.visible.size && !lane.queue.length) {
      lane.stop();
      lane.container.remove();
      lanes.delete(lane);
    }
    return true;
  }
  const item = { type, show, dismiss };
  if (lane.visible.size < lane.max) show();
  else {
    if (lane.queue.length === 12) lane.queue[0].dismiss();
    lane.queue.push(item);
  }
  return { dismiss };
}
