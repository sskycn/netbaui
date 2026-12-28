import { focus, identify, registry, remember } from '../core/dom.js';
import { popup } from '../core/floating.js';

function menu(anchor, node, signal, close, open) {
  anchor.setAttribute('aria-haspopup', 'menu');
  node.setAttribute('role', 'menu');
  if (!node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby')) {
    node.setAttribute('aria-labelledby', identify(anchor));
  }
  const items = [...node.querySelectorAll('[role="menuitem"]')];
  const resets = items.map(item => remember(item, 'tabindex'));
  for (const item of items) item.tabIndex = -1;
  const enabled = () => items.filter(item => !item.matches(':disabled,[aria-disabled="true"],[hidden]'));
  const move = last => focus(enabled().at(last ? -1 : 0));
  anchor.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const last = event.key === 'ArrowUp';
    if (!open(last ? 'up' : 'down') && !node.hidden) move(last);
  }, { signal });
  node.addEventListener('keydown', event => {
    const choices = enabled();
    const index = choices.indexOf(event.target);
    if (event.key === 'Tab') {
      if (close('tab')) focus(anchor);
      return;
    }
    const offset = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 }[event.key];
    if (typeof offset === 'number') {
      event.preventDefault();
      focus(choices.at(offset % choices.length));
    } else if (['Enter', ' '].includes(event.key) && index >= 0) {
      event.preventDefault();
      event.target.click();
    }
  }, { signal });
  node.addEventListener('click', event => {
    const item = event.target.closest('[role="menuitem"]');
    if (!item) return;
    if (!enabled().includes(item)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else close('select');
  }, { signal, capture: true });
  return { focus: move, destroy: () => resets.forEach(reset => reset()) };
}

const { init } = registry('button', (anchor, config, signal) => popup(anchor, config, signal, menu));
export const dropdown = { init };
