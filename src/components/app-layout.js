import { create, emit, focus, identify, registry, remember } from '../core/dom.js';
import { drawer } from './drawer.js';

export const createAppLayout = registry('.nb-app', (host, config, signal) => {
  const side = host.querySelector(':scope > .nb-sidebar');
  const getState = () => Object.freeze({ collapsed, mobile, open: Boolean(panel.open) });
  let collapsed = Boolean(config.collapsed), mobile = false;
  const panel = create('dialog', 'nb-drawer');
  if (!side) {
    collapsed = false;
    const unavailable = () => false;
    return { getState, collapse: unavailable, expand: unavailable, toggle: unavailable,
      openMobileMenu: unavailable, closeMobileMenu: unavailable };
  }

  const restore = remember(host, 'data-nb-collapsed', 'data-nb-ready', 'data-nb-mobile');
  const restoreId = remember(side, 'id');
  const marker = document.createComment('sidebar');
  side.before(marker);
  const label = config.label || 'Navigation';
  const rail = create('button', 'nb-button nb-button-ghost', '☰');
  rail.type = 'button';
  rail.dataset.nbExpand = '';
  rail.setAttribute('aria-label', label);
  side.prepend(rail);
  const buttons = [...host.querySelectorAll('[data-nb-sidebar-toggle]')]
    .filter(node => node.closest('.nb-app') === host && !side.contains(node));
  let generated;
  if (!buttons.length) {
    generated = rail.cloneNode(true);
    generated.removeAttribute('data-nb-expand');
    generated.dataset.nbSidebarToggle = '';
    (host.querySelector(':scope > .nb-app-header, :scope > .nb-app-content') || host).prepend(generated);
    buttons.push(generated);
  }
  const reset = buttons.map(node => remember(node, 'aria-expanded', 'aria-controls', 'hidden'));
  panel.dataset.nbPlacement = 'start';
  panel.setAttribute('aria-label', label);
  const close = create('button', 'nb-button', config.closeLabel || 'Close navigation');
  close.type = 'button';
  close.dataset.nbClose = '';
  const bar = create('div', 'nb-drawer-header');
  bar.append(close);
  panel.append(bar);
  host.append(panel);
  let modal;
  const collapsible = config.collapsible !== false;
  function sync() {
    host.toggleAttribute('data-nb-collapsed', collapsed && !mobile);
    for (const button of buttons) {
      button.hidden = mobile ? config.mobileDrawer === false : !collapsible;
      button.setAttribute('aria-expanded', String(mobile ? panel.open : !collapsed));
      button.setAttribute('aria-controls', identify(mobile && modal ? panel : side));
    }
  }
  function change(next) {
    if (signal.aborted || !collapsible || next === collapsed) return false;
    const move = !mobile && side.contains(document.activeElement);
    collapsed = next;
    sync();
    if (move) focus(next ? rail : buttons[0]);
    emit(host, next ? 'sidebarcollapse' : 'sidebarexpand', getState());
    return true;
  }
  function open(trigger = buttons[0]) {
    return !signal.aborted && mobile && Boolean(modal?.open(trigger));
  }
  function toggle(trigger) {
    return mobile ? panel.open ? modal.close() : open(trigger) : change(!collapsed);
  }
  function resize(narrow) {
    if (signal.aborted || narrow === mobile) return;
    const active = document.activeElement;
    const inSide = side.contains(active);
    mobile = narrow;
    host.toggleAttribute('data-nb-mobile', mobile);
    if (mobile && config.mobileDrawer !== false) {
      panel.append(side);
      modal = drawer.init(panel, { backdrop: config.backdrop !== false });
    } else {
      modal?.destroy();
      modal = null;
      if (side.parentNode !== host) marker.after(side);
    }
    sync();
    if (mobile && inSide && modal) focus(buttons[0]);
    if (!mobile && (active === close || inSide || buttons.includes(active) && !collapsible)) {
      focus(collapsed ? rail : inSide && active !== rail ? active :
        side.querySelector('a[href], button:not([data-nb-expand]):not(:disabled)') || buttons[0]);
    }
  }
  panel.addEventListener('nb:open', sync, { signal });
  panel.addEventListener('nb:close', sync, { signal });
  rail.addEventListener('click', () => change(false), { signal });
  for (const button of buttons) button.addEventListener('click', () => toggle(button), { signal });
  host.toggleAttribute('data-nb-ready', true);
  collapsed &&= collapsible;
  const breakpoint = 1024;
  resize(host.clientWidth < breakpoint);
  sync();
  // Moving the sidebar can change the observed height. Do it outside the delivery cycle.
  let frame;
  const observer = new ResizeObserver(([entry]) => {
    cancelAnimationFrame(frame);
    const narrow = entry.contentRect.width < breakpoint;
    if (narrow !== mobile) frame = requestAnimationFrame(() => resize(narrow));
  });
  observer.observe(host);
  return {
    collapse: () => change(true), expand: () => change(false), toggle: () => toggle(buttons[0]),
    openMobileMenu: open, closeMobileMenu: () => modal?.close() ?? false, getState,
    destroy() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      modal?.destroy();
      modal = null;
      if (side.parentNode !== host) marker.replaceWith(side);
      else marker.remove();
      panel.remove();
      rail.remove();
      generated?.remove();
      reset.forEach(fn => fn());
      restoreId();
      restore();
    }
  };
}).init;
