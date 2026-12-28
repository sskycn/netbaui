import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });

async function fixture(page, content = '') {
  await page.goto('/examples/minimal/');
  await page.evaluate(html => {
    document.body.innerHTML = html;
  }, content);
}

async function demo(page, name = 'showcase') {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/examples/' + name + '/');
  expect(errors).toEqual([]);
}

test('isolated module imports, side effects, explicit and dynamic bindings', async ({ page }) => {
  const paths = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  await fixture(page, '<button data-nb-toggle="dialog" data-nb-target="#test">Show</button><dialog id="test">Hello</dialog>');
  await page.evaluate(() => import('/dist/components/dialog.js').then(() => undefined));
  expect(paths.filter(path => path.startsWith('/dist/components/'))).toEqual(['/dist/components/dialog.js']);
  await page.evaluate(() => import('/dist/netbaui-core.js').then(() => undefined));
  await page.locator('button').click();
  await expect(page.locator('dialog')).not.toBeVisible();
  expect(await page.evaluate(async () => {
    const { init, dialog } = await import('/dist/netbaui-core.js');
    const single = await import('/dist/components/dialog.js');
    const controller = init();
    const host = document.querySelector('dialog');
    const result = [controller === init(), single.dialog.init(host) === dialog.init(host)];
    for (const fn of [() => dialog.init('#missing'), () => dialog.init('['), () => dialog.init(document.createElement('dialog'))]) {
      try { fn(); } catch (err) { result.push(err.name); }
    }
    const dynamic = document.createElement('button');
    dynamic.dataset.nbToggle = 'dialog';
    dynamic.dataset.nbTarget = '#test';
    document.body.append(dynamic);
    dynamic.click();
    result.push(host.open);
    controller.destroy();
    controller.destroy();
    dynamic.click();
    result.push(host.open);
    return result;
  })).toEqual([true, true, 'TypeError', 'SyntaxError', 'TypeError', true, false]);
});

test('modal event order, prevention, independent locks, native closure, removal and reinit', async ({ page }) => {
  await fixture(page, '<button id="start">Open</button><dialog id="a"></dialog><dialog id="b"></dialog>');
  expect(await page.evaluate(async () => {
    const { dialog } = await import('/dist/netbaui-core.js');
    const a = document.querySelector('#a');
    const b = document.querySelector('#b');
    const style = document.documentElement.style;
    style.overflow = 'scroll';
    const log = [];
    for (const type of ['beforeopen', 'open', 'beforeclose', 'close']) {
      a.addEventListener('nb:' + type, event => log.push([type, a.open, event.cancelable]));
    }
    const api = dialog.init(a);
    a.addEventListener('nb:beforeopen', e => e.preventDefault(), { once: true });
    api.open();
    api.open();
    api.open();
    a.addEventListener('nb:beforeclose', e => e.preventDefault(), { once: true });
    api.close();
    dialog.open(b);
    api.close();
    api.close();
    const locked = style.overflow;
    b.remove();
    await new Promise(resolve => requestAnimationFrame(resolve));
    api.destroy();
    api.destroy();
    const fresh = dialog.init(a, { modal: false });
    fresh.open();
    const modal = a.matches(':modal');
    a.close('external');
    await new Promise(resolve => a.addEventListener('nb:close', resolve, { once: true }));
    return { log, locked, restored: style.overflow, fresh: api !== fresh, modal };
  })).toEqual({
    log: [['beforeopen',false,true], ['beforeopen',false,true], ['open',true,false],
      ['beforeclose',true,true], ['beforeclose',true,true], ['close',false,false],
      ['beforeopen',false,true], ['open',true,false], ['close',false,false]],
    locked: 'hidden', restored: 'scroll', fresh: true, modal: false
  });
});

test('standalone dialog and drawer, native method=dialog and focus return', async ({ page }) => {
  await demo(page);
  const launch = page.locator('[data-nb-target="#report"]');
  const dialog = page.locator('#report');
  await launch.click();
  await expect(dialog.locator('input')).toBeFocused();
  await dialog.locator('[value=save]').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.nb-toast')).toContainText('Report named');
  await expect(launch).toBeFocused();
  await launch.click();
  await page.mouse.click(3, 3);
  await expect(dialog).toBeHidden();
  for (const placement of ['start','end','top','bottom']) {
    await page.locator('#filters').evaluate((node, side) => { node.dataset.nbPlacement = side; }, placement);
    await page.locator('[data-nb-target="#filters"]').click();
    await expect(page.locator('#filters')).toBeVisible();
    await expect.poll(() => page.locator('#filters').evaluate((node, side) => {
      const r = node.getBoundingClientRect();
      return Math.abs({ start: r.left, end: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom }[side]);
    }, placement)).toBeLessThan(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#filters')).toBeHidden();
  }
});

test('nested menu, disabled items, activation, dismissal and focus', async ({ page }) => {
  await fixture(page, `<dialog><button id="launch">Actions</button>
    <div id="menu" class="nb-dropdown" hidden>
      <button role="menuitem">First</button><button role="menuitem" disabled>Skip</button>
      <button role="menuitem">Last</button>
    </div></dialog>`);
  await page.evaluate(async () => {
    const { dropdown, dialog } = await import('/dist/netbaui-core.js');
    dropdown.init('#launch', { target: '#menu' });
    dialog.open('dialog');
    document.querySelector('#menu').addEventListener('click', e => { document.title = e.target.textContent; });
  });
  const trigger = page.locator('#launch');
  const menu = page.locator('#menu');
  await trigger.press('ArrowDown');
  const items = menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  for (const [key, index] of [['ArrowDown',2], ['Home',0], ['End',2], ['ArrowUp',0]]) {
    await page.keyboard.press(key);
    await expect(items.nth(index)).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('dialog')).toBeVisible();
  for (const key of ['Space','Enter']) {
    await trigger.press('ArrowUp');
    await page.keyboard.press(key);
    await expect(page).toHaveTitle('Last');
    await expect(menu).toBeHidden();
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toBeHidden();
});

test('native popover veto leaves no open state and allows a retry', async ({ page }) => {
  await fixture(page, '<button>Show</button><div hidden class="nb-popover">Panel</div>');
  expect(await page.evaluate(async () => {
    const { popover } = await import('/dist/components/popover.js');
    const target = document.querySelector('.nb-popover');
    const button = document.querySelector('button');
    const instance = popover.init(button, { target });
    let count = 0;
    target.addEventListener('nb:open', () => count++);
    target.addEventListener('beforetoggle', e => e.preventDefault(), { once: true });
    const result = [instance.open(), target.hidden, button.getAttribute('aria-expanded'), count];
    result.push(instance.open(), count, instance.close());
    instance.destroy();
    return result;
  })).toEqual([false, true, 'false', 0, true, 1, true]);
});

test('popover scroll, resize, relocation, outside click, fallback and RTL', async ({ page }) => {
  await fixture(page, '<div dir="rtl" style="height:1800px"><button style="margin:180px">Anchor</button><div hidden class="nb-popover">Panel</div></div>');
  const panel = page.locator('.nb-popover');
  for (const fallback of [false, true]) {
    await page.evaluate(async fallback => {
      const { popover } = await import('/dist/netbaui-core.js');
      const target = document.querySelector('.nb-popover');
      if (fallback) target.showPopover = undefined;
      popover.init('button', { target }).open();
    }, fallback);
    const distance = () => panel.evaluate(node => {
      const a = document.querySelector('button').getBoundingClientRect();
      const b = node.getBoundingClientRect();
      return Math.abs(a.right - b.right) + Math.abs(a.bottom + 8 - b.top);
    });
    await expect.poll(distance).toBeLessThan(2);
    await page.evaluate(() => window.scrollBy(0, 40));
    await expect.poll(distance).toBeLessThan(2);
    await page.locator('button').evaluate(node => { node.style.marginRight = '250px'; });
    await expect.poll(distance).toBeLessThan(2);
    await page.setViewportSize({ width: 768, height: 720 });
    await expect.poll(distance).toBeLessThan(2);
    await page.mouse.click(5, 5);
    await expect(panel).toBeHidden();
    await page.evaluate(async () => (await import('/dist/netbaui-core.js')).popover.init('button').destroy());
    await expect(panel).not.toHaveAttribute('popover');
  }
});

test('tooltip preserves descriptions, text, hover, escape and delay cleanup', async ({ page }) => {
  await fixture(page, '<button aria-describedby="hint">Help</button><span id="hint">Hint</span>');
  await page.evaluate(async () => {
    const { tooltip } = await import('/dist/netbaui-core.js');
    tooltip.init('button', { text: '<b>Text</b>', showDelay: 10, hideDelay: 300 });
  });
  const trigger = page.locator('button');
  await trigger.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveText('<b>Text</b>');
  await tip.hover();
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-describedby', 'hint');
  await trigger.focus();
  await expect(tip).toBeVisible();
  await page.evaluate(async () => {
    const { tooltip } = await import('/dist/netbaui-core.js');
    tooltip.init('button').destroy();
    const pending = tooltip.init('button', { text: 'Late' });
    document.querySelector('button').dispatchEvent(new Event('pointerenter'));
    pending.destroy();
  });
  await expect(tip).toHaveCount(0);
});

test('tabs support manual and vertical automatic selection with rollback', async ({ page }) => {
  await demo(page);
  const list = page.locator('#tab-demo');
  const buttons = list.getByRole('tab');
  await buttons.first().press('ArrowRight');
  await expect(buttons.nth(1)).toBeFocused();
  await expect(page.locator('#week')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#month')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(buttons.first()).toBeFocused();
  expect(await page.evaluate(async () => {
    const { tabs } = await import('/dist/netbaui.js');
    const root = document.querySelector('#tab-demo');
    tabs.init(root).destroy();
    const fallback = root.querySelectorAll('[hidden],[role="tab"]').length;
    const instance = tabs.init(root, { activation: 'auto', orientation: 'vertical' });
    root.addEventListener('nb:beforechange', event => event.preventDefault(), { once: true });
    const canceled = instance.select(1);
    return [fallback, canceled, instance.select(2), instance.index];
  })).toEqual([0, false, false, 0]);
  await buttons.first().press('End');
  await expect(page.locator('#month')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#week')).toBeVisible();
});

test('native disclosure, scoped grouping, explicit multi-open and teardown', async ({ page }) => {
  await demo(page);
  await page.locator('#disclosure summary').press('Space');
  await expect(page.locator('#disclosure p')).toBeVisible();
  await page.locator('#questions summary').last().click();
  await expect(page.locator('#questions details[open]')).toHaveCount(1);
  expect(await page.evaluate(async () => {
    const { accordion, collapse, bindings } = await import('/dist/netbaui.js');
    const a = document.querySelector('#questions');
    const b = a.cloneNode(true);
    b.removeAttribute('id');
    for (const node of b.children) node.removeAttribute('name');
    document.body.append(b);
    bindings.scan(b);
    const single = accordion.init(b);
    single.open(0);
    const independent = a.lastElementChild.open && b.firstElementChild.open;
    single.destroy();
    const multi = accordion.init(b, { multiple: true });
    multi.open(1);
    collapse.init('#disclosure').close();
    return [independent, b.querySelectorAll('[open]').length, document.querySelector('#disclosure').open];
  })).toEqual([true, 2, false]);
});

test('safe message contents, bounded queue, dismissal, pause and notification actions', async ({ page }) => {
  await fixture(page, '<button>Start</button>');
  await page.locator('button').focus();
  await page.evaluate(async () => {
    const { toast } = await import('/dist/netbaui-core.js');
    for (let i = 0; i < 20; i++) toast.info(String(i), { max: 2, duration: 0 });
  });
  const toasts = page.locator('.nb-toast');
  await expect(toasts).toHaveCount(2);
  await expect(page.getByText('Start')).toBeFocused();
  await toasts.first().getByLabel('Dismiss').click();
  await expect(toasts.last().getByRole('status')).toHaveText('Info8');
  await page.evaluate(async () => {
    const { toast, notification } = await import('/dist/netbaui-core.js');
    toast.clear();
    notification.show({
      title: '<img src="x">', description: 'Ready', placement: 'bottom-start',
      action: { label: 'Review', run() { document.title = 'Reviewed'; } }
    });
    toast.warning('Pause', { duration: 300 });
    document.querySelector('.nb-toast button').focus();
  });
  await expect(page.locator('.nb-notification img')).toHaveCount(0);
  await expect(page.locator('.nb-notification')).toContainText('<img src="x">');
  await page.waitForTimeout(330);
  await expect(toasts).toHaveCount(1);
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page).toHaveTitle('Reviewed');
  await expect(page.locator('.nb-messages')).toHaveCount(0);
});

test('confirmation success, escape, concurrent destruction and detached dialog', async ({ page }) => {
  await demo(page);
  await page.locator('#remove').click();
  await expect(page.locator('.nb-confirm [value="cancel"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nb-toast')).toContainText('Cancelled');
  await page.locator('#remove').click();
  await page.locator('.nb-confirm [value="accept"]').click();
  await expect(page.locator('.nb-toast').last()).toContainText('Draft removed');
  expect(await page.evaluate(async () => {
    const { confirm } = await import('/dist/netbaui.js');
    const a = confirm({ title: '<em>One</em>' });
    const b = confirm({ title: 'Two' });
    const count = document.querySelectorAll('.nb-confirm:modal').length;
    confirm.destroyAll();
    const other = confirm();
    document.querySelector('.nb-confirm').remove();
    return [count, ...await Promise.all([a, b, other]), document.documentElement.style.overflow];
  })).toEqual([2, false, false, false, '']);
});

test('loading releases overlap, disabled and aria states, reduced motion', async ({ page }) => {
  await fixture(page, '<button disabled aria-busy="false">Save</button><div id="host"></div>');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(async () => {
    const { loading } = await import('/dist/netbaui-core.js');
    const button = document.querySelector('button');
    const a = loading.show(button, { text: '<b>Saving</b>' });
    const b = loading.show(button);
    const result = [a.hide(), a.hide(), button.ariaBusy, button.querySelectorAll('b').length];
    const spinner = button.querySelector('.nb-loading');
    result.push(getComputedStyle(spinner, '::before').animationName);
    b.hide();
    const host = document.querySelector('#host');
    loading.show(host, { overlay: true });
    host.remove();
    await Promise.resolve();
    return [...result, button.textContent, button.disabled, button.getAttribute('aria-busy'), host.childElementCount];
  })).toEqual([true, false, 'true', 0, 'none', 'Save', true, 'false', 0]);
});

test('farm creation, editing, deletion and cancellation', async ({ page }) => {
  await demo(page, 'farms');
  await page.getByRole('button', { name: 'Add farm' }).click();
  await page.getByLabel('Farm name').first().fill('Test field');
  await page.getByLabel('Area (ha)').first().fill('10');
  await page.getByRole('button', { name: 'Create farm' }).click();
  await expect(page.locator('#count')).toHaveText('5');
  await page.getByLabel('Actions for Test field').click();
  await page.getByRole('menuitem', { name: 'Edit farm' }).click();
  await page.locator('#edit [name="area"]').fill('20');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#area')).toHaveText('526 ha');
  for (const choice of ['Cancel', 'Delete']) {
    await page.getByLabel('Actions for Test field').click();
    await page.getByRole('menuitem', { name: 'Delete farm' }).click();
    await page.getByRole('button', { name: choice, exact: true }).click();
    await expect(page.locator('#count')).toHaveText(choice === 'Cancel' ? '5' : '4');
  }
});

test('user actions and settings apply only to the current page', async ({ page }) => {
  await demo(page, 'users');
  await page.getByLabel('Actions for Alex Lee').click();
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await page.locator('.nb-confirm [value=accept]').click();
  await expect(page.locator('.nb-notification')).toContainText('Inactive');
  await page.locator('.nb-notification').getByText('View details').click();
  await page.locator('#person-panel input').focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#person-panel')).toBeVisible();
  await demo(page, 'settings');
  await page.getByLabel('Weekly summary').check();
  await page.getByText('Save preferences').click();
  await page.getByText('Apply', { exact: true }).click();
  await expect(page.locator('.nb-toast')).toContainText('Preferences saved');
  await expect(page.locator('output')).toContainText('2 delivery');
});

for (const width of [360, 768, 1280, 1920]) {
  test('interactive layouts at ' + width, async ({ page, browserName }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: width === 768 ? 'dark' : 'light', reducedMotion: 'reduce' });
    for (const name of ['farms', 'users', 'settings', 'showcase']) {
      await demo(page, name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
      if (name === 'showcase') await page.locator('#preview-button').click();
      if (name === 'users') {
        await page.locator('tbody tr').first().locator('button').first().click();
        await page.getByText('View details', { exact: true }).first().click();
      }
      if (name === 'farms') await page.locator('tbody tr').first().locator('button').first().click();
      if (name === 'settings') await page.getByText('Save preferences').click();
      const overlay = page.locator('dialog[open], .nb-dropdown:visible, .nb-popover:visible');
      await expect(overlay).toHaveCount(1);
      await expect.poll(() => overlay.evaluate(node => {
        const box = node.getBoundingClientRect();
        return box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1;
      })).toBe(true);
      if (browserName === 'chromium' && width !== 1920) await page.screenshot({ path: info.outputPath(name + '.png') });
      await page.keyboard.press('Escape');
      await expect(overlay).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}

test('projected panel keeps scoped brand, dark scheme and density, nested close stays local', async ({ page }) => {
  await fixture(page, `<div data-nb-theme="dark" data-nb-density="compact" style="--nb-color-primary:#82e0ac">
      <button id="source" data-nb-toggle="dialog" data-nb-target="#remote">Open scoped</button>
    </div>
    <dialog class="nb-dialog" id="remote" aria-label="Scope">
      <button class="nb-button nb-button-primary" id="inner" data-nb-toggle="popover" data-nb-target="#nested">Options</button>
      <div class="nb-popover" hidden id="nested"><button data-nb-close>Done</button></div>
    </dialog>`);
  await page.evaluate(() => import('/dist/netbaui.min.js').then(() => undefined));
  await page.locator('#source').click();
  const modal = page.locator('#remote');
  const button = page.locator('#inner');
  await expect(modal).toHaveCSS('color-scheme', 'dark');
  await expect(button).toHaveCSS('height', '30px');
  await expect(button).toHaveCSS('background-color', 'rgb(130, 224, 172)');
  await button.click();
  await page.getByText('Done').click();
  await expect(modal).toBeVisible();
  await expect(page.locator('#nested')).toBeHidden();
  await modal.evaluate(node => node.addEventListener('nb:beforeclose', event => event.preventDefault(), { once: true }));
  await page.keyboard.press('Escape');
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(modal).not.toHaveAttribute('style');
});

test('declarative subtree teardown restores attributes and cancels pending work', async ({ page }) => {
  await fixture(page, '<main></main>');
  expect(await page.evaluate(async () => {
    const { init } = await import('/dist/netbaui-core.js');
    const root = document.querySelector('main');
    const bindings = init(root);
    const group = document.createElement('div');
    group.innerHTML = '<button data-nb-toggle="popover" data-nb-target="#new">More</button><div class="nb-popover" hidden id="new">Content</div>';
    root.append(group);
    const original = group.cloneNode(true);
    bindings.scan(group);
    bindings.scan(group);
    const button = group.querySelector('button');
    button.click();
    const expanded = button.getAttribute('aria-expanded');
    bindings.destroy();
    button.click();
    return [expanded, original.isEqualNode(group)];
  })).toEqual(['true', true]);
});

test('zoomed visual viewport, persistent notifications and loading overlay', async ({ page, browserName }) => {
  await demo(page, 'showcase');
  await page.setViewportSize({ width: 640, height: 480 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
  const button = page.locator('#preview-button');
  await button.scrollIntoViewIfNeeded();
  if (browserName === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    expect(await page.evaluate(() => visualViewport.scale)).toBe(2);
  }
  await button.evaluate(el => el.click());
  await expect.poll(() => page.locator('#preview-panel').evaluate(node => {
    const rect = node.getBoundingClientRect();
    const v = visualViewport;
    return rect.top >= v.offsetTop && rect.left >= v.offsetLeft &&
      rect.bottom <= v.offsetTop + v.height + 1 && rect.right <= v.offsetLeft + v.width + 1;
  })).toBeTruthy();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(async () => {
    const { notification, loading, toast } = await import('/dist/netbaui.js');
    const host = document.querySelector('#themes [data-nb-theme="dark"]');
    const state = loading.show(host, { overlay: true });
    const position = getComputedStyle(host.querySelector('.nb-loading')).position;
    state.hide();
    notification.show({ title: 'Details', scope: host });
    toast.info('Test', { scope: host, duration: 0 });
    const color = getComputedStyle(host.querySelector('.nb-notification')).backgroundColor;
    notification.clear();
    const count = host.querySelectorAll('.nb-toast').length;
    toast.clear();
    return [position, color, count, host.querySelector('.nb-messages') === null];
  })).toEqual(['absolute', 'rgb(25, 34, 51)', 1, true]);
});

test('visibility wins over layout classes and content remains before enhancement', async ({ page }) => {
  await fixture(page, `<dialog class="nb-dialog nb-stack">Hidden</dialog>
    <div class="nb-tabs"><div data-nb-tablist aria-label="View">
      <button data-nb-tab="one">One</button><button data-nb-tab="two">Two</button>
    </div>
    <div class="nb-stack" id="one">First</div><div class="nb-flex" id="two">Second</div></div>`);
  await expect(page.locator('dialog')).toBeHidden();
  await expect(page.locator('#two')).toBeVisible();
  await page.evaluate(async () => { (await import('/dist/netbaui-core.js')).tabs.init('.nb-tabs'); });
  await expect(page.locator('#two')).toBeHidden();
  await page.locator('[data-nb-tab="two"]').click();
  await expect(page.locator('#one')).toBeHidden();
  await expect(page.locator('#two')).toBeVisible();
});
