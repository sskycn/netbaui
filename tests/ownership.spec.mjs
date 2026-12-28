import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });
test.beforeEach(async ({ page }) => {
  await page.goto('/examples/minimal/');
  await page.evaluate(() => {
    document.body.replaceChildren();
    window.make = (tag, parent = document.body) => parent.appendChild(document.createElement(tag));
    window.component = name => import('/dist/components/' + name + '.js');
  });
});

test('an old field handle cannot mutate a replacement, even through detached methods', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSelect } = await component('select');
    const node = make('select');
    node.className = 'original';
    const options = [{ value: 1 }, { value: 2 }];
    const first = createSelect(node, { options });
    const { setValue, setDisabled } = first;
    node.classList.add('app');
    node.tabIndex = 3;
    first.destroy();
    const restored = [node.className, node.tabIndex];
    const next = createSelect(node, { options, value: 2 });
    setValue(1);
    setDisabled(true);
    first.destroy();
    return [...restored, node.value, node.disabled, createSelect(node) === next];
  })).toEqual(['original app', 3, '2', false, true]);
});

test('repeat disposal cannot recreate fields, and loading batches discovery', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await component('form');
    const { createRepeat } = await component('repeat');
    const node = make('form');
    const form = createForm(node);
    let scans = 0;
    const repeat = createRepeat(node, { fields: [{name:'n'}], form: {
      ...form, refreshFields() { scans++; form.refreshFields(); }
    } });
    const ids = repeat.load([{n:1},{n:2},{n:3}]);
    const result = [scans, ids.length, repeat.getValues()];
    repeat.destroy();
    repeat.add({n:4});
    return [...result, node.childElementCount, form.getValues()];
  })).toEqual([1, 3, [{n:'1'},{n:'2'},{n:'3'}], 0, {}]);
});

test('failed form setup rolls back conditions and does not adopt controls', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await component('form');
    const form = make('form');
    const a = make('input', form);
    a.name = 'a';
    const b = make('input', form);
    b.name = 'b';
    let adopted = 0, failed = false;
    const adapter = { element:a, getValue: () => a.value, own: () => adopted++ };
    try {
      createForm(form, { controls:{ a:adapter }, conditions: {
        a:{ visible: () => false }, b:{ required() { throw Error('condition'); } }
      } });
    } catch { failed = true; }
    const next = createForm(form);
    return [failed, adopted, a.hidden, a.disabled, next.getValues()];
  })).toEqual([true, 0, false, false, {a:'',b:''}]);
});

test('a nested submit from beforesubmit runs one callback and settles both handles', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await component('form');
    const form = make('form');
    let calls = 0, nested;
    const api = createForm(form, { onSubmit() { calls++; } });
    form.addEventListener('nb:beforesubmit', () => { nested = api.submit(); }, {once:true});
    const ok = await api.submit();
    return [ok, await nested, calls, form.hasAttribute('aria-busy'), api.isSubmitting()];
  })).toEqual([true, false, 1, false, false]);
});

test('an unrelated edit does not invalidate a pending field result', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await component('form');
    const node = make('form');
    make('input',node).name = 'a';
    make('input',node).name = 'b';
    let finish;
    const api = createForm(node, { rules:{ a:{ validate:() => new Promise(resolve => { finish = resolve; }) } } });
    const work = api.validateField('a');
    api.setValue('b','next');
    finish(true);
    return [await work, api.isValidating(), api.getValue('b')];
  })).toEqual([true, false, 'next']);
});

test('tree initialization rollback preserves original nodes and allows retry', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const root = make('div'), child = make('button',root);
    const before = root.outerHTML;
    try { createTree(root, { nodes:[{id:1}], render() { throw Error('bad label'); } }); } catch {}
    const ok = root.outerHTML === before;
    const api = createTree(root,{nodes:[{id:2}]});
    api.destroy();
    return [ok, root.firstChild === child, root.outerHTML === before];
  })).toEqual([true,true,true]);
});

test('nested rendering and selection listeners cannot commit obsolete tree state', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const root = make('div');
    let changes = 0;
    const tree = createTree(root,{ nodes:[], onChange() { changes++; } });
    tree.update({nodes:[{id:'outer'}], render() {
      tree.update({ nodes:[{id:'inner'}], render:null });
      return 'old';
    }});
    const text = root.textContent;
    root.addEventListener('nb:selectionchange', tree.destroy, {once:true});
    root.firstChild.click();
    return [text, changes, root.childElementCount];
  })).toEqual(['inner',0,0]);
});

test('a lazy child cannot join a replacement forest from inside getLabel', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const tree = createTree(make('div'), { nodes:[{id:0}], loadChildren:async () => [{id:1}],
      getLabel(node) {
        if (node.id === 1) tree.update({nodes:[{id:2}]});
        return node.id;
      } });
    return [await tree.expand(0), tree.getPath(1), tree.getPath(2).length];
  })).toEqual([false,[],1]);
});

test('a detail formatter cannot overwrite a nested replacement', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createDetailPage } = await component('detail-page');
    const root = make('main');
    const detail = createDetailPage(root, { sections:[{ fields:[{field:'name', format(name) {
      if (name === 'old') detail.setData({name:'current'});
      return name;
    }}] }] });
    detail.setData({name:'old'});
    return root.querySelector('dd').textContent;
  })).toBe('current');
});

test('removing an uploading image is safe when cancellation clears the queue', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createImageUpload } = await component('image-upload');
    const host = make('input');
    host.type = 'file';
    const urls = [];
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = url => { urls.push(url); revoke.call(URL,url); };
    const api = createImageUpload(host, { upload: async () => 1 });
    api.add([new File(['a'],'test.png',{type:'image/png'})]);
    api.start();
    host.addEventListener('nb:uploadstate', () => api.clear(), {once:true});
    api.remove(api.getFiles()[0].id);
    api.destroy();
    return [urls.length, host.files.length, document.querySelectorAll('dialog,.nb-upload').length];
  })).toEqual([1,0,0]);
});

test('destroy during input stops change from reaching the new owner', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSelect } = await component('select');
    const host = make('select');
    const api = createSelect(host, {options:[{value:1}]});
    let changes = 0;
    host.addEventListener('input', () => {
      api.destroy();
      createSelect(host,{options:[{value:2}],value:2});
      host.addEventListener('change', () => changes++);
    }, {once:true});
    api.open();
    document.querySelector('.nb-option').click();
    return [host.value,changes];
  })).toEqual(['2',0]);
});

test('multi-select keeps unchanged native options mounted and updates constraints', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSelect } = await component('select');
    const api = createSelect(make('select'),{multiple:true, maxSelections:1, options:[{value:1},{value:2}]});
    api.open();
    const [one,two] = document.querySelectorAll('.nb-option');
    one.click();
    const status = [one.isConnected,one.getAttribute('aria-selected'),two.getAttribute('aria-disabled')];
    one.click();
    return [...status,two.getAttribute('aria-disabled'),api.getValue()];
  })).toEqual([true,'true','true','false',[]]);
});

test('static tree disclosure preserves siblings, nested expansion and focus recovery', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const root = make('div');
    const tree = createTree(root, {nodes:[{id:1,children:[{id:2,children:[{id:3}]}]}, {id:4}]});
    const [parent,sibling] = root.children;
    tree.expand(1);
    tree.expand(2);
    tree.collapse(1);
    const state = [root.children.length,parent.isConnected,sibling.isConnected];
    tree.expand(1);
    root.children[2].focus();
    tree.collapse(1);
    return [...state,root.children.length,document.activeElement === root.firstChild];
  })).toEqual([2,true,true,2,true]);
});

test('split pane leaves a newer application size untouched on destroy', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSplitPane } = await component('split-pane');
    const host = make('div');
    host.className = 'nb-split';
    make('div',host);
    make('div',host);
    const api = createSplitPane(host);
    host.style.setProperty('--nb-pane-size','40%');
    api.destroy();
    return host.style.getPropertyValue('--nb-pane-size');
  })).toBe('40%');
});

test('a reentrant option label resolver cannot publish a discarded response', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createSelect } = await component('select');
    const host = make('select');
    const api = createSelect(host, { dataSource: async () => ({options:[{value:1}]}),
      getLabel(item) {
        if (item.value === 1) api.update({options:[{value:2}],dataSource:null,value:2});
        return String(item.value);
      }
    });
    api.open();
    await Promise.resolve();
    api.setValue(1);
    return [api.getValue(),host.value];
  })).toEqual([null,'']);
});

test('a same-host constructor called during setup cannot install a second instance', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const host = make('div');
    let rejected = false;
    const tree = createTree(host, { nodes:[{id:1}],render() {
      try { createTree(host,{nodes:[{id:2}]}); } catch { rejected = true; }
      return 'one';
    } });
    const result = [rejected,createTree(host) === tree,host.textContent];
    tree.destroy();
    return [...result,host.childElementCount];
  })).toEqual([true,true,'one',0]);
});

test('calendar setup rolls back native constraints after a throwing callback', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createDatePicker } = await component('date-picker');
    const host = make('input');
    host.type = 'date';
    host.value = '2024-02-29';
    let failed = false;
    try {
      createDatePicker(host,{min:'2024-01-01',disabledDate() { throw Error('calendar'); }});
    } catch { failed = true; }
    const api = createDatePicker(host);
    api.destroy();
    return [failed,host.min,host.value,document.body.childElementCount];
  })).toEqual([true,'','2024-02-29',1]);
});

test('synchronous reset during validation does not launch stale sibling rules', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createForm } = await component('form');
    const form = make('form');
    make('input',form).name = 'a';
    make('input',form).name = 'b';
    let stale = 0;
    const api = createForm(form, {rules:{
      a:{validate() { api.reset(); return true; }},
      b:{validate() { stale++; return 'old'; }}
    }});
    return [await api.validate(),stale,api.getErrors(),api.isValidating()];
  })).toEqual([false,0,{},false]);
});

test('disposal of one pending node or file leaves its sibling independent', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTree } = await component('tree');
    const { createUpload } = await component('upload');
    const work = [];
    const defer = (item,{signal}) => new Promise(resolve => work.push({signal,resolve}));
    const tree = createTree(make('div'),{nodes:[{id:1},{id:2}],loadChildren:defer});
    const left = tree.expand(1), right = tree.expand(2);
    tree.collapse(1);
    work[1].resolve([{id:3,leaf:true}]);
    work[0].resolve([{id:4,leaf:true}]);
    const host = make('input');
    host.type = 'file';
    const upload = createUpload(host,{multiple:true,upload:defer});
    upload.add([new File(['a'],'a'),new File(['b'],'b')]);
    upload.start();
    upload.remove(upload.getFiles()[0].id);
    work[3].resolve('b');
    work[2].resolve('obsolete');
    const results = [await left,await right,tree.getPath(4),tree.getPath(3).length,
      upload.getResults(),work.map(task => task.signal.aborted)];
    tree.destroy();
    upload.destroy();
    return results;
  })).toEqual([false,true,[],2,['b'],[true,false,true,false]]);
});

test('host classes retain later edits and preserve empty, absent and original attributes', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createTable } = await component('table');
    const { createPagination } = await component('pagination');
    const { createTree } = await component('tree');
    const { createDashboard } = await component('dashboard');
    const table = make('table'), nav = make('nav'), tree = make('div'), dashboard = make('main');
    nav.className = '';
    tree.className = 'old  tree';
    dashboard.className = 'nb-page';
    const create = () => [createTable(table,{columns:[{field:'id'}],data:[]}),createPagination(nav),
      createTree(tree),createDashboard(dashboard)];
    const nodes = [table,nav,tree,dashboard];
    const classes = () => nodes.map(node => node.getAttribute('class'));
    create().forEach(api => api.destroy());
    const original = classes();
    const next = create();
    nodes.forEach(node => node.classList.add('app'));
    next.forEach(api => api.destroy());
    return [original,classes()];
  })).toEqual([[null,'','old  tree','nb-page'],['app','app','old tree app','nb-page app']]);
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('tapping a branch exposes leaves without disclosure controls', async ({ page }) => {
    await page.evaluate(async () => {
      const { createTree } = await component('tree');
      window.tree = createTree(make('div'), {
        leafOnly: true, nodes: [{ id: 1, label: 'Group', children: [{ id: 2, label: 'Leaf' }] }]
      });
    });
    await page.getByRole('treeitem', { name: /Group/ }).tap();
    const leaf = page.getByRole('treeitem', { name: /Leaf/ });
    await leaf.tap();
    await page.evaluate(() => window.tree.collapse(2));
    await expect(leaf).toHaveAttribute('aria-selected', 'true');
    await expect(leaf).not.toHaveAttribute('aria-expanded', /.+/);
    await expect(leaf.locator('.nb-tree-toggle')).toBeEmpty();
  });
});

test('field teardown restores only native constraints still owned by the controller', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const { createDateRangePicker } = await component('date-range-picker');
    const { createTimePicker } = await component('time-picker');
    const { createUpload } = await component('upload');
    const start = make('input'), end = make('input'), time = make('input'), file = make('input');
    start.type = end.type = 'date';
    start.setAttribute('min', '');
    const range = createDateRangePicker(start, { end, min:'2024-01-01' });
    range.setDisabled(true);
    start.min = '2024-04-01';
    end.max = '2024-05-01';
    range.destroy();
    time.type = 'time';
    time.setAttribute('step', '');
    const clock = createTimePicker(time, { seconds:true, max:'15:00' });
    time.max = '16:00';
    clock.destroy();
    file.type = 'file';
    const upload = createUpload(file, { multiple:true, accept:'image/*' });
    file.accept = 'text/plain';
    file.setAttribute('aria-describedby', 'help');
    upload.destroy();
    return [start.min, end.hasAttribute('min'), end.max, start.disabled, end.disabled,
      time.getAttribute('step'), time.max, file.multiple, file.accept, file.getAttribute('aria-describedby')];
  })).toEqual(['2024-04-01',false,'2024-05-01',false,false,'','16:00',false,'text/plain','help']);
});
