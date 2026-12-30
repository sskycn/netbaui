import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });

async function fixture(page, html = '<input name="x"><button>Save</button>') {
  await page.goto('/examples/minimal/');
  await page.setContent('<link rel="stylesheet" href="/dist/netbaui.min.css"><form id="subject" class="nb-form">' + html + '</form>');
  await page.evaluate(async () => {
    window.host = document.querySelector('#subject');
    window.createForm = (await import('/dist/components/form.js')).createForm;
    window.field = key => document.getElementsByName(key)[0];
    window.edit = (value, type = 'input', key = 'x') => {
      const input = field(key);
      input.value = value;
      input.dispatchEvent(new Event(type, { bubbles: true }));
    };
    window.pending = [];
    window.defer = (value, data, context) => new Promise((resolve, reject) => {
      pending.push({ value, data, context, resolve, reject });
    });
  });
}

test('native ownership, opaque names, typed values and FormData', async ({ page }) => {
  await fixture(page, '<input name="empty"><input name="id" value="9007199254740993">' +
    '<input type="number" name="precision" value="123456789.123456789"><input type="number" name="n">' +
    '<input name="neg" type="number" value="-3.75"><input name="zero" type="number" value="0">' +
    '<input type="checkbox" name="single"><input type="radio" name="r" value="no">' +
    '<input type="checkbox" name="c" value="a" checked><input type="checkbox" name="c" value="b">' +
    '<textarea name="multi">茶🌱</textarea><input type="hidden" name="h" value="yes">' +
    '<select name="s"><option>One</option></select><select multiple name="m"><option selected>A</option><option selected>B</option></select>' +
    '<input disabled name="omit"><input readonly name="ro" value="ok"><input value="ignored">' +
    '<fieldset disabled><legend><input name="inside" value="first"></legend><input name="skip"></fieldset>' +
    '<input name="day" type="date" value="2026-04-18"><input name="hour" type="time" value="02:00">' +
    '<input name="at" type="datetime-local" value="2026-04-18T02:30"><input name="tag" value="1"><input name="tag" value="2">' +
    '<input name="__proto__" value="safe"><input name="constructor" value="own"><input name="a[0].b" value="literal">' +
    ['elements','reset','submit','action','method'].map(name => '<input name="' + name + '">').join('') +
    '<button name="save" value="draft">Save</button></form><input form="subject" name="outside" value="ok">');
  const values = await page.evaluate(() => {
    window.api = createForm(host, { parse: { precision: value => value } });
    const data = api.getFormData(document.querySelector('button'));
    const record = api.getValues();
    const proto = record.__proto__;
    delete record.__proto__;
    api.reset();
    return [record, proto, Object.getPrototypeOf(record) === Object.prototype, data.getAll('tag'),
      data.get('save'), data.has('single'), data.get('c')];
  });
  expect(values).toEqual([{
    empty: '', id: '9007199254740993', precision: '123456789.123456789', n: null, neg: -3.75,
    zero: 0, single: false, r: null, c: ['a'], multi: '茶🌱', h: 'yes', s: 'One', m: ['A', 'B'],
    ro: 'ok', inside: 'first', day: '2026-04-18', hour: '02:00', at: '2026-04-18T02:30',
    tag: ['1','2'], constructor: 'own', 'a[0].b': 'literal', elements: '', reset: '', submit: '', action: '', method: '', outside: 'ok'
  }, 'safe', true, ['1','2'], 'draft', false, 'a']);
  await page.fill('[name=outside]', 'new');
  expect(await page.evaluate(() => api.getChangedValues())).toEqual({ outside: 'new' });
  expect(await page.evaluate(async () => {
    api.setValue('n', '9007199254740993');
    try { api.getValues(); } catch (error) { return [error.name, await api.validate()]; }
  })).toEqual(['RangeError', false]);
});

test('patch, load, reversion, current baseline, canceled reset and files', async ({ page }) => {
  await fixture(page, '<input type="number" name="n"><input type="checkbox" name="check">' +
    '<input name="c" type="checkbox" value="a"><input name="c" type="checkbox" value="b">' +
    '<input name="r" type="radio" value="a"><input name="r" type="radio" value="b">' +
    '<select name="m" multiple><option>A</option><option>B</option></select><input name="file" type="file">' +
    '<input name="many" type="file" multiple><button type="reset">Reset</button>');
  expect(await page.evaluate(() => {
    window.api = createForm('#subject');
    const original = Object.freeze({ n: 2, check: true, c: Object.freeze(['b','a']), m: ['B'], r: 'b' });
    api.load(original);
    const clean = api.isDirty();
    api.setValues({ n: 0, check: false, c: ['b'] });
    const diff = api.getChangedValues();
    api.setValues(original);
    return [clean, diff, api.isDirty(), api.getValues(), original.c];
  })).toEqual([false, { n: 0, check: false, c: ['b'] }, false,
    { n: 2, check: true, c: ['a','b'], m: ['B'], r: 'b', file: null, many: [] }, ['b','a']]);
  const upload = { name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('demo') };
  await page.setInputFiles('[name=file]', upload);
  await page.setInputFiles('[name=many]', [upload, upload]);
  expect(await page.evaluate(() => {
    const { file, many } = api.getChangedValues();
    const result = [file instanceof File, file.name, many.length, api.getFormData().get('file').size];
    api.setValue('file', '/tmp/fake');
    api.setErrors({ n: 'old' });
    api.load({ n: 0 });
    return [result, api.getValues(), api.getErrors(), api.isDirty()];
  })).toEqual([[true, 'sample.txt', 2, 4], { n: 0, check: false, c: [], m: [], r: null, file: null, many: [] }, {}, false]);
  await page.fill('[name=n]', '5');
  expect(await page.evaluate(() => {
    host.addEventListener('reset', event => event.preventDefault(), { once: true });
    return [api.reset(), api.getValue('n'), api.isDirty()];
  })).toEqual([false, 5, true]);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.locator('[name=n]')).toHaveValue('0');
  expect(await page.evaluate(() => {
    api.setValue('n', -2);
    api.accept();
    api.setValue('n', 1);
    api.reset();
    const number = api.getValue('n');
    api.clear();
    return [number, api.getValue('n'), api.isDirty()];
  })).toEqual([-2, null, false]);
});

test('native constraints, messages, safe errors, descriptions and first focus', async ({ page }) => {
  await fixture(page, '<div class="nb-field"><input name="x" required minlength="2" maxlength="4" aria-describedby="hint" aria-invalid="false"><p id="hint">Help</p></div>' +
    '<input name="n" type="number" min="2" max="4" step="0.5"><input type="email" name="mail">' +
    '<input type="url" name="url"><input name="code" pattern="[0-9]+"><button>Submit</button>');
  await page.evaluate(() => {
    window.api = createForm(host, { summary: true, onSubmit() {}, messages: { valueMissing: '不能为空' } });
  });
  await expect(page.locator('.nb-error')).toHaveCount(0);
  await page.click('button');
  await expect(page.locator('[name=x]')).toBeFocused();
  await expect(page.locator('[name=x]')).toHaveAccessibleDescription('Help 不能为空');
  await expect(page.getByRole('alert')).toHaveText('不能为空');
  expect(await page.evaluate(async () => {
    api.setValues({ x: 'a', n: 1, mail: 'no', url: 'bad', code: 'ABC' });
    const first = await api.validate();
    const keys = Object.keys(api.getErrors()).sort();
    api.setValues({ x: 'ABCDE', n: 5 });
    const results = [await api.validateField('x'), await api.validateField('n')];
    api.setValue('n', 2.1);
    results.push(await api.validateField('n'));
    field('x').setCustomValidity('Consumer error');
    await api.validateField('x');
    const msg = api.getErrors().x;
    field('x').setCustomValidity('');
    api.load({ x: 'abc' });
    api.setErrors({ x: 'server', n: 'keep', unknown: '<img src=x>' }, 'Rejected');
    api.setErrors({ x: '<b>plain</b>', unknown: '<img src=x>' }, 'Rejected');
    return [first, keys, results, msg, api.getFormErrors()];
  })).toEqual([false, ['code','mail','n','url','x'], [false,false,false], 'Consumer error', ['Rejected','<img src=x>']]);
  await expect(page.locator('.nb-field .nb-error')).toHaveCount(1);
  await expect(page.locator('img,b')).toHaveCount(0);
  await page.fill('[name=x]', 'xy');
  expect(await page.evaluate(() => api.getErrors())).toEqual({ n: 'keep' });
  await page.evaluate(() => api.destroy());
  await expect(page.locator('[name=x]')).toHaveAttribute('aria-describedby', 'hint');
  await expect(page.locator('[name=x]')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('.nb-error')).toHaveCount(0);
  await expect(page.locator('form')).not.toHaveAttribute('novalidate', '');
});

test('custom rules, dependencies, cycles, conditional state and cleanup', async ({ page }) => {
  await fixture(page, '<input name="x"><input name="match"><input name="other"><input type="checkbox" name="show">' +
    '<div class="nb-field"><input name="detail" value="kept" readonly></div><input name="a" disabled>' +
    '<fieldset class="nb-field"><input type="radio" name="mode" value="x"><input type="radio" name="mode" value="y"></fieldset>');
  expect(await page.evaluate(async () => {
    let calls = 0;
    window.api = createForm(host, {
      conditions: {
        mode: { visible: v => v.show },
        detail: { visible: v => v.show, required: v => v.show, readOnly: v => !v.show },
        a: { disabled: v => !v.show }
      },
      rules: {
        x: [{ required: true }, { minLength: 2, maxLength: 3 }, { pattern: /^a/ }, { dependencies: ['match'], validate: () => true }],
        match: { dependencies: ['x'], validate(v, all) { calls++; return v === all.x || 'Mismatch'; } },
        other: [{ min: 1, max: 5 }, { validate: () => undefined }]
      }
    });
    const states = [api.getValue('detail') === undefined, api.getFormData().has('detail'), field('detail').disabled];
    api.setValue('x', 'ab');
    states.push(calls, api.getErrors().match, api.getErrors().other ?? null);
    api.setValue('show', true);
    states.push(api.getValue('detail'), field('detail').required, field('detail').readOnly, field('a').disabled);
    for (const value of ['', 'a', 'abbb', 'bb', 'ab']) {
      api.setValue('x', value);
      states.push(await api.validateField('x'));
    }
    for (const value of ['0','6','3']) {
      api.setValue('other', value);
      states.push(await api.validateField('other'));
    }
    api.setValue('show', false);
    api.destroy();
    if (field('mode').closest('fieldset').hidden) throw Error('Group visibility was not restored');
    return [...states, field('detail').readOnly, field('detail').disabled, field('a').disabled];
  })).toEqual([true,false,true,1,'Mismatch',null,'kept',true,false,false,false,false,false,false,true,false,false,false,true,false,true]);
});
test('out-of-order validators, abort, stale failures, IME and lifecycle transitions', async ({ page }) => {
  await fixture(page);
  const evidence = await page.evaluate(async () => {
    window.api = createForm(host, { rules: { x: { trigger: 'input', validate: defer } } });
    edit('A');
    edit('B');
    const flags = [pending[0].context.signal.aborted, api.isValidating(), api.isDirty()];
    pending[1].resolve('Latest');
    await new Promise(resolve => setTimeout(resolve));
    pending[0].reject(Error('late'));
    await new Promise(resolve => setTimeout(resolve));
    flags.push(api.getErrors().x, api.isValidating());
    const node = field('x');
    node.dispatchEvent(new CompositionEvent('compositionstart'));
    edit('拼');
    edit('拼音');
    flags.push(pending.length);
    node.dispatchEvent(new CompositionEvent('compositionend'));
    flags.push(pending.length);
    api.load({ x: 'new record' });
    pending[2].resolve('old error');
    edit('D');
    api.reset();
    edit('E');
    api.destroy();
    pending[3].reject(Error('old'));
    pending[4].resolve('obsolete');
    return [...flags, ...pending.slice(2).map(p => p.context.signal.aborted), node.hasAttribute('aria-busy')];
  });
  expect(evidence).toEqual([true,true,true,'Latest',false,2,3,true,true,true,false]);
  await expect(page.locator('.nb-error')).toHaveCount(0);
});

test('debounce, validation rejection and safe resubmission', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    window.api = createForm(host, { debounce: 40, rules: { x: { trigger: 'input', validate: defer } },
      onSubmit: () => { window.saved = true; } });
    for (const x of ['a', 'ab', 'abc']) edit(x);
  });
  await expect.poll(() => page.evaluate(() => pending.map(job => job.value))).toEqual(['abc']);
  expect(await page.evaluate(async () => {
    const saving = api.submit();
    const duplicate = await api.submit();
    const flags = [duplicate, api.isSubmitting(), api.isValidating(), pending[0].context.signal.aborted, pending.length];
    pending[1].reject(Error('failed'));
    flags.push(await saving, api.getErrors().x, api.isSubmitting());
    const retry = api.submit();
    pending[2].resolve(true);
    return [...flags, await retry, window.saved];
  })).toEqual([false,true,true,true,2,false,'Validation failed.',false,true,true]);
});

test('callback submission locks early, protects new edits and restores controls', async ({ page }) => {
  await fixture(page, '<input name="x" required><button name="mode" value="one">Save</button>' +
    '<button name="mode" value="two" formnovalidate>Draft</button><button disabled>Locked</button>');
  await page.evaluate(() => {
    window.events = [];
    for (const type of ['beforesubmit','submitstart','submitsuccess','submiterror','dirtychange']) {
      host.addEventListener('nb:' + type, e => events.push([type, Object.keys(e.detail)]));
    }
    window.api = createForm(host, { onSubmit: (v, c) => defer(v.x, v, c) });
  });
  await page.getByText('Draft').click();
  await expect(page.getByText('Save')).toBeDisabled();
  expect(await page.evaluate(() => {
    const { form, formData, submitter } = pending[0].context;
    return [form === host, formData.get('mode'), submitter.value, pending[0].value];
  })).toEqual([true, 'two', 'two', '']);
  await page.fill('input', 'new');
  await page.evaluate(() => {
    pending[0].context.setErrors({ x: 'stale' });
    pending[0].resolve();
  });
  await expect(page.getByText('Save')).toBeEnabled();
  await page.press('input', 'Enter');
  await expect(page.locator('form')).toHaveAttribute('aria-busy', 'true');
  expect(await page.evaluate(() => {
    field('mode').click();
    const ctx = pending[1].context;
    ctx.setErrors({ x: 'Taken' });
    pending[1].resolve();
    return [pending[0].context.signal.aborted, pending.length, ctx.formData.get('mode'), api.isDirty()];
  })).toEqual([true,2,'one',true]);
  await expect(page.locator('.nb-error')).toHaveText('Taken');
  await page.fill('input', 'revised');
  await page.click('button:text("Save")');
  await page.evaluate(() => pending[2].reject(Error('do not show')));
  await expect(page.getByRole('alert')).toHaveText('Submission failed. Please retry.');
  await expect(page.getByText('Locked')).toBeDisabled();
  await expect(page.locator('input')).toHaveValue('revised');
  await page.evaluate(() => {
    window.saving = api.submit();
  });
  expect(await page.evaluate(async () => {
    pending[3].resolve();
    return [await saving, api.isDirty(), api.getState().submitted, api.getValue('x'),
      events.every(([, keys]) => keys.every(k => k === 'dirty'))];
  })).toEqual([true,false,true,'revised',true]);
  expect(await page.evaluate(async () => {
    host.addEventListener('nb:beforesubmit', e => e.preventDefault(), { once: true });
    const stopped = await api.submit();
    const active = api.submit();
    await new Promise(resolve => setTimeout(resolve));
    api.cancelSubmit();
    return [stopped, await active, pending.at(-1).context.signal.aborted];
  })).toEqual([false,false,true]);
});

test('native mode sends submitter overrides, skips formnovalidate and respects native validation', async ({ page }) => {
  await fixture(page, '<input name="x" required><button>Save</button>' +
    '<button name="which" value="b" formtarget="result" formmethod="post" formaction="/alternate" formenctype="text/plain" formnovalidate>Draft</button>' +
    '</form><iframe name="result"></iframe>');
  await page.route('**/alternate', route => route.fulfill({ body: 'ok', contentType: 'text/html' }));
  await page.evaluate(() => { window.api = createForm(host); });
  expect(await page.evaluate(() => api.submit())).toBe(false);
  const sent = page.waitForRequest('**/alternate');
  await page.evaluate(() => api.submit(field('which')));
  const request = await sent;
  expect(request.method()).toBe('POST');
  expect(request.headers()['content-type']).toContain('text/plain');
  expect(request.postData()).toContain('which=b');
  await expect(page.locator('form')).toBeVisible();
  expect(await page.evaluate(async () => {
    api.destroy();
    let count = 0;
    window.api = createForm(host, { rules: { x: { validate: v => v === 'valid' || 'Invalid' } } });
    host.addEventListener('submit', event => { event.preventDefault(); count++; });
    api.setValue('x', 'wrong');
    const first = await api.submit();
    api.setValue('x', 'valid');
    await api.submit();
    return [first, count, host.hasAttribute('novalidate')];
  })).toEqual([false,1,false]);
});
test('generated native forms and repeats keep identity and remove stale errors', async ({ page }) => {
  await fixture(page, '<p>Keep me</p>');
  expect(await page.evaluate(async () => {
    const { createDataForm } = await import('/dist/netbaui-data-form.min.js');
    const { createRepeat } = await import('/dist/netbaui-repeat.min.js');
    const custom = document.createElement('textarea');
    const api = createDataForm(host, {
      fields: [
        { name: 'title', label: '<b>Title</b>', required: true, help: 'Hint', minLength: 2, maxLength: 10, placeholder: 'Name' },
        { name: 'area', type: 'number', min: 1, max: 3, step: 1, defaultValue: 2 },
        { name: 'active', type: 'checkbox', defaultValue: false },
        { name: 'other', render: custom, visible: data => data.active, required: data => data.active },
        { name: 'mode', type: 'select', options: [{ label: 'Safe', value: 's' }], rules: { validate: () => 'Unavailable' } }
      ]
    });
    const original = api.getValues();
    api.setValue('active', true);
    const container = document.createElement('div');
    host.append(container);
    const repeat = createRepeat(container, { form: api, fields: [{ name: 'code', required: true }] });
    const [first, middle, last] = repeat.load([{ code: 'A' }, {}, {}]);
    await api.validate();
    const ids = Array.from(host.querySelectorAll('[id]'), node => node.id);
    const associated = [...host.querySelectorAll('label')].every(label => label.control);
    const count = container.querySelectorAll('.nb-error').length;
    repeat.remove(middle);
    const remaining = repeat.getValues();
    const valid = [first, last].every(id => document.getElementById(id)) && !document.getElementById(middle);
    const flags = [api.getErrors().mode, custom.required, Object.hasOwn(api.getErrors(), middle + '.code'),
      container.querySelectorAll('.nb-error').length, host.querySelectorAll('b').length];
    repeat.destroy();
    api.destroy();
    return [original, ids.length === new Set(ids).size, associated, count, remaining, valid, ...flags, host.textContent];
  })).toEqual([{ title: '', area: 2, active: false, mode: 's' },true,true,2,[{ code: 'A' },{ code: '' }],
    true,'Unavailable',true,false,1,0,'Keep me']);
});

test('1000 init/edit/destroy cycles release listeners, timers and pending work', async ({ page }) => {
  await fixture(page, '<input name="x" aria-describedby="help"><p id="help">Keep</p><button>Send</button>');
  expect(await page.evaluate(async () => {
    const other = document.createElement('form');
    other.append(document.createElement('input'));
    other.firstChild.name = 'x';
    document.body.append(other);
    const separate = createForm(other);
    const active = new Set();
    const timers = new Set();
    const listen = document.addEventListener.bind(document);
    document.addEventListener = (type, cb, options) => {
      if (options?.signal) {
        const item = {};
        active.add(item);
        options.signal.addEventListener('abort', () => active.delete(item));
      }
      listen(type, cb, options);
    };
    const start = window.setTimeout;
    const clear = window.clearTimeout;
    window.setTimeout = (...args) => { const id = start(...args); timers.add(id); return id; };
    window.clearTimeout = id => { timers.delete(id); clear(id); };
    let calls = 0;
    const initial = host.outerHTML;
    for (let i = 0; i < 1000; i++) {
      const api = createForm(host, { rules: { x: { trigger: 'input', debounce: 100, validate() { calls++; return true; } } } });
      if (api !== createForm(host)) throw Error('duplicate');
      edit(String(i));
      api.destroy();
      api.destroy();
    }
    const api = createForm(host, { onSubmit: (v, c) => defer(v.x, v, c) });
    const saving = api.submit();
    await new Promise(resolve => start(resolve));
    host.remove();
    api.destroy();
    document.body.append(host);
    pending[0].reject(Error('late'));
    const fresh = createForm(host);
    api.destroy();
    const independent = !separate.isDirty() && fresh !== api;
    fresh.destroy();
    separate.destroy();
    return [active.size, timers.size, calls, initial === host.outerHTML, pending[0].context.signal.aborted,
      await saving, independent, host.querySelector('button').disabled];
  })).toEqual([0,0,0,true,true,false,true,false]);
});

const example = (page, slug) => page.goto('/examples/form-system/' + slug + '/');

test('static bundles, matching fields, generator and deterministic retry', async ({ page }) => {
  await example(page, 'basic');
  await page.fill('#name', 'Hill');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('output')).toHaveText('Saved Hill · 0 m');
  await example(page, 'users');
  await page.selectOption('[name=role]', 'Manager');
  await expect(page.locator('[name=region]')).toBeVisible();
  await page.fill('[name=repeat]', 'demo@example.invalid');
  await page.getByText('Save member').click();
  await expect(page.getByText('Email addresses must match.')).toBeVisible();
  await page.fill('[name=repeat]', 'river@example.invalid');
  await page.fill('[name=region]', 'West');
  await page.getByText('Save member').click();
  await expect(page.locator('output')).toHaveText('Member saved');
  await example(page, 'generator');
  await page.getByRole('button', { name: 'Add contact' }).click();
  await page.getByLabel('Email').fill('test@example.invalid');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.locator('output')).toHaveText('Saved with 1 contacts');
  await page.getByRole('button', { name: 'Remove contact' }).click();
  await expect(page.locator('fieldset')).toHaveCount(0);
  await example(page, 'async');
  await page.getByText('Run slow then fast').click();
  await expect(page.getByText('Ignored late result for Slow')).toBeVisible();
  await expect(page.locator('.nb-error')).toHaveCount(0);
  await page.getByText('Save', { exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByText('Save', { exact: true }).click();
  await expect(page.locator('output')).toHaveText('Saved');
  await page.getByText('Switch record').click();
  await expect(page.locator('input')).toHaveValue('West');
});

test('CRUD drawer, dialog, confirmation, search and table refresh', async ({ page }, info) => {
  await example(page, 'crud');
  const row = text => page.locator('tbody tr').filter({ hasText: text });
  const panel = page.locator('dialog[open]').first();
  const save = panel.getByText('Save station');
  await row('Alder').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(panel.getByLabel('Location')).toHaveValue('Hilltop');
  await panel.getByLabel('Station name').fill('Birch');
  await save.click();
  await expect(panel.locator('.nb-error')).toHaveText('Station name already exists.');
  await page.screenshot({ path: info.outputPath('drawer.png') });
  await panel.getByText('Cancel').click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await row('Birch').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(panel.getByLabel('Location')).toHaveValue('');
  await panel.getByLabel('Location').fill('Orchard');
  await save.click();
  await expect(row('Birch')).toContainText('Orchard');
  await page.getByText('Add station', { exact: true }).first().click();
  await expect(panel.getByLabel('Station name')).toHaveValue('');
  await page.screenshot({ animations: 'disabled', path: info.outputPath('dialog.png') });
  await panel.getByLabel('Station name').fill('Zebra');
  await save.click();
  await expect(row('Zebra')).toBeVisible();
  await page.getByPlaceholder('Find a station').fill('Zebra');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await row('Zebra').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByText('Delete', { exact: true }).click();
  await expect(row('Zebra')).toHaveCount(0);
});

for (const width of [360, 768, 1280, 1920]) {
  test('farm layout and recovery at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 840 });
    await example(page, 'agri');
    await page.evaluate(width => {
      document.documentElement.dataset.nbTheme = width === 1280 ? 'dark' : 'light';
      if (width === 768) {
        document.querySelector('.nb-card').dataset.nbTheme = 'dark';
        document.querySelector('form').dataset.nbDensity = 'compact';
      }
    }, width);
    await page.getByRole('switch').uncheck();
    await expect(page.locator('[name=interval]')).toBeHidden();
    await page.getByRole('switch').check();
    await expect(page.locator('[name=interval]')).toHaveValue('8');
    await page.fill('#name', '重名');
    await page.press('#name', 'Tab');
    await expect(page.locator('.nb-field .nb-error')).toContainText('已存在');
    await page.fill('#name', '保留');
    await page.getByText('保存档案').click();
    await expect(page.locator('.nb-field .nb-error')).toContainText('系统保留');
    await expect(page.locator('#name')).toBeFocused();
    await expect(page.locator('#name')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('farm-' + width + '.png'), fullPage: true });
    await page.getByText('重置').click();
    await expect(page.locator('#name')).toHaveValue('青禾农场');
    await page.getByText('新建农场').click();
    await expect(page.locator('#name')).toHaveValue('');
    await page.fill('#name', '新园');
    await page.fill('[name=area]', '4.5');
    await page.fill('[name=location]', '上海');
    await page.getByText('保存档案').click();
    await expect(page.locator('#records option:checked')).toHaveText('新园');
  });
}

test.describe('unenhanced', () => {
  test.use({ javaScriptEnabled: false });
  test('native form still validates and resets', async ({ page }) => {
    await example(page, 'basic');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#name')).toBeFocused();
    await page.fill('#name', 'Demo');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.locator('#name')).toHaveValue('');
  });
});
test('refresh drops removed fields and invalidates their pending checks', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    const api = createForm(host, { rules: { x: { trigger: 'change', validate: defer } } });
    edit('A', 'change');
    const old = field('x');
    old.remove();
    const extra = document.createElement('input');
    extra.name = 'new';
    host.prepend(extra);
    api.refreshFields();
    pending[0].resolve('old error');
    await new Promise(resolve => setTimeout(resolve));
    const result = [pending.length, pending[0].context.signal.aborted, api.isDirty(), api.getErrors(), api.getValues()];
    edit('edited', 'input', 'new');
    extra.focus();
    extra.blur();
    const state = api.getState();
    extra.remove();
    api.refreshFields();
    return [...result, state.dirty, state.touched, Object.isFrozen(state), api.isDirty(), api.getState().touched];
  })).toEqual([1,true,false,{},{ new: '' },true,true,true,false,false]);
});

test('stale callbacks and silent DOM changes cannot accept a new baseline', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    const api = createForm(host, { onSubmit: (v, c) => defer(v.x, v, c) });
    const tick = () => new Promise(resolve => setTimeout(resolve));
    const first = api.submit();
    await tick();
    api.load({ x: 'next' });
    pending[0].context.setErrors({ x: 'stale error' });
    pending[0].resolve();
    const second = api.submit();
    await tick();
    field('x').value = 'newer';
    pending[1].resolve();
    return [await first, await second, pending[0].context.signal.aborted, api.isDirty(), api.getErrors(),
      api.getState().submitted, api.getChangedValues()];
  })).toEqual([false,false,true,true,{},false,{ x: 'newer' }]);
});

test('all six examples reflow without page overflow or script errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const slug of ['basic','async','users','generator','crud','agri']) {
    await example(page, slug);
    for (const width of [360,768,1280,1920]) {
      await page.setViewportSize({ width, height: 820 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), slug + ' ' + width).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

test('keyboard failure reaches offscreen controls, disabled state stays visible', async ({ page, browserName }, info) => {
  await fixture(page, '<button>Save</button><input disabled value="Read only" name="skip" class="nb-input">' +
    '<div style="height:1200px"></div><label class="nb-field">Code<input required name="x" class="nb-input"></label>');
  if (browserName === 'chromium') await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.evaluate(() => { window.api = createForm(host, { onSubmit() {} }); });
  await page.focus('button');
  await page.keyboard.press('Enter');
  await expect(page.locator('[name=x]')).toBeFocused();
  await expect(page.locator('[name=x]')).toBeInViewport();
  await expect(page.locator('[name=skip]')).toBeDisabled();
  await expect(page.locator('.nb-error')).toBeVisible();
  await page.screenshot({ path: info.outputPath('focus.png') });
});

test('Repeat reads numeric native fields and validates static constraints through the parent', async ({ page }) => {
  await page.goto('/examples/minimal/');
  expect(await page.evaluate(async () => {
    const { createForm } = await import('/dist/components/form.js');
    const { createRepeat } = await import('/dist/components/repeat.js');
    document.body.innerHTML = '<form><div id="lines"></div></form>';
    const form = createForm('form');
    const repeat = createRepeat('#lines', { form, fields: [
      { name: 'qty', type: 'number', required: true, min: 1 },
      { name: 'note', disabled: true, defaultValue: 'internal' }
    ] });
    repeat.add();
    const invalid = await form.validate();
    repeat.load([{ qty: 2 }]);
    const result = [invalid, await form.validate(), repeat.getValues()];
    repeat.destroy();
    form.destroy();
    return result;
  })).toEqual([false, true, [{ qty: 2 }]]);
});

test('repeated controls round-trip enabled values without shifting disabled slots', async ({page})=>{
  await fixture(page,'<input name="row" disabled value="a"><input name="row" value="b">'+
    '<fieldset disabled><legend><input name="row" value="c"></legend><input name="row" value="d"></fieldset>'+
    '<input type="number" name="qty" value="8" disabled><input type="number" name="qty" value="0">'+
    '<input name="pair" value="yes"><input name="pair" type="checkbox" checked>'+
    '</form><input form="subject" name="row" value="e">');
  const result=await page.evaluate(async()=>{
    const api=createForm(host);
    const original=api.getValues();
    api.setValues(structuredClone(original));
    const same=[api.getValues(),api.isDirty()];
    api.setValues({row:['B','C','E'],qty:[9]});
    const changed=api.getChangedValues();
    const positions=()=>Array.from(document.getElementsByName('row'),n=>n.value);
    const patched=positions();
    api.load(original);
    const loaded=[positions(),api.getFormData().getAll('row'),api.isDirty()];
    api.setValue('row',['1','2','3','4','5']);
    const explicit=positions();
    api.reset();
    return [original,same,changed,patched,loaded,explicit,positions()];
  });
  const original={row:['b','c','e'],qty:[0],pair:['yes',true]};
  const positions=['a','b','c','d','e'];
  expect(result).toEqual([original,[original,false],{row:['B','C','E'],qty:[9]},
    ['a','B','C','d','E'],[positions,original.row,false],['1','2','3','4','5'],positions]);
});

test('choice groups round-trip duplicate values, disabled members and optgroups',async({page})=>{
  await fixture(page,'<input name="x" type="checkbox" value="a"><input name="x" type="checkbox" value="a" checked>'+
    '<input name="x" type="checkbox" value="b" disabled checked><input name="x" type="checkbox" value="b">'+
    '<input name="r" type="radio" value="a" checked><input name="r" type="radio" value="a" disabled>'+
    '<select name="s"><optgroup disabled><option value="a">disabled</option></optgroup><option selected value="a">A</option></select>'+
    '<select multiple name="m"><option selected disabled>hidden</option><option selected>a</option><option>a</option></select>');
  expect(await page.evaluate(()=>{
    const form=createForm(host);
    const record=form.getValues();
    form.setValues(record);
    const stable=[form.getValues(),form.isDirty(),field('m').options[0].selected];
    form.setValues({x:['b','a'],m:['a','a']});
    const changed=form.getValues();
    form.reset();
    return [stable,changed,form.getValues(),form.isDirty()];
  })).toEqual([[{x:['a'],r:'a',s:'a',m:['a']},false,true],
    {x:['a','b'],r:'a',s:'a',m:['a','a']},{x:['a'],r:'a',s:'a',m:['a']},false]);
});

test('changing field eligibility while a submit is pending prevents stale acceptance',async({page})=>{
  await fixture(page,'<input name="x" value="first"><input name="x" value="last">');
  expect(await page.evaluate(async()=>{
    const form=createForm(host,{onSubmit:defer});
    form.setValue('x',['edited','last']);
    const save=form.submit();
    while (!pending.length) await new Promise(r=>setTimeout(r,0));
    field('x').disabled=true;
    pending[0].resolve(true);
    return [await save,form.isDirty(),form.getValues(),host.hasAttribute('aria-busy')];
  })).toEqual([false,true,{x:['last']},false]);
});

test('silent changes to choice values and field membership invalidate pending submissions',async({page})=>{
  await fixture(page,'<input name="x" type="checkbox" checked value="a">'+
    '<input name="x" type="checkbox" value="b"><select name="s"><option selected>S</option></select>');
  expect(await page.evaluate(async()=>{
    const api=createForm(host,{onSubmit:defer});
    const results=[];
    for (const edit of [
      ()=>field('x').value='other',
      ()=>field('s').options[0].disabled=true,
      ()=>host.append(Object.assign(document.createElement('input'),{name:'x',value:'extra'}))
    ]) {
      const save=api.submit();
      while(!pending.length) await new Promise(resolve=>setTimeout(resolve,0));
      edit();
      pending.shift().resolve(true);
      results.push(await save);
    }
    return results;
  })).toEqual([false,false,false]);
});

test('a selected disabled placeholder and duplicate selections survive patch and reset',async({page})=>{
  await fixture(page,'<select name="hint"><option disabled selected value="placeholder">Choose</option><option value="">None</option></select>'+
    '<select name="tags" multiple><option>A</option><option selected>A</option><option selected>B</option></select>');
  expect(await page.evaluate(async()=>{
    const {raw}=await import('/dist/form/fields.js');
    const api=createForm(host);
    api.setValues(api.getValues());
    const original=[api.isDirty(),field('hint').selectedIndex,api.getFormData().has('hint'),raw(field('tags'))];
    api.setValue('tags',['B']);
    api.reset();
    return [original,Array.from(field('tags').options,o=>o.selected),api.isDirty()];
  })).toEqual([[false,0,false,['A','B']],[false,true,true],false]);
});

test('disabled radios survive record replay but explicit null clears the group', async ({ page }) => {
  await fixture(page, '<fieldset disabled><input type="radio" name="r" checked value="a">' +
    '<input type="radio" name="only" checked></fieldset></form><input type="radio" name="r" form="subject" value="a">');
  expect(await page.evaluate(() => {
    const api = createForm(host);
    const state = () => [field('r').checked, field('only').checked, api.isDirty(), api.getFormData().has('r')];
    const record = api.getValues();
    api.setValues(record);
    const patched = state();
    api.load(record);
    const loaded = state();
    api.setValues({ r: null });
    const explicit = state();
    api.reset();
    api.setValue('r', null);
    const cleared = state();
    api.clear();
    return [record, patched, loaded, explicit, cleared, state()];
  })).toEqual([{ r: null }, [true,true,false,false], [true,true,false,false],
    [false,true,true,false], [false,true,true,false], [false,false,false,false]]);
});

test('silent edits suppress stale completion, failure, rejection and error mapping', async ({ page }) => {
  await fixture(page);
  expect(await page.evaluate(async () => {
    const events = [];
    for (const name of ['submiterror', 'submitsuccess']) host.addEventListener('nb:' + name, () => events.push(name));
    const api = createForm(host, { onSubmit: (data, context) => defer(null, data, context) });
    const results = [];
    for (const result of [true, false, null]) {
      const save = api.submit();
      while (!pending.length) await new Promise(resolve => setTimeout(resolve, 0));
      const request = pending.shift();
      field('x').value += '!';
      request.context.setErrors({ x: 'obsolete' });
      if (result === null) request.reject(Error('old'));
      else request.resolve(result);
      results.push([await save, api.getErrors(), api.getFormErrors(), api.isDirty(), api.isSubmitting(),
        host.hasAttribute('aria-busy'), host.querySelector('button').disabled]);
    }
    return [events, results];
  })).toEqual([[], Array(3).fill([false, {}, [], true, false, false, false])]);
});

test('silent edits suppress stale submit validation errors', async ({ page }) => {
  await fixture(page, '<input name="x"><input id="other"><button>Submit</button>');
  expect(await page.evaluate(async () => {
    let invalid = 0;
    const other = document.querySelector('#other');
    other.addEventListener('invalid', () => invalid++);
    const api = createForm(host, { rules: { x: [{ validate: defer }] } });
    const result = api.submit();
    while (!pending.length) await new Promise(resolve => setTimeout(resolve, 0));
    field('x').value = 'new';
    other.required = true;
    pending.shift().reject(Error('old'));
    return [await result, api.getErrors(), api.isValidating(), api.isSubmitting(), invalid];
  })).toEqual([false, {}, false, false, 0]);
});
