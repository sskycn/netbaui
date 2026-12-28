import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });

test('1000 lifecycle cycles release listeners, timers, frames, observers and locks', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/examples/minimal/');
  const result = await page.evaluate(async () => {
    const { dialog, tooltip, loading, popover, toast, confirm } = await import('/dist/netbaui-core.js');
    const host = document.querySelector('button');
    const panel = document.createElement('div');
    panel.className = 'nb-popover';
    panel.hidden = true;
    const modal = document.createElement('dialog');
    modal.className = 'nb-dialog';
    document.body.append(panel, modal);
    let opens = 0, closes = 0;
    modal.addEventListener('nb:open', () => opens++);
    modal.addEventListener('nb:close', () => closes++);
    const before = document.querySelectorAll('*').length;

    // Instrument this disposable page only. Count subscriptions and pending work, not heap objects.
    const listeners = new Set(), observers = new Set(), timers = new Set(), frames = new Set();
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function(type, fn, opts) {
      const item = { target: this, type, fn };
      listeners.add(item);
      if (opts?.signal) add.call(opts.signal, 'abort', () => listeners.delete(item), { once: true });
      if (opts?.once) add.call(this, type, () => listeners.delete(item), { once: true });
      return add.call(this, type, fn, opts);
    };
    EventTarget.prototype.removeEventListener = function(type, fn, opts) {
      for (const item of listeners) {
        if (item.target === this && item.type === type && item.fn === fn) listeners.delete(item);
      }
      return remove.call(this, type, fn, opts);
    };
    for (const name of ['MutationObserver', 'IntersectionObserver', 'ResizeObserver']) {
      window[name] = class extends window[name] {
        observe(...args) { observers.add(this); super.observe(...args); }
        disconnect() { observers.delete(this); super.disconnect(); }
      };
    }
    function track(request, cancel, set) {
      const schedule = window[request].bind(window);
      const stop = window[cancel].bind(window);
      window[request] = (fn, ...args) => {
        const id = schedule((...values) => { set.delete(id); fn(...values); }, ...args);
        set.add(id);
        return id;
      };
      window[cancel] = id => { set.delete(id); stop(id); };
    }
    track('setTimeout', 'clearTimeout', timers);
    track('requestAnimationFrame', 'cancelAnimationFrame', frames);

    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const api = dialog.init(modal);
      if (dialog.init(modal) !== api) throw Error('duplicate instance');
      api.open();
      api.open();
      if (i % 2) api.close();
      api.destroy();
      api.destroy();
      const state = loading.show(host);
      state.hide();
      const tip = tooltip.init(host, { text: 'Testing' });
      host.dispatchEvent(new Event('pointerenter'));
      tip.destroy();
      if (i % 10 === 0) {
        const popup = popover.init(host, { target: panel });
        popup.open();
        window.dispatchEvent(new Event('resize'));
        popup.destroy();
        toast.info('No retention').dismiss();
      }
    }
    const elapsed = performance.now() - start;
    const requests = Array.from({ length: 12 }, () => confirm());
    confirm.destroyAll();
    const answers = await Promise.all(requests);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      elapsed, opens, closes, extraNodes: document.querySelectorAll('*').length - before,
      overflow: document.documentElement.style.overflow, dialogs: document.querySelectorAll('dialog:modal').length,
      canceled: answers.filter(value => value === false).length, listeners: [...listeners].map(l => l.type),
      timers: timers.size, frames: frames.size, observers: observers.size
    };
  });
  const { elapsed, ...counts } = result;
  console.log(test.info().project.name, '1000 instrumented cycles', elapsed.toFixed(1), 'ms');
  expect(counts).toEqual({
    opens: 1000, closes: 1000, extraNodes: 0, overflow: '', dialogs: 0, canceled: 12,
    listeners: [], timers: 0, frames: 0, observers: 0
  });
});
