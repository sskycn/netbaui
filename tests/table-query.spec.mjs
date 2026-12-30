import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: true });
test.beforeEach(async ({ page }) => {
  await page.goto('/examples/minimal/');
  await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const table = document.createElement('table');
    table.createCaption().textContent = 'Original';
    document.body.replaceChildren(table);
    const data = ['A','B','C'].map((name,i) => ({ id: i+1, name }));
    const column = { field: 'name', searchable: true, sortable: true, filter: 'text' };
    const start = (options = {}) => createTable(table, {
      data, columns: [column], pagination: { pageSize: 1 }, rowKey: 'id', ...options
    });
    function read(api) {
      const nav = document.querySelector('.nb-pagination');
      const { page, pageSize, status, search, filters, sort, total, mode, selectedKeys } = api.getState();
      const current = Number(nav.querySelector('[aria-current]').dataset.page);
      const first = total ? (page-1)*pageSize+1 : 0;
      const format = new Intl.NumberFormat().format;
      const summary = format(first)+'–'+format(Math.min(total,page*pageSize))+' of '+format(total);
      if (current !== page || Number(nav.querySelector('select').value) !== pageSize ||
          nav.querySelector('.nb-secondary').textContent !== summary) throw Error('Pager out of sync: '+nav.textContent);
      return { page, pageSize, status, search, filters, sort, total, mode, selectedKeys,
        rows: [...table.tBodies[0].rows].map(row => row.textContent) };
    }
    Object.assign(window, { table, data, column, start, read });
  });
});

test('a failed predicate cannot lend earlier rows to a later page', async ({ page }) => {
  const result = await page.evaluate(async () => {
    let broken = true;
    const api = start({ columns: [{ ...column, filter: { type: 'text', predicate(value, wanted) {
      if (broken) throw Error('filter');
      return value === wanted;
    } } }] });
    const initial = read(api);
    const failed = await api.setFilter('name','A');
    const error = read(api);
    broken = false;
    const recovered = await api.setPage(2);
    return { initial, failed, error, recovered, final: read(api) };
  });
  expect(result.initial).toMatchObject({ total: 3, page: 1, filters: {}, rows: ['A'], status: 'ready' });
  expect(result.failed).toBe(false);
  expect(result.error).toMatchObject({ status: 'error', rows: ['Unable to load records Retry'] });
  expect(result.recovered).toBe(true);
  expect(result.final).toMatchObject({ total: 1, page: 1, filters: { name: 'A' }, rows: ['A'], status: 'ready' });
});

test('revealing a broken column cleans up, shows a controlled error and supports retry', async ({ page }) => {
  const failed = await page.evaluate(() => {
    let broken = true, disposed = 0;
    const events = [];
    const api = start({ columns: [column, { field: 'id', visible: false, render(id, row, onCleanup) {
      onCleanup(() => disposed++);
      if (broken) throw Error('Private render failure');
      return id;
    } }] });
    for (const name of ['error', 'load', 'columnchange']) {
      table.addEventListener('nb:' + name, e => events.push([name, e.detail.status, e.detail.source]));
    }
    const changed = api.setColumnVisible('id', true);
    broken = false;
    window.finish = () => {
      const state = read(api);
      api.destroy();
      return { state, events, disposed, original: table.textContent };
    };
    return { changed, state: read(api), events, disposed, span: table.querySelector('td').colSpan };
  });
  expect(failed).toMatchObject({ changed: false, disposed: 1, span: 2,
    state: { status: 'error', rows: ['Unable to load records Retry'] }, events: [['error', 'error', 'api']] });
  await page.getByRole('button', { name: 'Retry' }).press('Enter');
  expect(await page.evaluate(() => finish())).toMatchObject({
    state: { status: 'ready', rows: ['A1'] }, disposed: 2, original: 'Original',
    events: [['error', 'error', 'api'], ['load', 'ready', 'user']]
  });
});

test('a superseded column failure cannot clear a replacement dataset', async ({ page }) => {
  expect(await page.evaluate(() => {
    let errors = 0;
    table.addEventListener('nb:error', () => errors++);
    const api = start({ columns: [column, { field: 'id', visible: false, format(id) {
      if (id === 1) {
        api.setData([{ id: 4, name: 'D' }]);
        throw Error('Superseded');
      }
      return id;
    } }] });
    const changed = api.setColumnVisible('id', true);
    return { changed, errors, state: read(api) };
  })).toMatchObject({ changed: false, errors: 0, state: { status: 'ready', rows: ['D4'] } });
});

test('date filter bounds round-trip through the native inputs or fail before updating', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const columns = [{ field: 'day', filter: 'date' }];
    const data = ['0000-02-29', '0001-01-01', '9999-12-31'].map((day, id) => ({ id, day }));
    const invalid = { max: '0000-12-31' };
    try { start({ columns, data, initialQuery: { filters: { day: invalid } } }); return false; }
    catch (e) { if (!(e instanceof RangeError)) throw e; }
    const api = start({ columns, data });
    await api.setFilter('day', { min: '0001-01-01', max: '9999-12-31' });
    try { api.setFilter('day', invalid); return false; }
    catch (e) { if (!(e instanceof RangeError)) throw e; }
    const inputs = [...document.querySelectorAll('input[type=date]')];
    return [read(api), inputs.map(input => input.value), inputs.every(input => input.validity.valid)];
  })).toMatchObject([{ total: 2, filters: { day: { min: '0001-01-01', max: '9999-12-31' } } },
    ['0001-01-01', '9999-12-31'], true]);
});

for (const [event,outer,inner,expected] of [
  ['searchchange',['setSearch','A'],['setPage',2],{ search:'A', total:1, rows:['A'] }],
  ['filterchange',['setFilter','name','B'],['setPageSize',2],{ filters:{ name:'B' }, pageSize:2, total:1, rows:['B'] }],
  ['sortchange',['setSort','name','desc'],['setPage',3],{ sort:{field:'name', direction:'desc'}, page:3, rows:['A'] }],
  ['querychange',['setSearch','A'],['setSearch','C'],{ search:'C', total:1, rows:['C'] }],
  ['querychange',['setSearch','A'],['setData',[{ id:4, name:'D' }]],{ search:'', total:1, rows:['D'] }],
  ['querychange',['setFilter','name','B'],['reset'],{ filters:{}, rows:['A'] }]
]) test(event+' → '+inner[0]+' commits only the nested query', async ({ page }) => {
  const result = await page.evaluate(async ([event,[outer,...args],[inner,...nested]]) => {
    const api = start();
    const loads = [];
    table.addEventListener('nb:load', e => loads.push([e.detail.total,e.detail.page]));
    table.addEventListener('nb:'+event, () => api[inner](...nested), { once:true });
    const done = api[outer](...args);
    const state = read(api);
    return { done: await done, state, loads };
  },[event,outer,inner]);
  expect(result.done).toBe(false);
  expect(result.state).toMatchObject({ page:1, total:3, status:'ready', ...expected });
  expect(result.loads).toEqual([[result.state.total,result.state.page]]);
});

test('page and size reuse only successful work, even when a superseded predicate throws', async ({ page }) => {
  const result = await page.evaluate(async () => {
    let api, calls = 0, comparisons = 0;
    api = start({ columns:[{ ...column,
      compare(a,b) { comparisons++; return a.localeCompare(b); },
      filter:{ type:'text', predicate(value,wanted) {
        calls++;
        if (wanted === 'old') {
          api.setFilter('name','new');
          throw Error('obsolete');
        }
        return value !== 'B';
      } }
    }] });
    let errors = 0;
    table.addEventListener('nb:error', () => errors++);
    api.setSort('name','desc');
    const old = await api.setFilter('name','old');
    const counts = [calls,comparisons];
    const first = read(api);
    api.setPage(2);
    const second = read(api);
    api.setPageSize(2);
    const both = read(api);
    const after = [calls,comparisons];
    api.refresh();
    return { old, errors, counts, after, first, second, both, reran:calls > after[0] && comparisons > after[1] };
  });
  expect(result.old).toBe(false);
  expect(result.errors).toBe(0);
  expect(result.first).toMatchObject({ filters:{name:'new'}, rows:['C'], total:2 });
  expect(result.second.rows).toEqual(['A']);
  expect(result.both.rows).toEqual(['C','A']);
  expect(result.after).toEqual(result.counts);
  expect(result.reran).toBe(true);
});

test('load refresh, error recovery, successive criteria and query destruction stay synchronous', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = start({ columns:[{ ...column, filter:{ type:'text', predicate() { throw Error('invalid'); } } }] });
    const log = [];
    for (const name of ['load','error']) table.addEventListener('nb:'+name, e => log.push(name+':'+e.detail.search));
    table.addEventListener('nb:load', () => api.refresh(), { once:true });
    table.addEventListener('nb:error', () => api.clearFilters(), { once:true });
    api.setSearch('B');
    api.setFilter('name','bad');
    for (const s of ['A','C','A']) api.setSearch(s);
    const state = read(api);
    table.addEventListener('nb:querychange', () => api.destroy(), { once:true });
    const stopped = await api.setSearch('B');
    return { log, state, stopped, text:table.textContent, destroyed:api.getState() };
  });
  expect(result.log).toEqual(['load:B','load:B','error:B','load:B','load:A','load:C','load:A']);
  expect(result.state).toMatchObject({ search:'A', filters:{}, total:1, rows:['A'] });
  expect(result).toMatchObject({ stopped:false, text:'Original', destroyed:false });
});

for (const hook of ['predicate','value','compare','format','render','disabled','rowKey','cleanup','renderEmpty']) {
  test(hook+' cannot commit stale rows, cleanup or selection after reentry', async ({ page }) => {
    const result = await page.evaluate(async hook => {
      let api, armed = false, cleanups = 0;
      function enter() {
        if (!armed) return;
        armed = false;
        api.setData([{id:4,name:'D'},{id:5,name:'E'}]);
        table.querySelector('tbody input').click();
      }
      const col = { ...column };
      const options = { columns:[col], selection:{ mode:'multiple', crossPage:true } };
      if (hook === 'rowKey') options.rowKey = row => { enter(); return row.id; };
      if (hook === 'disabled') options.selection.disabled = () => { enter(); return false; };
      if (hook === 'predicate') col.filter = { type:'text', predicate() { enter(); return true; } };
      if (hook === 'compare') col.compare = (a,b) => { enter(); return a.localeCompare(b); };
      if (hook === 'value') col.value = row => { enter(); return row.name; };
      if (hook === 'format') col.format = value => { enter(); return value; };
      if (hook === 'renderEmpty') options.renderEmpty = () => { enter(); return 'stale'; };
      if (hook === 'cleanup' || hook === 'render') col.render = (value,row,onCleanup) => {
        if (hook === 'render') enter();
        onCleanup(() => { cleanups++; if (hook === 'cleanup') enter(); });
        return value;
      };
      api = start(options);
      const loads = [];
      table.addEventListener('nb:load', () => loads.push(table.tBodies[0].textContent));
      armed = true;
      const old = await (hook === 'compare' ? api.setSort('name','asc') :
        hook === 'predicate' ? api.setFilter('name','any') :
        hook === 'renderEmpty' ? api.setSearch('missing') : api.refresh());
      const state = read(api);
      const checked = table.querySelector('tbody input')?.checked;
      const before = cleanups;
      api.setPage(2);
      const next = read(api);
      api.destroy();
      return { old, loads, state, next, checked, before, cleanups };
    },hook);
    expect(result.state).toMatchObject({ rows:['D'], status:'ready', total:2, selectedKeys:[4] });
    expect(result.old).toBe(false);
    expect(result.checked).toBe(true);
    expect(result.next.rows).toEqual(['E']);
    expect(result.loads).toEqual(['D','E']);
    if (hook === 'render' || hook === 'cleanup') {
      expect(result.before).toBe(hook === 'render' ? 2 : 1);
      expect(result.cleanups).toBe(result.before+2);
    }
  });
}

test('source callbacks, abort and late rejection respect the latest local dataset', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = start();
    const events = [];
    for (const type of ['load','error']) table.addEventListener('nb:'+type, () => events.push(type));
    const first = await api.setDataSource(() => {
      api.setData(data);
      return { total:1, rows:[{id:99,name:'stale'}] };
    });
    const pending = api.setDataSource((query,{signal}) => new Promise((resolve,reject) => {
      signal.addEventListener('abort', () => {
        api.setData(data.slice(1));
        reject(Error('obsolete'));
      },{once:true});
    }));
    const old = await api.setDataSource(() => { throw Error('should never start'); });
    return { first, old, pending:await pending, events, state:read(api) };
  });
  expect(result).toMatchObject({ first:false, old:false, pending:false, events:['load','load'],
    state:{ mode:'local', total:2, status:'ready', rows:['B'] } });
});

test('a pager listener can supersede the user action before its change callback', async ({ page }) => {
  const state = await page.evaluate(() => {
    const api = start();
    const nav = document.querySelector('.nb-pagination');
    nav.addEventListener('nb:pagechange', () => api.setPage(3), { once:true });
    nav.querySelector('[data-page=next]').click();
    return read(api);
  });
  expect(state).toMatchObject({ page:3, rows:['C'] });
});

test('paging a large filtered and sorted dataset never reruns the query', async ({ page }) => {
  const result = await page.evaluate(async () => {
    let filtered = 0, compared = 0, values = 0;
    const records = Array.from({length:10000}, (_,i) => ({ id:i, name:String(i) }));
    const api = start({ data:records, columns:[{ ...column,
      value(row) { values++; return row.name; },
      compare(a,b) { compared++; return Number(a)-Number(b); },
      filter:{ type:'text', predicate(value) { filtered++; return Number(value)%2 === 0; } }
    }] });
    await api.setFilter('name','even');
    await api.setSort('name','desc');
    const before = [filtered,compared];
    const beforePaging = values;
    for (let i=2;i<=101;i++) api.setPage(i);
    api.setPageSize(2);
    const after = [filtered,compared];
    const rendered = values - beforePaging;
    const sorted = read(api);
    api.clearSort();
    const unsorted = read(api);
    api.clearFilters();
    return { before, after, rendered, sorted, unsorted, all:read(api) };
  });
  expect(result.before[0]).toEqual(20000);
  expect(result.before[1]).toBeGreaterThan(0);
  expect(result.after).toEqual(result.before);
  expect(result.rendered).toBe(102); // 100 single rows and one two-row page.
  expect(result.sorted).toMatchObject({ total:5000, rows:['9998','9996'] });
  expect(result.unsorted.rows).toEqual(['0','2']);
  expect(result.all).toMatchObject({ total:10000, rows:['0','1'] });
});

test('an invalid refreshed dataset stays invalid on paging until corrected', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = start();
    data.push(data[0]);
    const failed = await api.refresh();
    const retry = await api.setPage(2);
    const state = read(api);
    data.pop();
    await api.refresh();
    return { failed, retry, state, final:read(api) };
  });
  expect(result).toMatchObject({ failed:false, retry:false, state:{status:'error'},
    final:{status:'ready', total:3, rows:['B']} });
});

test('rapid remote queries cannot replace a newer error or a recreated local table', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const api = start({ selection:'multiple' });
    const calls = [], events = [];
    for (const type of ['load','error','selectionchange']) table.addEventListener('nb:'+type, () => events.push(type));
    const requests = [api.setDataSource((query,{signal}) => new Promise((resolve,reject) => {
      calls.push({query,signal,resolve,reject});
    }))];
    for (const text of ['A','B','C']) requests.push(api.setSearch(text));
    calls[3].reject(Error('newest failure'));
    await requests[3];
    for (const call of calls.slice(0,3)) call.resolve({rows:data.slice(0,1),total:1});
    const outcomes = await Promise.all(requests);
    const error = read(api);
    const late = api.refresh();
    api.destroy();
    api.destroy();
    const local = start({ selection:'multiple' });
    table.querySelector('tbody input').click();
    calls[4].resolve({rows:data.slice(2),total:1});
    await late;
    const state = read(local);
    local.destroy();
    api.clearSelection();
    return { error, state, events, outcomes, aborted:calls.map(c=>c.signal.aborted), original:table.textContent };
  });
  expect(result.error).toMatchObject({ status:'error', search:'C', mode:'remote' });
  expect(result.outcomes).toEqual([false,false,false,false]);
  expect(result.aborted).toEqual([true,true,true,false,true]);
  expect(result.events).toEqual(['error','load','selectionchange']);
  expect(result.state).toMatchObject({ rows:['A'], mode:'local', total:3, selectedKeys:[1] });
  expect(result.original).toBe('Original');
});

test('local mutation, reset and replacement recover independently from query and cell errors', async ({ page }) => {
  const result = await page.evaluate(async () => {
    let fail = false;
    const api = start({ columns:[{ ...column, format(value) {
      if (fail) throw Error('cell');
      return value;
    } }] });
    const states = [];
    for (const recover of [()=>api.refresh(),()=>api.reset(),()=>api.setData(data.slice(1))]) {
      fail = true;
      await api.setSearch('B');
      states.push(read(api));
      fail = false;
      await recover();
      states.push(read(api));
      api.setSearch('');
    }
    await api.setData(data);
    await api.setPage(3);
    data.pop();
    await api.refresh();
    const shrunk = read(api);
    await api.setData([]);
    return { states, shrunk, empty:read(api) };
  });
  expect(result.states.map(s=>s.status)).toEqual(['error','ready','error','ready','error','ready']);
  expect(result.states[1]).toMatchObject({search:'B', rows:['B']});
  expect(result.states[3]).toMatchObject({search:'', rows:['A']});
  expect(result.states[5]).toMatchObject({search:'', total:2, rows:['B']});
  expect(result.shrunk).toMatchObject({page:2,total:2,rows:['B']});
  expect(result.empty).toMatchObject({page:1,total:0,status:'empty'});
});

test('remote page correction cannot override a synchronous replacement during response access',async({page})=>{
  expect(await page.evaluate(async()=>{
    const api=start();
    await api.setDataSource(async query=>query.page===1 ? {rows:[data[0]],total:3} : {
      rows:[],get total(){ api.setData(data);return 0; }
    });
    const stale=await api.setPage(3);
    return [stale,read(api)];
  })).toMatchObject([false,{total:3,page:1,mode:'local',rows:['A'],status:'ready'}]);
});
