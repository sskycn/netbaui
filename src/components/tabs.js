import { emit, focus, identify, registry, remember } from '../core/dom.js';

const { init } = registry('*', (root, config, signal) => {
  const list = root.querySelector('[data-nb-tablist]');
  const buttons = [...(list?.querySelectorAll('[data-nb-tab]') ?? [])];
  const panels = buttons.map(button => document.getElementById(button.dataset.nbTab));
  const available = button => !button.matches(':disabled,[aria-disabled="true"]');
  const orientation = config.orientation ?? root.dataset.nbOrientation ?? 'horizontal';
  const activation = config.activation ?? root.dataset.nbActivation ?? 'auto';
  if (!['auto', 'manual'].includes(activation) || !['vertical', 'horizontal'].includes(orientation)) {
    throw new TypeError('Invalid tab options');
  }
  let active = config.initial ?? buttons.findIndex(b => available(b) && b.getAttribute('aria-selected') === 'true');
  if (active === -1) active = buttons.findIndex(available);
  if (!Number.isInteger(active) || !buttons[active] || !available(buttons[active]) ||
      panels.some(panel => !panel || !root.contains(panel)) || new Set(panels).size !== buttons.length) {
    throw new TypeError('Expected enabled tab and unique local panels');
  }
  const reset = [remember(list, 'role', 'aria-orientation')];
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-orientation', orientation);
  buttons.forEach((button, i) => {
    const panel = panels[i];
    reset.push(remember(button, 'role', 'id', 'aria-selected', 'aria-controls', 'tabindex'),
      remember(panel, 'role', 'aria-labelledby', 'hidden', 'tabindex'));
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', identify(button));
    if (!panel.hasAttribute('tabindex')) panel.tabIndex = 0;
  });
  function rove(index) {
    buttons.forEach((button, i) => {
      const next = i === index ? 0 : -1;
      if (button.tabIndex !== next) button.tabIndex = next;
    });
  }
  function render() {
    rove(active);
    buttons.forEach((button, i) => {
      button.setAttribute('aria-selected', String(i === active));
      panels[i].hidden = i !== active;
    });
  }
  render();
  let changing = false;
  function select(index, source = 'api') {
    if (changing || signal.aborted || !root.isConnected || !Number.isInteger(index) ||
        index === active || !buttons[index] || !available(buttons[index])) return false;
    const detail = { index, previous: active, trigger: buttons[index], source };
    changing = true;
    try {
      if (!emit(root, 'beforechange', detail) || signal.aborted) return false;
      active = index;
      render();
    } finally {
      changing = false;
    }
    emit(root, 'change', detail);
    return true;
  }
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-nb-tab]');
    select(buttons.indexOf(button), 'click');
  }, { signal });
  list.addEventListener('keydown', event => {
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const vertical = orientation === 'vertical';
    const rtl = !vertical && getComputedStyle(list).direction === 'rtl';
    const next = vertical ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight';
    const prev = vertical ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft';
    if (!['Home', 'End', next, prev].includes(event.key)) return;
    event.preventDefault();
    const choices = buttons.filter(available);
    const step = event.key === next ? 1 : -1;
    const destination = event.key === 'Home' ? 0 : event.key === 'End' ? -1 :
      (choices.indexOf(event.target) + step) % choices.length;
    const button = choices.at(destination);
    const selected = buttons.indexOf(button);
    if (activation === 'auto') select(selected, 'keyboard');
    else rove(selected);
    focus(button);
  }, { signal });
  list.addEventListener('focusout', event => {
    if (!list.contains(event.relatedTarget)) rove(active);
  }, { signal });
  return { select, get index() { return active; }, destroy: () => reset.forEach(restore => restore()) };
});

export const tabs = { init };
