import { aggregate, convert, product } from './values.js';

// Bind an array state to native table controls. Rows outside the editor
// retain their identity. A parent fieldset can lock the whole transaction.
export function detailRows(table, config, change, signal) {
  const [label, quantity, price] = config.key.split(',').map(k => k.trim());
  const precision = config.precision ?? 2;
  const original = [...table.childNodes];
  const head = document.createElement('thead'), body = document.createElement('tbody');
  const foot = document.createElement('tfoot');
  table.replaceChildren(head, body, foot);
  const header = head.insertRow();
  for (const title of [config.label || label, '数量', '单价', '小计', '操作']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    header.append(th);
  }
  const summary = foot.insertRow();
  summary.insertCell().textContent = '合计';
  summary.cells[0].colSpan = 3;
  const total = summary.insertCell();
  let rows = [];
  const amount = row => product(row[quantity], row[price], precision);
  function sum() {
    total.textContent = aggregate(rows.map(amount), 'sum', {precision, exact:true, invalid:'error'});
  }
  function button(cell, title, action) {
    const el = document.createElement('button');
    el.className = 'nb-button nb-button-sm';
    el.type = 'button';
    el.textContent = title;
    el.dataset.nbAction = action;
    cell.append(el);
  }
  if (!config.fixed) button(summary.insertCell(), '新增行', 'add');
  function update(next) {
    if (next === rows) return;
    rows = next || [];
    body.replaceChildren();
    for (const [index, row] of rows.entries()) {
      const tr = body.insertRow();
      for (const [i, field] of [label, quantity, price].entries()) {
        const cell = tr.insertCell();
        if (config.fixed && i !== 1) {
          cell.textContent = row[field];
          continue;
        }
        const input = document.createElement('input');
        input.className = 'nb-input';
        input.required = true;
        input.size = 9;
        input.value = row[field] ?? '';
        if (i) input.inputMode = i === 1 ? 'numeric' : 'decimal';
        input.dataset.nbColumn = String(i);
        input.setAttribute('aria-label', header.cells[i].textContent + ' · ' + (index + 1));
        cell.append(input);
      }
      tr.insertCell().textContent = amount(row);
      button(tr.insertCell(), '删除行', 'remove');
    }
    sum();
  }
  function commit(next) {
    change(next);
    table.dispatchEvent(new CustomEvent('nb:change', {bubbles:true}));
  }
  table.addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('input[data-nb-column]:enabled')) return;
    const tr = field.closest('tr'), index = tr.sectionRowIndex;
    const column = Number(field.dataset.nbColumn);
    const key = [label, quantity, price][column];
    const rules = [{kind:'string'}, {kind:'integer', min:1}, {kind:'decimal', min:0}];
    try {
      const value = convert(field.value.trim(), {name:key, required:true, ...rules[column]});
      const row = {...rows[index], [key]:value};
      const next = rows.slice();
      next[index] = row;
      tr.cells[3].textContent = amount(row);
      rows = next;
      sum();
      field.setCustomValidity('');
      field.removeAttribute('aria-invalid');
      commit(next);
    } catch {
      field.setCustomValidity(['请填写名称', '请输入正整数', '请输入非负单价'][column]);
      field.setAttribute('aria-invalid', 'true');
    }
  }, {signal});
  table.addEventListener('click', event => {
    const btn = event.target.closest('button[data-nb-action]:enabled');
    if (!btn) return;
    const i = btn.closest('tr').sectionRowIndex;
    const add = btn.dataset.nbAction === 'add';
    const invalid = [...body.querySelectorAll('input:invalid')].find(el => add || el.closest('tr').sectionRowIndex !== i);
    if (invalid) return invalid.reportValidity();
    const next = add ? [...rows, {[label]:'', [quantity]:1, [price]:'0'}] : rows.filter((_, n) => n !== i);
    update(next);
    commit(next);
    (body.rows[add ? next.length-1 : Math.min(i,next.length-1)]?.querySelector('input') || summary.querySelector('button'))?.focus();
  }, {signal});
  signal.addEventListener('abort', () => table.replaceChildren(...original), {once:true});
  return update;
}
