import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });
const example = (page, name) => page.goto('/examples/advanced/' + name + '/');
async function setup(page, html = '<select name="x" id="x"></select>') {
  await page.goto('/examples/minimal/');
  await page.setContent('<link rel="stylesheet" href="/dist/netbaui.min.css"><body class="nb-body"><form id="subject" class="nb-form">' +
    html + '</form><button id="outside">Outside</button></body>');
  await page.evaluate(async () => {
    for (const module of ['selection','hierarchy','calendar','files','form']) {
      Object.assign(window, await import('/dist/netbaui-' + module + '.min.js'));
    }
    window.tasks = [];
    window.defer = (query, context) => new Promise((resolve, reject) => {
      tasks.push({ query, context, resolve, reject });
    });
    window.tick = () => new Promise(resolve => setTimeout(resolve));
    window.native = () => Array.from(new FormData(document.querySelector('form')).entries());
  });
}

test('single select, keyboard, disabled groups, safe labels and cleanup', async ({ page }) => {
  await setup(page, '<label for="x">Farm</label><select class="nb-select" name="x" id="x" required></select>');
  await page.evaluate(() => {
    window.changed = 0;
    x.addEventListener('change', () => changed++);
    window.api = createSelect(x, { clearable:true, options:[
      { label:'Unavailable', disabled:true, options:[{ value: 1, label:'Locked' }] },
      { value:0, label:'<b>Zero</b>' }, { value:'0', label:'Duplicate' },
      { value:'9007199254740993', label:'Large' }
    ] });
  });
  const combo = page.getByRole('combobox', { name:'Farm' });
  await combo.press('ArrowDown');
  await expect(page.getByRole('option')).toHaveCount(3);
  await expect(page.locator('.nb-option b')).toHaveCount(0);
  await combo.press('Enter');
  expect(await page.evaluate(() => [api.getValue(), native(), changed])).toEqual([0,[['x','0']],1]);
  await combo.click();
  await combo.press('End');
  await combo.press('Enter');
  expect(await page.evaluate(() => api.getValue())).toBe('9007199254740993');
  await combo.click();
  await combo.press('Escape');
  await expect(combo).toBeFocused();
  await combo.click();
  await page.mouse.click(950, 750);
  await expect(combo).toHaveAttribute('aria-expanded','false');
  await page.getByRole('button', { name:'Clear selection' }).click();
  expect(await page.evaluate(() => {
    const result = [api.getValue(), changed, native(), createSelect(x) === api];
    api.destroy(); api.destroy();
    return [...result, x.className, x.hasAttribute('aria-hidden'), x.required];
  })).toEqual([null,3,[] ,true,'nb-select',false,true]);
});

test('multiple values, max selections, keyboard removal and refreshed options', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    window.api = createSelect(x, { multiple:true, searchable:true, clearable:true, maxSelections:3,
      options:[{ value:'a', label:'Fixed', disabled:true },{ value:'b', label:'Bee' },{ value:'c', label:'Sea' },{ value:'d', label:'Dee' }],
      value:['a','b','b'] });
  });
  const combo = page.getByRole('combobox');
  await combo.click();
  await page.getByRole('option', { name:'Sea' }).click();
  await expect(page.getByRole('option', { name:'Dee' })).toHaveAttribute('aria-disabled','true');
  expect(await page.evaluate(() => [api.getValue(), native()])).toEqual([['a','b','c'],[['x','b'],['x','c']]]);
  await combo.press('Backspace');
  await page.getByRole('button', { name:'Remove Bee' }).click();
  await expect(page.getByRole('button', { name:'Remove Fixed' })).toBeDisabled();
  expect(await page.evaluate(() => {
    api.setValue(['a','b']);
    api.update({ options:[{ value:'c', label:'New' }] });
    return api.getValue();
  })).toEqual(['a','b']);
  await page.getByRole('button', { name:'Clear selection' }).click();
  expect(await page.evaluate(() => api.getValue())).toEqual(['a']);
});

test('remote search, out-of-order responses, pagination, retry, resolution and context isolation', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    window.api = createSelect(x, { value:'9', dataSource:defer, resolveValues:defer, pageSize:2, debounce:0, minLength:1 });
    tasks[0].resolve([{ value:'9', label:'Nine' }]);
  });
  const input = page.getByRole('combobox');
  await expect(input).toHaveValue('Nine');
  await input.click();
  await input.press('a');
  await input.press('b');
  await page.evaluate(async () => {
    tasks[2].resolve({ options:[{ value:'b' },{ value:'c' }], total:4 });
    await tick();
    tasks[1].reject(Error('obsolete'));
  });
  await expect(page.getByRole('option')).toHaveCount(2);
  expect(await page.evaluate(() => [tasks[1].context.signal.aborted, native()])).toEqual([true,[['x','9']]]);
  await page.evaluate(() => { api.loadMore(); api.loadMore(); });
  expect(await page.evaluate(() => tasks.length)).toBe(4);
  await page.evaluate(() => tasks[3].resolve({ options:[{ value:'c' },{ value:'d' }], total:6 }));
  await expect(page.getByRole('option')).toHaveCount(3);
  await page.evaluate(() => { api.loadMore(); });
  await input.press('c');
  await page.evaluate(() => {
    tasks[5].reject(Error('retry'));
    tasks[4].resolve({ options:[{ value:'old' }] });
  });
  await page.getByRole('button', { name:'Retry' }).click();
  await page.evaluate(() => tasks[6].resolve({ options:[{ value:'new' }], total:1 }));
  await expect(page.getByRole('option')).toHaveText('new');
  await input.press('d');
  expect(await page.evaluate(async () => {
    api.update({ context:'B' });
    tasks[7].resolve({ options:[{ value:'old' }] });
    await tick();
    return [api.getValue(), native(), tasks[7].context.signal.aborted];
  })).toEqual([null,[],true]);
  await input.focus();
  await input.press('e');
  expect(await page.evaluate(() => { api.destroy(); return tasks.at(-1).context.signal.aborted; })).toBe(true);
});

test('autocomplete preserves arbitrary text, IME and debounced suggestions', async ({ page }) => {
  await setup(page,'<input id="x" name="x" autocomplete="address-level2">');
  await page.evaluate(() => {
    window.api = createAutoComplete(x, { minLength:2, dataSource:defer, debounce:25 });
    x.dispatchEvent(new CompositionEvent('compositionstart'));
    x.value = '北京';
    x.dispatchEvent(new Event('input'));
  });
  await page.waitForTimeout(45);
  expect(await page.evaluate(() => tasks.length)).toBe(0);
  await page.evaluate(() => x.dispatchEvent(new CompositionEvent('compositionend')));
  await expect.poll(() => page.evaluate(() => tasks.length)).toBe(1);
  await page.evaluate(() => tasks[0].resolve({ options:[{ value:'b', label:'北京市' }] }));
  await page.press('#x','ArrowDown');
  await page.press('#x','Enter');
  await expect(page.locator('#x')).toHaveValue('北京市');
  await page.fill('#x','My own location');
  await page.press('#x','Escape');
  expect(await page.evaluate(() => [api.getValue(), native(), x.getAttribute('autocomplete')])).toEqual(['My own location',[['x','My own location']],'address-level2']);
});

test('tree identity, deep construction, independent keyboard selection and cascade', async ({ page }) => {
  await setup(page,'<div id="x">Original</div>');
  expect(await page.evaluate(() => {
    const cycle = { id:0 };
    cycle.children = [cycle];
    let rejected = 0;
    for (const nodes of [[cycle],[{ id:0 },{ id:'0' }]]) {
      try { createTree(x, { nodes }); } catch { rejected++; }
    }
    let deep = { id:10000 };
    for (let i = 9999; i >= 0; i--) deep = { id:i, children:[deep] };
    const tree = createTree(x, { nodes:[deep] });
    const size = x.childElementCount;
    tree.destroy();
    window.nodes = [{ id:'root', children:[{ id:0 },{ id:'B' },{ id:'D', disabled:true }] }];
    window.api = createTree(x, { nodes, checkable:true });
    return [rejected,size];
  })).toEqual([2,1]);
  await page.getByRole('treeitem').focus();
  for (const key of ['ArrowRight','ArrowDown','End','Home','ArrowDown']) await page.keyboard.press(key);
  expect(await page.evaluate(() => api.getValues())).toEqual([]);
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => api.getValues())).toEqual([0,'root']);
  await page.evaluate(() => {
    api.destroy();
    window.api = createTree(x, { nodes, checkable:true, strategy:'cascade', expanded:['root'] });
    api.setValue([0]);
  });
  await expect(page.getByRole('treeitem').first()).toHaveAttribute('aria-checked','mixed');
  await page.getByRole('treeitem').first().press('Space');
  expect(await page.evaluate(() => api.getValues().sort())).toEqual([0,'B','root']);
  await page.evaluate(() => api.collapse('root'));
  await expect(page.getByRole('treeitem')).toHaveCount(1);
  await page.evaluate(() => api.search('B'));
  await expect(page.getByRole('treeitem')).toHaveCount(2);
  await page.evaluate(() => api.destroy());
  await expect(page.locator('#x')).toHaveText('Original');
});

test('lazy nodes coalesce, cancel, retry and isolate datasets', async ({ page }) => {
  await setup(page,'<div id="x"></div>');
  expect(await page.evaluate(async () => {
    window.api = createTree(x, { nodes:[{ id:'A' },{ id:'B' }], loadChildren:defer });
    api.expand('A'); api.expand('A'); api.expand('B');
    api.collapse('A');
    tasks[0].resolve([{ id:'old' }]);
    tasks[1].reject(Error('failure'));
    await tick();
    return [tasks.length, tasks[0].context.signal.aborted, api.getPath('old')];
  })).toEqual([2,true,[]]);
  await page.getByText('Retry').click();
  await page.evaluate(() => tasks[2].resolve([{ id:'new', leaf:true }]));
  await expect(page.getByText('new')).toBeVisible();
  expect(await page.evaluate(async () => {
    api.refresh('B');
    api.update({ context:2, nodes:[{ id:'C' }] });
    tasks[3].resolve([{ id:'obsolete' }]);
    await tick();
    api.expand('C');
    api.destroy();
    return [tasks[3].context.signal.aborted,tasks[4].context.signal.aborted,x.childElementCount];
  })).toEqual([true,true,0]);
});

test('tree selection paths and cascader ancestor invalidation', async ({ page }) => {
  await setup(page,'<select name="x" id="x"></select><select name="y" id="y"></select>');
  await page.evaluate(() => {
    const nodes = [{ id:0, label:'Zero', children:[{ id:'a', label:'Alpha', leaf:true }] },{ id:'lazy' }];
    window.api = createTreeSelect(x, { nodes, value:'a', leafOnly:true, loadChildren:defer });
    window.cascade = createCascader(y, { options:nodes, loadChildren:defer, value:[0,'a'] });
  });
  await expect(page.locator('.nb-tree-select button').first()).toBeVisible();
  expect(await page.evaluate(() => [api.getValue(), cascade.getValue(), native()])).toEqual(['a',[0,'a'],[['x','a'],['y','0'],['y','a']]]);
  await page.evaluate(() => api.setValue(0));
  expect(await page.evaluate(() => api.getValue())).toBeNull();
  const first = page.locator('.nb-cascader select').first();
  await first.selectOption('lazy');
  await first.selectOption('0');
  expect(await page.evaluate(async () => {
    tasks[0].resolve([{ id:'old' }]);
    await tick();
    return [tasks[0].context.signal.aborted, cascade.getValue(), native()];
  })).toEqual([true,[],[]]);
  await page.locator('.nb-cascader select').last().selectOption('a');
  expect(await page.evaluate(() => cascade.getValue())).toEqual([0,'a']);
});
for (const timezoneId of ['UTC','Asia/Shanghai','America/New_York']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });
    test('calendar and local date-time boundaries', async ({ page }) => {
      await setup(page, '<input id="x" type="date" name="day"><input id="t" type="time"><input id="dt" type="datetime-local" name="dt">');
      expect(await page.evaluate(() => {
        window.api = createDatePicker(x, { value:'2024-02-29', min:'2024-01-01', max:'2026-12-31',
          disabledDate: value => value === '2024-03-01', locale:'en-US' });
        const time = createTimePicker(t, { min:'08:00', max:'18:00', step:900 });
        const local = createDateTimePicker(dt, { seconds:true });
        return [api.setValue('2023-12-31'), api.setValue('2027-01-01'), api.setValue('2025-02-29'),
          api.setValue('2024-03-01'), api.getValue(), time.setValue('08:14'), time.setValue('08:15'), time.getValue(),
          local.setValue('2026-03-08T02:30:12'), local.getValue(), local.setValue('2026-11-01T01:30:22'), native()];
      })).toEqual([false,false,false,false,'2024-02-29',false,true,'08:15',true,'2026-03-08T02:30:12',true,
        [['day','2024-02-29'],['dt','2026-11-01T01:30:22']]]);
      await page.getByText('Calendar', { exact:true }).click();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(page.locator('#x')).toHaveValue('2024-02-29');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(page.locator('#x')).toHaveValue('2024-03-02');
      await page.getByText('Calendar', { exact:true }).click();
      await page.keyboard.press('Shift+PageDown');
      await expect(page.locator('.nb-calendar-nav')).toContainText('2025');
      await page.keyboard.press('Escape');
      await expect(page.getByText('Calendar', { exact:true })).toBeFocused();
    });
  });
}

test('range draft, inclusive shortcuts, cancel and native serialization', async ({ page }) => {
  await setup(page, '<input type="date" name="start" id="x"><input name="end" type="date" id="y">');
  expect(await page.evaluate(() => {
    window.api = createDateRangePicker(x, { end:y, today:'2026-03-10', maxDays:7, firstDay:0 });
    return [api.setValue({ start:'2026-03-02' }),api.setValue({ start:'2026-03-02', end:'2026-03-01' }),
      api.setValue({ start:'2026-03-01', end:'2026-03-12' }), api.setValue({ start:'2026-03-01', end:'2026-03-01' })];
  })).toEqual([false,false,false,true]);
  await page.getByText('Calendar', { exact:true }).click();
  await page.getByText('Last 7 days').click();
  await page.getByText('Cancel').click();
  await expect(page.locator('#x')).toHaveValue('2026-03-01');
  await page.getByText('Calendar', { exact:true }).click();
  await page.locator('[data-day="2026-03-05"]').click();
  await expect(page.getByText('Confirm')).toBeDisabled();
  await page.getByText('Last 7 days').click();
  await page.getByText('Confirm').click();
  expect(await page.evaluate(() => native())).toEqual([['start','2026-03-04'],['end','2026-03-10']]);
});

test('file limits, picker, drop, duplicate names and native files', async ({ page }) => {
  await setup(page,'<input id="x" type="file" name="files">');
  await page.evaluate(() => { window.api = createUpload(x, { multiple:true, maxFiles:3, maxSize:3, accept:['.txt'] }); });
  await page.setInputFiles('#x', { name:'demo.txt', mimeType:'text/plain', buffer:Buffer.from('') });
  expect(await page.evaluate(() => {
    const transfer = new DataTransfer();
    for (const file of [new File(['abcd'],'bad.txt'), new File(['a'],'wrong.jpg'), new File(['1'],'demo.txt'),
      new File(['22'],'demo.txt'), new File(['333'],'last.txt')]) transfer.items.add(file);
    document.querySelector('.nb-drop').dispatchEvent(new DragEvent('drop', { dataTransfer:transfer, bubbles:true }));
    const rows = api.getFiles();
    const sizes = new FormData(subject).getAll('files').map(file => file.size);
    api.remove(rows[1].id);
    return [sizes, new Set(rows.map(item => item.id)).size, x.files.length, api.start(), api.getResults()];
  })).toEqual([[0,1,2],3,2,false,[]]);
  await expect(page.getByRole('status')).toContainText('File count limit');
  await expect(page.getByRole('status')).toContainText('File too large');
  await expect(page.getByRole('status')).toContainText('Unsupported file type');
});

test('bounded upload slots, retry, invalid and late progress, stale completion, context reset', async ({ page }) => {
  await setup(page,'<input id="x" type="file" multiple>');
  expect(await page.evaluate(async () => {
    const api = createUpload(x, { upload:defer, concurrency:2 });
    api.add(['a','b','c','d'].map(name => new File([name], name)));
    const [a,b] = api.getFiles();
    const evidence = [tasks.length];
    api.start(); api.start();
    const progress = tasks[0].context.onProgress;
    evidence.push(tasks.length,progress(-1),progress(101),progress(NaN),progress(35),api.getFiles()[0].progress);
    api.cancel(a.id);
    evidence.push(tasks[0].context.signal.aborted, progress(99),tasks.length,api.retry(a.id));
    tasks[1].reject(Error('failed'));
    await tick();
    evidence.push(tasks[2].query.name,api.retry(b.id));
    tasks[0].resolve('stale');
    await tick();
    evidence.push(tasks[3].query.name,api.getResults());
    tasks[2].resolve('third');
    tasks[3].resolve('fourth');
    await tick();
    evidence.push(tasks[4].query.name);
    tasks[4].resolve('second');
    await tick();
    evidence.push(api.getResults());
    api.retry(a.id);
    api.update({ context:2 });
    tasks[5].resolve('old');
    await tick();
    evidence.push(api.getResults(), tasks[5].context.signal.aborted);
    api.add([new File(['demo'],'final')]);
    api.start();
    api.destroy();
    return [...evidence,tasks[6].context.signal.aborted,document.querySelectorAll('.nb-upload').length];
  })).toEqual([0,2,false,false,false,true,35,true,false,2,false,'c',true,'d',[],'b',['second','third','fourth'],[],true,true,0]);
});

test('local gallery releases URLs on replacement, removal and teardown', async ({ page }) => {
  await setup(page, '<input type="file" id="x">');
  await page.evaluate(async () => {
    const { landscape } = await import('/examples/advanced/image.js');
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.urls = new Set();
    URL.createObjectURL = file => { const url = create(file); urls.add(url); return url; };
    URL.revokeObjectURL = url => { urls.delete(url); revoke(url); };
    window.files = [landscape('One','#ccc'),landscape('Two','#997')];
    window.api = createImageUpload(x);
    api.add([files[0]]);
    api.add([files[1]]);
    window.gallery = createImagePreview('#outside', { images:files });
  });
  expect(await page.evaluate(() => [urls.size,api.getFiles().length])).toEqual([1,1]);
  await page.getByRole('button', { name:'Preview Two' }).click();
  await expect(page.locator('dialog img')).toHaveAttribute('alt','Two');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name:'Preview Two' })).toBeFocused();
  await page.getByRole('button', { name:'Remove Two' }).click();
  await page.click('#outside');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('dialog[open] img')).toHaveAttribute('alt','Two');
  expect(await page.evaluate(() => {
    const size = urls.size;
    gallery.update({ images:[] });
    api.destroy(); gallery.destroy();
    return [size,urls.size,document.querySelectorAll('dialog').length];
  })).toEqual([1,0,0]);
});

test('Form owns typed selections, native ranges, dirty tracking, disabled conditions and pending uploads', async ({ page }) => {
  await setup(page, '<div class="nb-field"><select id="x" name="farm" required></select></div>' +
    '<select id="tags" name="tags" multiple></select><input id="start" name="start" type="date">' +
    '<input id="end" name="end" type="date"><input type="checkbox" name="hide">' +
    '<input id="photo" name="photo" type="file"><button id="save">Save</button>');
  await page.evaluate(() => {
    const options = [{ value:0, label:'Zero' },{ value:2, label:'Two' }];
    window.controls = {
      farm:createSelect(x, { options, searchable:true }), tags:createSelect(tags, { options }),
      start:createDateRangePicker(start, { end }),
      photo:createUpload(photo, { upload:defer, blockPending:true })
    };
    window.saved = [];
    window.formApi = createForm(subject, {
      controls, conditions:{ farm:{ visible:values => !values.hide } },
      onSubmit(values, context) { saved.push([values.photo instanceof File, context.formData.get('farm'), controls.photo.getResults()]); }
    });
  });
  await page.click('#save');
  await expect(page.locator('.nb-combobox input').first()).toBeFocused();
  await expect(page.locator('.nb-combobox input').first()).toHaveAttribute('aria-invalid','true');
  expect(await page.evaluate(() => {
    formApi.load({ farm:0, tags:[0,2], start:'2026-03-01', end:'2026-03-08' });
    const initial = formApi.getValues();
    formApi.setValues({ farm:2, tags:[2] });
    const patch = formApi.getChangedValues();
    formApi.reset();
    return [initial.farm,initial.tags,patch,controls.farm.getValue(),formApi.isDirty(),
      new FormData(subject).getAll('tags'),controls.start.getValue()];
  })).toEqual([0,[0,2],{ farm:2,tags:[2] },0,false,['0','2'],{ start:'2026-03-01',end:'2026-03-08' }]);
  await page.check('[name=hide]');
  expect(await page.evaluate(() => [Object.hasOwn(formApi.getValues(),'farm'),formApi.getFormData().has('farm')])).toEqual([false,false]);
  await page.uncheck('[name=hide]');
  expect(await page.evaluate(async () => {
    controls.photo.add([new File(['data'],'demo.txt')]);
    controls.photo.start();
    const first = await formApi.submit();
    tasks[0].resolve({ ref:42 });
    await tick();
    const success = await formApi.submit();
    formApi.load({ farm:2 });
    const clean = [controls.tags.getValue(), controls.start.getValue(), controls.photo.getResults()];
    formApi.clear();
    const empty = controls.farm.getValue();
    formApi.destroy();
    return [first,success,saved,clean,empty,document.querySelectorAll('.nb-combobox,.nb-upload,.nb-calendar').length];
  })).toEqual([false,true,[[true,'0',[{ ref:42 }]]],[[],null,[]],null,0]);
});
test('1000 advanced lifecycle cycles bound resources and invalidate pending controllers', async ({ page }) => {
  test.setTimeout(60000);
  await setup(page,'<select id="x"></select><div id="tree"></div><input type="date" id="date"><input type="file" id="image">');
  expect(await page.evaluate(async () => {
    const initial = document.querySelectorAll('*').length;
    const listeners = new Set(), timers = new Set(), observers = new Set(), urls = new Set();
    const listen = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, fn, options) {
      if (options?.signal) {
        const key = {};
        listeners.add(key);
        listen.call(options.signal,'abort',() => listeners.delete(key),{ once:true });
      }
      listen.call(this,type,fn,options);
    };
    const start = window.setTimeout, stop = window.clearTimeout;
    window.setTimeout = (...args) => { const id = start(...args); timers.add(id); return id; };
    window.clearTimeout = id => { timers.delete(id); stop(id); };
    for (const type of ['MutationObserver','IntersectionObserver','ResizeObserver']) {
      window[type] = class extends window[type] {
        observe(...args) { observers.add(this); super.observe(...args); }
        disconnect() { observers.delete(this); super.disconnect(); }
      };
    }
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = value => { const url = create(value); urls.add(url); return url; };
    URL.revokeObjectURL = url => { urls.delete(url); revoke(url); };
    for (let i = 0; i < 250; i++) {
      const select = createSelect(x, { dataSource:defer, debounce:100 });
      if (i % 5 === 0) {
        select.open();
        select.target.value = 'abc';
        select.target.dispatchEvent(new Event('input'));
      }
      const hierarchy = createTree(tree, { nodes:[{ id:0 }], loadChildren:defer });
      hierarchy.expand(0);
      const calendar = createDatePicker(date);
      if (i % 10 === 0) calendar.open();
      const upload = createImageUpload(image, { upload:defer, autoUpload:true });
      upload.add([new File(['invalid'],'demo.png',{ type:'image/png' })]);
      for (const api of [upload,calendar,hierarchy,select]) { api.destroy(); api.destroy(); }
    }
    for (const task of tasks) task.reject(Error('late'));
    await new Promise(resolve => start(resolve));
    return [listeners.size,timers.size,observers.size,urls.size,tasks.length,tasks.every(job => job.context.signal.aborted),
      document.querySelectorAll('*').length - initial];
  })).toEqual([0,0,0,0,550,true,0]);
});

test('nested popovers dismiss before their parent dialog or drawer', async ({ page }, info) => {
  await setup(page,'<dialog class="nb-dialog" id="d" aria-label="Editor"><select id="x" aria-label="Select"></select></dialog>' +
    '<dialog class="nb-drawer" id="dr" aria-label="Dates"><input id="y" type="date"></dialog>');
  await page.evaluate(async () => {
    const { dialog, drawer } = await import('/dist/netbaui-core.js');
    window.dlg = dialog.init(d);
    window.slide = drawer.init(dr);
    createSelect(x,{ options:[{ value:0,label:'Zero' }] });
    createDatePicker(y);
    dlg.open();
  });
  await page.getByRole('combobox').click();
  await expect(page.getByRole('option')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#d')).toBeVisible();
  await page.evaluate(() => { dlg.close(); slide.open(); });
  await page.getByText('Calendar', { exact:true }).click();
  await expect(page.locator('.nb-calendar')).toBeVisible();
  await page.screenshot({ path:info.outputPath('nested.png'), animations:'disabled' });
  await page.keyboard.press('Escape');
  await expect(page.locator('#dr')).toBeVisible();
});

test('Agri switching, create and save, permission summary, simulated file retry and gallery', async ({ page }) => {
  await example(page,'agri');
  await expect(page.locator('[name=device]')).toHaveValue('北区土壤监测站');
  await page.selectOption('#records','1');
  await expect(page.locator('#installed')).toHaveValue('');
  await page.fill('[name=device]','改名');
  await page.getByText('重置').click();
  await expect(page.locator('[name=device]')).toHaveValue('南区灌溉泵');
  await page.getByText('新建设备').click();
  await page.getByText('保存设备').click();
  await expect(page.locator('[name=device]')).toBeFocused();
  await page.fill('[name=device]', '新泵');
  await page.getByRole('combobox', { name:'所属农场' }).click();
  await page.getByRole('option', { name:'Blue Ridge' }).click();
  await page.locator('.nb-tree-select button').first().click();
  await page.getByRole('treeitem', { name:'北区' }).click();
  await page.getByRole('treeitem', { name:'一号田' }).click();
  await page.locator('.nb-cascader select').first().selectOption('pump');
  await page.locator('.nb-cascader select').last().selectOption('water');
  await page.getByText('保存设备').click();
  await expect(page.locator('output')).toHaveText('已保存');
  await example(page,'console');
  await page.getByRole('treeitem',{ name:'Reports' }).click();
  await expect(page.locator('output')).toContainText('Reports');
  await expect(page.locator('output')).not.toContainText('Read');
  await example(page,'files');
  await page.getByText('Add sample documents').click();
  await page.getByText('Start upload').first().click();
  await page.getByRole('button',{ name:'Retry Survey.txt' }).click();
  await expect(page.locator('.nb-file').first()).toContainText('success');
  await page.getByText('Preview gallery').click();
  await expect(page.locator('dialog[open] img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Preview gallery')).toBeFocused();
});

for (const width of [360,768,1280,1920]) {
  test('advanced examples at ' + width, async ({ page }, info) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize({ width, height:820 });
    for (const name of ['select','tree','calendar','files','agri','console']) {
      await example(page,name);
      await page.evaluate(width => {
        if (width === 768) document.querySelector('.nb-card').dataset.nbDensity = 'compact';
        document.querySelector('.nb-card').dataset.nbTheme = width === 768 || width === 1280 ? 'dark' : 'light';
      },width);
      let overlay;
      if (name === 'select') {
        const input = page.getByRole('combobox',{ name:'Monitoring tags' });
        await input.click();
        await page.getByRole('option',{ name:/Long-term/ }).click();
        overlay = page.locator('.nb-choice-panel:visible');
        await expect.poll(async () => {
          const expected = await input.evaluate(node => getComputedStyle(node).backgroundColor);
          return overlay.evaluate((node, color) => getComputedStyle(node).backgroundColor === color, expected);
        }).toBe(true);
      } else if (name === 'tree') {
        await page.getByRole('treeitem',{ name:'Pump control' }).last().click();
        await expect(page.locator('#cascade [aria-checked=mixed]')).toHaveCount(2);
      } else if (name === 'calendar') {
        await page.getByText('Choose range').click();
        await page.getByText('Last 7 days').click();
        overlay = page.locator('.nb-calendar:visible');
      } else if (name === 'files') {
        await page.getByText('Add sample images').click();
        await page.setInputFiles('#docs', { name:'extremely-long-'.repeat(8) + '.txt', mimeType:'text/plain', buffer:Buffer.from('a') });
      }
      if (overlay) {
        await expect(overlay).toBeVisible();
        await expect.poll(() => overlay.evaluate(node => {
          const box = node.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
        })).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),name).toBe(true);
      await page.screenshot({ path:info.outputPath(name + '.png'), animations:'disabled', fullPage:!overlay });
      if (name === 'files') {
        await page.getByText('Preview gallery').click();
        await expect(page.locator('dialog[open] img')).toBeVisible();
        await page.screenshot({ path:info.outputPath('preview.png'), animations:'disabled' });
      }
    }
    expect(errors).toEqual([]);
  });
}

test.describe('CSS fallback', () => {
  test.use({ javaScriptEnabled:false });
  test('unenhanced select and date controls stay usable', async ({ page }) => {
    await example(page,'select');
    await page.selectOption('#group','Lab');
    await expect(page.locator('#group')).toHaveValue('Lab');
    await example(page,'calendar');
    await expect(page.locator('#date')).toBeVisible();
  });
});
test('lazy path restoration, stale label resolution and explicit tree context replacement', async ({ page }) => {
  await setup(page, '<select name="path" id="x"></select><select id="y" name="team"></select>');
  expect(await page.evaluate(async () => {
    const api = createCascader(x,{ options:[{ id:0 }], loadChildren:defer });
    const loading = api.setValue([0,'last']);
    tasks[0].resolve([{ id:'last', leaf:true }]);
    const result = [await loading, api.getValue(), native()];
    api.update({ options:[{ id:'new' }], value:['new','other'] });
    api.clear();
    tasks[1].resolve([{ id:'other', leaf:true }]);
    await tick();
    result.push(tasks[1].context.signal.aborted, api.getValue());
    const team = createTreeSelect(y, { nodes:[], resolvePath:defer, value:'outside' });
    team.update({ context:2, nodes:[{ id:'inside' }], value:'inside' });
    tasks[2].resolve([{ id:'outside',label:'OLD TEAM' }]);
    await tick();
    return [...result, tasks[2].context.signal.aborted, team.getValue(), document.body.textContent.includes('OLD TEAM')];
  })).toEqual([true,[0,'last'],[['path','0'],['path','last']],true,[],true,'inside',false]);
});

test('existing images and invalid thumbnails stay separate from upload results', async ({ page }) => {
  await setup(page,'<input id="x" name="images" type="file">');
  await page.evaluate(async () => {
    const { landscape } = await import('/examples/advanced/image.js');
    window.source = URL.createObjectURL(landscape('demo','#065'));
    window.api = createImageUpload(x, { images:[{ src:source, alt:'Prior' }] });
    window.editor = createForm(subject, { controls:{ images:api } });
  });
  await expect(page.getByRole('button',{ name:'Preview Prior' })).toBeVisible();
  expect(await page.evaluate(() => [api.getResults(),editor.getValue('images')])).toEqual([[],null]);
  await page.evaluate(() => editor.load({ images:[{ src:source, alt:'New' }] }));
  await expect(page.getByRole('button',{ name:'Preview Prior' })).toHaveCount(0);
  await page.evaluate(() => editor.reset());
  await expect(page.getByRole('button',{ name:'Preview New' })).toBeVisible();
  await page.evaluate(() => {
    editor.load({});
    api.add([new File(['invalid'],'demo.jpg',{ type:'image/jpeg' })]);
  });
  await expect(page.getByText('Preview unavailable')).toBeVisible();
  await page.evaluate(() => { editor.destroy(); URL.revokeObjectURL(source); });
});

test('read-only times, native validity, callbacks and disabled calendar bounds', async ({ page }) => {
  await setup(page,'<input type="date" id="x" name="day"><input type="time" id="y" readonly value="12:00">');
  expect(await page.evaluate(() => {
    const day = createDatePicker(x, { disabledDate: day => day === '2026-06-18' });
    const time = createTimePicker(y);
    x.value = '2026-06-18';
    x.dispatchEvent(new Event('change'));
    const invalid = x.validity.customError;
    day.clear();
    time.setDisabled(true);
    const result = [invalid,x.validity.valid, y.disabled, time.getValue()];
    x.setCustomValidity('Application message');
    day.destroy(); time.destroy();
    return [...result,x.validationMessage,y.disabled,y.readOnly];
  })).toEqual([true,true,true,'12:00','Application message',false,true]);
});
test('standalone required select feedback follows the visible control', async ({ page }) => {
  await setup(page,'<select name="x" id="x" required></select><button>Submit</button>');
  await page.evaluate(() => { window.api = createSelect(x,{ options:[{ value:0,label:'Zero' }] }); });
  await page.getByRole('button',{ name:'Submit' }).click();
  const combo = page.getByRole('combobox');
  await expect(combo).toBeFocused();
  await expect(combo).toHaveAttribute('aria-invalid','true');
  await expect(page.locator('.nb-error')).toBeVisible();
  await combo.press('Space');
  await combo.press('ArrowDown');
  await combo.press('Enter');
  await expect(page.locator('.nb-error')).toHaveCount(0);
  await expect(combo).toHaveValue('Zero');
});

test('async form population accepts the resolved path without absorbing edits elsewhere', async ({ page }) => {
  await setup(page,'<select name="path" id="x"></select><input name="note">');
  expect(await page.evaluate(async () => {
    const path = createCascader(x,{ options:[{ id:'a' }], loadChildren:defer });
    const api = createForm(subject,{ controls:{ path } });
    const loading = api.load({ path:['a','b'], note:'original' });
    api.setValue('note','edited');
    tasks[0].resolve([{ id:'b', leaf:true }]);
    await loading;
    const changes = api.getChangedValues();
    api.reset();
    return [changes, api.getValues(), api.isDirty()];
  })).toEqual([{ note:'edited' },{ path:['a','b'], note:'original' },false]);
});

test('lazy form patches update conditions, dependencies and dirty state without accepting edits', async ({ page }) => {
  await setup(page, '<select name="path" id="x"></select><input name="note"><input name="area" id="area">');
  expect(await page.evaluate(async () => {
    const path = createCascader(x, { options: [{ id: 'a' }], loadChildren: defer });
    const events = [], checked = [];
    const api = createForm(subject, {
      controls: { path }, conditions: { area: { visible: v => v.path.at(-1) === 'b' } },
      rules: { area: { dependencies: ['path'], validate(value, values) {
        checked.push(values.path.join('/'));
        return true;
      } } }
    });
    subject.addEventListener('nb:dirtychange', e => events.push(e.detail.dirty));
    const pending = api.setValue('path', ['a', 'b']);
    tasks[0].resolve([{ id: 'b', leaf: true }]);
    await pending;
    const after = [api.getChangedValues(), area.hidden, area.disabled, api.isDirty(), native()];
    api.reset();
    return [after, events, checked, api.getValues(), area.hidden];
  })).toEqual([[{ path: ['a', 'b'] }, false, false, true,
    [['path','a'], ['path','b'], ['note',''], ['area','']]], [true, false], ['a/b'], { path: [], note: '' }, true]);
});

test('only current lazy patches update a form across edits, record changes and teardown', async ({ page }) => {
  await setup(page, '<select name="path" id="x"></select><input name="note"><input name="area" id="area">');
  expect(await page.evaluate(async () => {
    const path = createCascader(x, { options: ['a','b','c','d'].map(id => ({ id })), loadChildren: defer });
    const api = createForm(subject, { controls: { path }, conditions: {
      path: { required: v => v.note === 'newer' },
      area: { visible: v => v.path.length > 0 }
    } });
    const events = [];
    subject.addEventListener('nb:dirtychange', e => events.push(e.detail.dirty));
    const stale = api.setValue('path', ['a','1']);
    const latest = api.setValues({ path: ['b','2'], note: 'edited' });
    api.setValue('note', 'newer');
    tasks[1].resolve([{ id: '2', leaf: true }]);
    await latest;
    const current = [api.getChangedValues(), area.hidden];
    api.setErrors({ path: 'Keep this error' });
    tasks[0].resolve([{ id: '1', leaf: true }]);
    await stale;
    const errors = api.getErrors();
    const old = api.setValue('path', ['c','3']);
    api.load({ note: 'replacement' });
    tasks[2].resolve([{ id: '3', leaf: true }]);
    await old;
    const replaced = [api.getValues(), api.isDirty(), area.hidden];
    const last = api.setValues({ path: ['d','4'] });
    api.destroy();
    tasks[3].resolve([{ id: '4', leaf: true }]);
    await last;
    return [current, errors, replaced, events, tasks.map(t => t.context.signal.aborted), area.hidden];
  })).toEqual([[{ path: ['b','2'], note: 'newer' }, false], { path: 'Keep this error' },
    [{ path: [], note: 'replacement' }, false, true], [true, false], [true,false,true,true], false]);
});

test('leaf-only cascade reports full groups without granting parent values', async ({page}) => {
  await page.goto('/examples/minimal/');
  await page.evaluate(async () => {
    const {createTree} = await import('/dist/components/tree.js');
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const nodes = [{id:'root',label:'Root', children:[
      {id:'a',label:'A',children:[{id:1,label:'First'},{id:2,label:'Second'}]},
      {id:3,label:'Third'}
    ]}];
    window.tree = createTree(root,{nodes, leafOnly:true, strategy:'cascade', checkable:true,
      expanded:['root','a'], value:[1,2]});
  });
  const group = page.getByRole('treeitem',{name:'A',exact:true});
  const root = page.getByRole('treeitem',{name:'Root'});
  await expect(group).toHaveAttribute('aria-checked','true');
  await expect(root).toHaveAttribute('aria-checked','mixed');
  await group.click();
  expect(await page.evaluate(() => tree.getValues())).toEqual([1,2]);
  await page.getByRole('treeitem',{name:'Third'}).click();
  await expect(root).toHaveAttribute('aria-checked','true');
  await page.evaluate(() => tree.search('First'));
  await page.getByRole('treeitem',{name:'First'}).click();
  await expect(group).toHaveAttribute('aria-checked','mixed');
  expect(await page.evaluate(() => tree.getValues())).toEqual([2,3]);
  await page.evaluate(() => tree.destroy());
  await expect(root).toHaveCount(0);
});

test('lazy TreeSelect restores loaded IDs, keeps unresolved ones and drops ineligible rows without change events', async ({ page }) => {
  await setup(page, '<select name="parts" multiple id="x"></select>');
  await page.evaluate(() => {
    window.changes = [];
    x.onchange = () => changes.push(api.getValue());
    window.api = createTreeSelect(x, {
      nodes: [{ id: 1, label: 'Room' }], leafOnly: true, value: [3, 5, 6, 9],
      resolvePath: id => [{ id, label: 'Saved ' + id }],
      loadChildren: () => [
        { id: 3, label: 'Desk', leaf: true }, { id: 4, label: 'Lamp', leaf: true },
        { id: 5, label: 'Locked', leaf: true, disabled: true }, { id: 6, label: 'Branch' }
      ]
    });
    api.open();
  });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const desk = page.getByRole('treeitem', { name: 'Desk' });
  await expect(desk).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('treeitem', { name: 'Locked' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.nb-tree-select > button').first()).toContainText('Room / Desk');
  expect(await page.evaluate(() => [api.getValue(), changes])).toEqual([[3, 9], []]);
  await page.getByRole('treeitem', { name: 'Lamp' }).click();
  expect(await page.evaluate(() => [api.getValue(), new FormData(subject).getAll('parts')]))
    .toEqual([[3, 9, 4], ['3', '9', '4']]);
  await desk.press('Space');
  expect(await page.evaluate(() => changes)).toEqual([[3, 9, 4], [9, 4]]);
  await page.evaluate(() => api.destroy());
});

test('TreeSelect synchronizes single selection after loading and ignores stale paths and children', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    window.api = createTreeSelect(x, {
      nodes: [{ id: 1, label: 'Room' }], value: 3, resolvePath: defer, loadChildren: defer
    });
    api.open();
  });
  await page.locator('.nb-tree-toggle').first().click();
  await page.evaluate(() => tasks[1].resolve([{ id: 3, label: 'Desk', leaf: true }]));
  await expect(page.getByRole('treeitem', { name: 'Desk' })).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => tasks[0].resolve([{ id: 3, label: 'Former' }]));
  await expect(page.locator('.nb-tree-select > button').first()).toHaveText('Room / Desk');
  await page.evaluate(() => {
    api.update({ context: 2, nodes: [{ id: 2 }], expanded: [2], value: 7 });
    api.update({ context: 3, nodes: [{ id: 8, label: 'Next', leaf: true }], value: 8 });
    for (const task of tasks.slice(2)) task.resolve([{ id: 7, label: 'Old', leaf: true }]);
  });
  expect(await page.evaluate(() => [api.getValue(), x.value, api.target.textContent, tasks.slice(2).map(t => t.context.signal.aborted)]))
    .toEqual([8, '8', 'Next', [true, true]]);
});

test('TreeSelect disabled options, native state and form conditions share a single submission state', async ({ page }) => {
  await setup(page, '<input name="lock" type="checkbox"><select id="x" name="team"></select>');
  expect(await page.evaluate(() => {
    const team = createTreeSelect(x, { disabled: true, nodes: [{ id: 0 }, { id: 1 }], value: 0 });
    const state = () => [x.disabled, team.target.disabled, team.target.ariaExpanded, new FormData(subject).get('team')];
    team.open();
    document.querySelectorAll('.nb-tree-item')[1].click();
    const initial = state();
    team.update({ disabled: false });
    const enabled = state();
    const form = createForm(subject, { controls: { team }, conditions: { team: { disabled: data => data.lock } } });
    team.open();
    form.setValue('lock', true);
    const locked = state();
    form.setValue('lock', false);
    const unlocked = state();
    form.destroy();
    const restored = x.disabled;
    x.disabled = true;
    const native = createTreeSelect(x, { disabled: false });
    const kept = native.target.disabled;
    native.setDisabled(false);
    native.destroy();
    return [initial, enabled, locked, unlocked, restored, kept, x.disabled];
  })).toEqual([[true, true, 'false', null], [false, false, 'false', '0'], [true, true, 'false', null],
    [false, false, 'false', '0'], false, true, true]);
});

test('owned uploads evaluate conditions, dirty state and dependencies once per accepted picker change', async ({ page }) => {
  await setup(page, '<input id="docs" type="file" name="docs" multiple><input name="reason"><input name="audit">');
  await page.evaluate(() => {
    window.events = { input: 0, change: 0, dirty: [], counts: [], dependencies: [], validated: [] };
    window.upload = createUpload(docs, { accept: '.txt', maxFiles: 2 });
    window.form = createForm(subject, {
      controls: { docs: upload },
      conditions: { reason: { visible: data => { events.counts.push(data.docs.length); return data.docs.length >= 2; } } },
      rules: {
        docs: { trigger: ['input', 'change'], validate(files) { events.validated.push(files.length); return true; } },
        audit: { dependencies: ['docs'], validate(_, data) { events.dependencies.push(data.docs.length); return true; } }
      }
    });
    docs.oninput = () => events.input++;
    docs.onchange = () => events.change++;
    subject.addEventListener('nb:dirtychange', event => events.dirty.push(event.detail.dirty));
  });
  const choose = name => page.setInputFiles('#docs', { name, mimeType: 'text/plain', buffer: Buffer.from('x') });
  await choose('wrong.pdf');
  expect(await page.evaluate(() => [form.isDirty(), events.dirty])).toEqual([false, []]);
  await choose('a.txt');
  await expect(page.locator('[name=reason]')).toBeHidden();
  await choose('b.txt');
  await expect(page.locator('[name=reason]')).toBeVisible();
  await page.evaluate(() => form.setErrors({ docs: 'Review files' }));
  await choose('c.txt');
  expect(await page.evaluate(() => [form.getErrors().docs, form.getValue('docs').map(file => file.name)]))
    .toEqual(['Review files', ['a.txt', 'b.txt']]);
  await page.getByRole('button', { name: 'Remove a.txt' }).click();
  await expect(page.locator('[name=reason]')).toBeHidden();
  await page.getByRole('button', { name: 'Remove b.txt' }).click();
  expect(await page.evaluate(() => events)).toEqual({
    input: 6, change: 6, dirty: [true, false], counts: [0, 1, 2, 1, 0], dependencies: [1, 2, 1, 0], validated: [1, 2, 1, 0]
  });
});

test('single-file picker replacement, rejection and drop use the final file', async ({ page }) => {
  await setup(page, '<input id="doc" name="doc" type="file"><input name="note">');
  await page.evaluate(() => {
    window.names = [];
    const upload = createUpload(doc, { accept: '.txt' });
    window.form = createForm(subject, { controls: { doc: upload },
      conditions: { note: { required: data => { names.push(data.doc?.name ?? null); return !!data.doc; } } } });
  });
  for (const name of ['one.txt', 'bad.pdf', 'two.txt']) {
    await page.setInputFiles('#doc', { name, mimeType: 'text/plain', buffer: Buffer.from(name) });
  }
  expect(await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['3'], 'three.txt'));
    document.querySelector('.nb-drop').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }));
    const file = form.getFormData().get('doc').name;
    form.reset();
    return [names, file, form.isDirty()];
  })).toEqual([[null, 'one.txt', 'two.txt', 'three.txt', null], 'three.txt', false]);
});
