import { aggregate, calculate, compareField, convert } from './values.js';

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

// Calculate in declaration order. Never mutate caller-owned rows or serialize
// the implicit subtotal in the old three-column contract.
function projectRow(row, columns, precision) {
  const next = {...row};
  for (const c of columns) {
    if (!c.op || !c.name) continue;
    const left = next[c.left], right = next[c.right];
    next[c.name] = left == null || left === '' || (c.op !== 'copy' && (right == null || right === ''))
      ? null : calculate(c.op, left, right, c.precision ?? precision);
  }
  return next;
}

export function detailRows(table, config, change, signal) {
  const columns = config.columns || preset(config), precision = config.precision ?? 2;
  const original = [...table.childNodes];
  const head = document.createElement('thead'), body = document.createElement('tbody');
  const foot = document.createElement('tfoot');
  table.replaceChildren(head, body, foot);
  const header = head.insertRow(), summary = foot.insertRow();
  for (const c of [...columns, {label:'操作'}]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = c.label || c.name;
    header.append(th);
    summary.insertCell();
  }
  let rows = [];
  const valueOf = (row, c) => c.name ? row[c.name] : calculate(c.op, row[c.left], row[c.right], precision);
  function drawValues(tr, row) {
    columns.forEach((c,i) => {
      if (c.readonly || c.op) tr.cells[i].textContent = valueOf(row,c) ?? '';
    });
  }
  function validate() {
    let valid = true;
    columns.forEach((c,i) => {
      if (c.total) {
        const sum = aggregate(rows.map(row => valueOf(row,c)), 'sum', {precision:c.precision ?? precision, exact:true, invalid:'error'});
        summary.cells[i].textContent = (i ? '' : '合计 ') + sum;
      } else if (!i) summary.cells[i].textContent = '合计';
      if (c.op || c.readonly) return;
      const seen = c.unique && new Set();
      const compare = c.atMost && compareField(c.kind === 'integer' ? 'decimal' : c.kind);
      rows.forEach((row,n) => {
        const field = body.rows[n].cells[i].firstChild;
        let error = field.dataset.nbError || '';
        const value = row[c.name];
        if (value != null && value !== '') {
          const key = c.unique && c.kind === 'decimal' ? aggregate([value],'sum',{exact:true}) : value;
          if (seen && seen.has(key)) error ||= '不能与其他行重复';
          if (seen) seen.add(key);
          if (compare && row[c.atMost] != null && compare(value,row[c.atMost]) > 0) error ||= '不能大于 ' + c.atMost;
        }
        field.setCustomValidity(error);
        if (error || !field.validity.valid) {
          field.setAttribute('aria-invalid','true');
          valid = false;
        } else field.removeAttribute('aria-invalid');
      });
    });
    return valid;
  }
  function button(cell, title, action) {
    const el = document.createElement('button');
    el.className = 'nb-button nb-button-sm';
    el.type = 'button';
    el.textContent = title;
    el.dataset.nbAction = action;
    cell.append(el);
  }
  if (!config.fixed) button(summary.cells[columns.length], '新增行', 'add');
  function update(next) {
    if (next === rows) return;
    rows = (next || []).map(row => projectRow(row, columns, precision));
    body.replaceChildren();
    for (const [index, row] of rows.entries()) {
      const tr = body.insertRow();
      columns.forEach((c,i) => {
        const cell = tr.insertCell();
        if (c.readonly || c.op) return;
        const input = document.createElement(c.options?.length ? 'select' : 'input');
        if (c.options?.length) {
          input.append(new Option('—',''), ...c.options.map(v => new Option(v,v)));
          input.className = 'nb-select';
        } else {
          input.className = 'nb-input';
          input.size = 9;
          if (c.kind === 'boolean') input.type = 'checkbox';
          if (c.kind === 'date') input.type = 'date';
          if (['integer','decimal','number'].includes(c.kind)) input.inputMode = c.kind === 'integer' ? 'numeric' : 'decimal';
        }
        input.required = !!c.required;
        if (input.type === 'checkbox') input.checked = row[c.name] === true;
        else input.value = row[c.name] ?? '';
        input.dataset.nbColumn = String(i);
        input.setAttribute('aria-label', header.cells[i].textContent + ' · ' + (index + 1));
        cell.append(input);
      });
      drawValues(tr,row);
      button(tr.insertCell(), '删除行', 'remove');
    }
    validate();
    if (config.columns && next && rows.some((r,i) => columns.some(c => c.op && next[i][c.name] !== r[c.name]))) change(rows);
  }
  function commit() {
    change(rows);
    table.dispatchEvent(new CustomEvent('nb:change', {bubbles:true}));
  }
  table.addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('[data-nb-column]:enabled')) return;
    const tr = field.closest('tr'), index = tr.sectionRowIndex;
    const c = columns[Number(field.dataset.nbColumn)];
    try {
      const value = convert(field.type === 'checkbox' ? field.checked : field.value.trim(), c);
      const row = projectRow({...rows[index], [c.name]:value}, columns, precision);
      drawValues(tr,row);
      rows = rows.slice();
      rows[index] = row;
      delete field.dataset.nbError;
    } catch {
      field.dataset.nbError = '请检查' + (c.label || c.name);
    }
    if (validate()) commit();
  }, {signal});
  table.addEventListener('click', event => {
    const btn = event.target.closest('button[data-nb-action]:enabled');
    if (!btn) return;
    const i = btn.closest('tr').sectionRowIndex;
    const add = btn.dataset.nbAction === 'add';
    const invalid = [...body.querySelectorAll(':invalid')].find(el => add || el.closest('tr').sectionRowIndex !== i && el.dataset.nbError);
    if (invalid) return invalid.reportValidity();
    const blank = Object.fromEntries(columns.filter(c => !c.op).map(c => [c.name, c.value ?? (c.kind === 'boolean' ? false : '')]));
    update(add ? [...rows, blank] : rows.filter((_, n) => n !== i));
    commit();
    (body.rows[add ? rows.length-1 : Math.min(i,rows.length-1)]?.querySelector('input,select') || summary.querySelector('button'))?.focus();
  }, {signal});
  signal.addEventListener('abort', () => table.replaceChildren(...original), {once:true});
  return update;
}
