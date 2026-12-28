import { create, delay, emit, identify, registry, remember } from '../core/dom.js';
import { floating } from '../core/floating.js';
import { placement } from '../core/position.js';

const { init } = registry('*', (anchor, config, signal) => {
  const text = config.text ?? anchor.dataset.nbTooltip;
  if (typeof text !== 'string' || !text) throw new TypeError('Missing tooltip text');
  const side = placement(config.placement ?? anchor.dataset.nbPlacement ?? 'top');
  const showDelay = delay(config.showDelay ?? 300);
  const hideDelay = delay(config.hideDelay ?? 120);
  let timer, clear, overTip = false, hovered = false, focused = false;
  const cancel = () => clearTimeout(timer);
  function show() {
    cancel();
    if (clear || !anchor.isConnected || signal.aborted) return false;
    const tip = create('div', 'nb-tooltip', text);
    tip.setAttribute('role', 'tooltip');
    const reset = remember(anchor, 'aria-describedby');
    anchor.setAttribute('aria-describedby', [anchor.getAttribute('aria-describedby'), identify(tip)].filter(Boolean).join(' '));
    anchor.after(tip);
    function enter() { overTip = true; cancel(); }
    function leave() { overTip = false; scheduleHide(); }
    const release = floating(anchor, tip, side, hide, hide);
    if (!release || signal.aborted) {
      release?.();
      reset();
      tip.remove();
      return false;
    }
    tip.addEventListener('pointerenter', enter);
    tip.addEventListener('pointerleave', leave);
    clear = () => {
      release();
      reset();
      overTip = false;
      tip.removeEventListener('pointerenter', enter);
      tip.removeEventListener('pointerleave', leave);
      tip.remove();
    };
    emit(anchor, 'show', { trigger: anchor });
    return true;
  }
  function hide() {
    cancel();
    if (!clear) return false;
    clear();
    clear = null;
    emit(anchor, 'hide', { trigger: anchor });
    return true;
  }
  function scheduleShow() {
    cancel();
    if (!clear) timer = setTimeout(show, showDelay);
  }
  function scheduleHide() {
    cancel();
    if (!hovered && !focused && !overTip && clear) timer = setTimeout(hide, hideDelay);
  }
  anchor.addEventListener('pointerenter', () => { hovered = true; scheduleShow(); }, { signal });
  anchor.addEventListener('pointerleave', () => { hovered = false; scheduleHide(); }, { signal });
  anchor.addEventListener('focus', () => { focused = true; scheduleShow(); }, { signal });
  anchor.addEventListener('blur', () => { focused = false; scheduleHide(); }, { signal });
  anchor.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancel();
  }, { signal });
  return { show, hide, destroy: hide };
});

export const tooltip = { init };
