import { decimalKey, decimalTotal, calculate, compareField, convert } from './values.js';

// The legacy quantity/price editor is a preset of the native column editor.
function preset(config) {
  const [name, quantity, price] = config.key.split(',').map(k => k.trim());
  return [
    {name, label:config.label || name, kind:'string', readonly:config.fixed, required:true},
    {name:quantity, label:'数量', kind:'integer', min:1, required:true, value:1},
    {name:price, label:'单价', kind:'decimal', min:0, readonly:config.fixed, required:true, value:'0'},
    {label:'小计', kind:'decimal', op:'multiply', left:quantity, right:price, total:true}
  ];
}

// Index the data, including non-editable and off-screen cells. A recycled
// control is never the owner of an edit or the final authority on validity.
export function detailRows(table, config, change, signal, get) {
  const columns = config.columns || preset(config), precision = config.precision ?? 2;
  const original = [...table.childNodes], originalCount = table.getAttribute('aria-rowcount');
  const head = document.createElement('thead'), body = document.createElement('tbody');
  const foot = document.createElement('tfoot');
  table.replaceChildren(head, body, foot);
  const header = head.insertRow(), summary = foot.insertRow();
  const indexes = columns.map(c => c.unique && new Map());
  const totals = columns.map(c => c.total && decimalTotal(c.precision ?? precision,c.rounding));
  const comparisons = columns.map(c => c.atMost && compareField(c.kind === 'integer' ? 'decimal' : c.kind));
  const invalid = new Set(), visible = new Map(), catalogs = new Map();
  function catalogsForRows() {
    catalogs.clear();
    for (const c of columns) {
      if (!c.source) continue;
      const data = get?.(c.source);
      const items = new Map();
      for (const item of Array.isArray(data) ? data : []) {
        const key = item?.[c.optionKey || 'id'];
        if (key != null && key !== '') items.set(String(key),items.has(String(key)) ? null : item);
      }
      catalogs.set(c.name,items);
    }
  }
  catalogsForRows();
  let entries = [], published, viewport, frame, start = 0, height = 44;
  for (const c of [...columns, {label:'操作'}]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = c.label || c.name;
    header.append(th);
    summary.insertCell();
  }
  function button(cell, title, action) {
    const el = document.createElement('button');
    el.className = 'nb-button nb-button-sm';
    el.type = 'button';
    el.textContent = title;
    el.dataset.nbAction = action;
    cell.append(el);
    return el;
  }
  const actions = summary.cells[columns.length];
  if (!config.fixed) button(actions, '新增行', 'add');
  const status = document.createElement('span');
  status.setAttribute('role','status');
  actions.append(status);
  // Native form validation also needs an enabled control when an invalid
  // cell has no input (read-only column or an unmounted virtual row).
  const proxy = document.createElement('input');
  proxy.tabIndex = -1;
  proxy.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
  proxy.setAttribute('aria-label','明细校验');
  proxy.addEventListener('invalid', e => { e.preventDefault(); reveal(); }, {signal});

  function project(raw) {
    const row = {...raw}, values = [], errors = [], keys = [];
    columns.forEach((c,i) => {
      const left = row[c.left], right = row[c.right];
      try {
        let value = row[c.name];
        if (c.op === 'lookup') {
          const parent = catalogs.get(c.left)?.get(String(left));
          value = row[c.name] = parent && Object.hasOwn(parent,c.right) ? parent[c.right] : null;
        } else if (c.op) {
          value = left == null || left === '' || (c.op !== 'copy' && (right == null || right === ''))
            ? null : calculate(c.op,left,right,c.precision ?? precision,c.rounding);
          if (c.name) row[c.name] = value;
        }
        const typed = convert(value,c);
        if (typed == null || typed === '') return;
        if (c.source && !catalogs.get(c.name).get(String(typed))) throw new Error('Missing option');
        values[i] = typed;
        if (c.unique) keys[i] = c.kind === 'decimal' ? decimalKey(typed) : typed;
      } catch {
        errors[i] = '请检查' + (c.label || c.name);
        if (c.op && c.name) row[c.name] = null;
      }
    });
    columns.forEach((c,i) => {
      const bound = row[c.atMost];
      if (comparisons[i] && values[i] != null && bound != null && bound !== '' && comparisons[i](values[i],bound) > 0) {
        errors[i] = '不能大于 ' + c.atMost;
      }
    });
    return {row,values,keys,errors};
  }
  function index(entry, sign, dirty) {
    entry.values.forEach((value,i) => {
      if (totals[i]) totals[i].add(value,sign);
      const map = indexes[i];
      if (!map) return;
      const key = entry.keys[i];
      let group = map.get(key);
      if (!group) map.set(key,group = new Set());
      if (sign === 1) group.add(entry);
      else group.delete(entry);
      if (!group.size) map.delete(key);
      // Only the transition between one and two owners changes a peer's validity.
      if (dirty && group.size === (sign === 1 ? 2 : 1)) dirty.add(group.values().next().value);
    });
  }
  function refresh(entry) {
    const errors = entry.errors.slice();
    entry.keys.forEach((k,i) => {
      if (indexes[i].get(k)?.size > 1) errors[i] ||= '不能与其他行重复';
    });
    entry.issues = errors;
    if (errors.some(Boolean)) invalid.add(entry);
    else invalid.delete(entry);
    const tr = visible.get(entry);
    if (tr) paint(tr,entry);
  }
  function summarize() {
    columns.forEach((c,i) => {
      const text = (i ? '' : '合计 ') + (totals[i] ? totals[i].text() : '');
      if (summary.cells[i].textContent !== text) summary.cells[i].textContent = text;
    });
    const first = invalid.values().next().value;
    if (!first) {
      status.textContent = '';
      proxy.remove();
      return;
    }
    const i = first.issues.findIndex(Boolean);
    const message = '第 ' + (first.position + 1) + ' 行 · ' + header.cells[i].textContent + ' · ' + first.issues[i];
    status.textContent = message;
    proxy.setCustomValidity(message);
    if (!proxy.parentNode) actions.append(proxy);
  }
  function paint(tr,entry) {
    columns.forEach((c,i) => {
      const cell = tr.cells[i], field = cell.firstElementChild, message = entry.issues[i] || '';
      if (!field) {
        const text = String((c.name ? entry.row[c.name] : entry.values[i]) ?? '');
        if (cell.textContent !== text) cell.textContent = text;
      } else field.setCustomValidity(message);
      const el = field || cell;
      if (message) {
        el.setAttribute('aria-invalid','true');
        el.title = message;
      } else {
        el.removeAttribute('aria-invalid');
        el.removeAttribute('title');
      }
    });
  }
  // Large lookup tables share the catalog, with native options materialized
  // only for the picker in use. Validation always uses the complete index.
  function fillOptions(field, items, c, value, expand) {
    const choices = [new Option('—','')];
    const append = (key,item) => {
      if (item) choices.push(new Option(item[c.optionLabel || 'name'] ?? key,key));
    };
    if (expand) {
      for (const [key,item] of items) append(key,item);
    } else append(value,items.get(value));
    field.replaceChildren(...choices);
    field.value = value;
  }
  if (columns.some(c => c.source)) {
    const activate = ({target}) => {
      if (!target.matches('select[data-nb-column]')) return;
      const open = body.querySelector('select[data-nb-expanded]');
      if (target === open) return;
      if (open) {
        delete open.dataset.nbExpanded;
        const c = columns[open.dataset.nbColumn];
        fillOptions(open,catalogs.get(c.name),c,open.value,false);
      }
      const c = columns[target.dataset.nbColumn];
      const items = catalogs.get(c.name);
      if (items?.size > 200) {
        fillOptions(target,items,c,target.value,true);
        target.dataset.nbExpanded = '';
      }
    };
    body.addEventListener('pointerdown',activate,{signal});
    body.addEventListener('focusin',activate,{signal});
  }
  function create(entry) {
    const tr = document.createElement('tr');
    tr.dataset.nbRow = entry.position;
    tr.setAttribute('aria-rowindex',entry.position+2);
    columns.forEach((c,i) => {
      const cell = tr.insertCell();
      if (c.readonly || c.op) return;
      const options = c.source ? catalogs.get(c.name) : null;
      const input = document.createElement(options || c.options?.length ? 'select' : 'input');
      if (options || c.options?.length) {
        if (options) fillOptions(input,options,c,String(entry.row[c.name] ?? ''),options.size <= 200);
        else input.append(new Option('—',''),...c.options.map(v => new Option(v,v)));
        input.className = 'nb-select';
      } else {
        input.className = 'nb-input';
        input.size = 9;
        if (c.kind === 'boolean') input.type = 'checkbox';
        if (c.kind === 'date') input.type = 'date';
        if (['integer','decimal','number'].includes(c.kind)) input.inputMode = c.kind === 'integer' ? 'numeric' : 'decimal';
      }
      input.required = !!c.required && c.kind !== 'boolean';
      if (input.type === 'checkbox') input.checked = entry.values[i] === true;
      else input.value = entry.row[c.name] ?? '';
      input.dataset.nbColumn = String(i);
      input.setAttribute('aria-label', header.cells[i].textContent + ' · ' + (entry.position + 1));
      cell.append(input);
    });
    button(tr.insertCell(), '删除行', 'remove');
    paint(tr,entry);
    return tr;
  }
  function spacer(count) {
    const tr = document.createElement('tr'), cell = tr.insertCell();
    tr.setAttribute('aria-hidden','true');
    cell.colSpan = columns.length+1;
    cell.style.cssText = 'padding:0;border:0;height:' + Math.round(count*height) + 'px';
    return tr;
  }
  function render(offset = 0) {
    const windowed = config.virtual !== false && entries.length > 200 && table.parentNode;
    if (windowed && !viewport) {
      viewport = document.createElement('div');
      viewport.style.cssText = 'max-height:28rem;overflow:auto;overflow-anchor:none';
      table.before(viewport);
      viewport.append(table);
      viewport.addEventListener('scroll', () => {
        if (frame || entries.length <= 200) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const top = Math.floor(viewport.scrollTop / height);
          if (top < start+6 && start || top > start+26 && start+48 < entries.length) render(top-12);
        });
      }, {signal});
    }
    start = windowed ? Math.max(0,Math.min(entries.length-48,offset)) : 0;
    const end = windowed ? start+48 : entries.length;
    const active = document.activeElement;
    const nodes = [];
    if (start) nodes.push(spacer(start));
    for (let n=start; n<end; n++) {
      const entry = entries[n];
      if (!visible.has(entry)) visible.set(entry,create(entry));
      nodes.push(visible.get(entry));
    }
    if (end < entries.length) nodes.push(spacer(entries.length-end));
    for (const entry of visible.keys()) if (entry.position < start || entry.position >= end) visible.delete(entry);
    body.replaceChildren(...nodes);
    if (active && body.contains(active)) active.focus({preventScroll:true});
    if (!windowed && viewport) viewport.style.maxHeight = 'none';
    if (windowed) viewport.style.maxHeight = '28rem';
    if (windowed) {
      const measured = visible.get(entries[start]).getBoundingClientRect().height;
      if (measured && measured !== height) {
        height = measured;
        if (start) body.firstChild.cells[0].style.height = Math.round(start*height) + 'px';
        if (end < entries.length) body.lastChild.cells[0].style.height = Math.round((entries.length-end)*height) + 'px';
      }
    }
    table.setAttribute('aria-rowcount',entries.length+2);
  }
  function focus(entry,i) {
    if (!entry) return summary.querySelector('button')?.focus();
    if (!visible.has(entry)) render(entry.position-12);
    const tr = visible.get(entry);
    const cell = tr.cells[i];
    if (cell && !cell.firstElementChild) cell.tabIndex = -1;
    (cell?.firstElementChild || cell || tr.querySelector('input,select,button')).focus();
  }
  function reveal() {
    const first = invalid.values().next().value;
    if (first) focus(first,first.issues.findIndex(Boolean));
    return !first;
  }
  function commit() {
    published = entries.map(e => e.row);
    change(published);
    table.dispatchEvent(new CustomEvent('nb:change', {bubbles:true}));
  }
  function update(next) {
    if (next === published && next != null) return;
    published = next;
    indexes.forEach(map => { if (map) map.clear(); });
    entries.forEach(entry => entry.values.forEach((v,i) => { if (totals[i]) totals[i].add(v,-1); }));
    invalid.clear();
    visible.clear();
    entries = (next || []).map((row,position) => ({...project(row),position}));
    entries.forEach(entry => index(entry,1));
    entries.forEach(refresh);
    if (viewport) viewport.scrollTop = 0;
    render();
    summarize();
    if (!invalid.size && config.columns && next && entries.some((e,n) => columns.some(c => c.op && next[n][c.name] !== e.row[c.name]))) {
      published = entries.map(e => e.row);
      change(published);
    }
  }
  table.addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('[data-nb-column]:enabled')) return;
    const entry = entries[field.closest('tr').dataset.nbRow], c = columns[field.dataset.nbColumn];
    const raw = field.type === 'checkbox' ? field.checked : field.value;
    const dirty = new Set([entry]);
    index(entry,-1,dirty);
    const next = project({...entry.row,[c.name]:raw});
    if (next.values[field.dataset.nbColumn] != null && raw !== '') next.row[c.name] = next.values[field.dataset.nbColumn];
    Object.assign(entry,next);
    index(entry,1,dirty);
    dirty.forEach(refresh);
    summarize();
    if (!invalid.size) commit();
  }, {signal});
  table.addEventListener('click', event => {
    const btn = event.target.closest('button[data-nb-action]:enabled');
    if (!btn) return;
    const add = btn.dataset.nbAction === 'add';
    if (add && !reveal()) return;
    const i = add ? entries.length : Number(btn.closest('tr').dataset.nbRow);
    const dirty = new Set();
    if (add) {
      const blank = Object.fromEntries(columns.filter(c => !c.op).map(c => [c.name,c.value ?? (c.kind === 'boolean' ? false : '')]));
      const entry = {...project(blank),position:i};
      entries.push(entry);
      index(entry,1,dirty);
      dirty.add(entry);
    } else {
      const [entry] = entries.splice(i,1);
      index(entry,-1,dirty);
      invalid.delete(entry);
      visible.delete(entry);
      for (let n=i; n<entries.length; n++) {
        entries[n].position = n;
        visible.delete(entries[n]);
      }
    }
    dirty.forEach(refresh);
    render(add ? i : start);
    summarize();
    if (!invalid.size) commit();
    focus(entries[Math.min(i,entries.length-1)]);
  }, {signal});
  signal.addEventListener('abort', () => {
    if (frame) cancelAnimationFrame(frame);
    if (viewport?.contains(table)) viewport.replaceWith(table);
    table.replaceChildren(...original);
    if (originalCount == null) table.removeAttribute('aria-rowcount');
    else table.setAttribute('aria-rowcount',originalCount);
  }, {once:true});
  update.options = () => {
    catalogsForRows();
    const rows = entries.map(e => e.row);
    update(rows);
  };
  update.reportValidity = reveal;
  return update;
}
