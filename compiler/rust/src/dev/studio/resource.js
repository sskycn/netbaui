// Native controls shared by the local preview and generated pages.
function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text != null) node.textContent = text;
  return node;
}
function button(label, variant = '', type = 'button') {
  const node = element('button', 'nb-button ' + variant, label);
  node.type = type;
  return node;
}
function read(value, path, optional = false) {
  if (!path) return value;
  for (const key of path.split('.')) {
    if (optional && (value == null || !Object.hasOwn(value,key))) return;
    if (value == null || !Object.hasOwn(value, key)) throw new Error('请检查响应字段 ' + path);
    value = value[key];
  }
  return value;
}

function control(f, initial) {
  let choices = f.options.length ? f.options : f.kind === 'boolean' ? [true,false] : [];
  const tag = f.dictionary || choices.length ? 'select' : f.kind === 'textarea' ? 'textarea' : 'input';
  const node = element(tag, 'nb-' + tag);
  const label = element('label', 'nb-field');
  label.append(element('span', 'nb-label', f.label + (f.required ? ' *' : '')), node);
  if (tag === 'select') {
    node.add(new Option(f.placeholder || '请选择', ''));
    choices.forEach((item, i) => node.add(new Option(typeof item === 'boolean' ? item ? '是' : '否' : String(item), String(i))));
  } else if (tag === 'input') {
    node.type = ({ integer:'number', string:'text' })[f.kind] || f.kind;
    if (node.type === 'number') node.step = f.kind === 'integer' ? '1' : 'any';
  }
  if (f.placeholder && tag !== 'select') node.placeholder = f.placeholder;
  for (const key of ['min','max','minLength','maxLength']) if (f[key] != null) node[key] = f[key];
  node.required = f.required;
  if (f.writeOnly) node.autocomplete = 'new-password';
  else if (initial != null) node.value = choices.length ? String(choices.indexOf(initial)) : String(initial);
  const wrapper = element('div', 'nb-field');
  wrapper.append(label);
  if (f.help) {
    const description = element('small','nb-secondary',f.help);
    description.id = 'nb-field-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
    node.setAttribute('aria-describedby',description.id);
    wrapper.append(description);
  }
  const clear = element('input','nb-checkbox');
  clear.type = 'checkbox';
  if (f.nullable && f.place === 'body') {
    const reset = element('label', 'nb-actions');
    reset.append(clear, '设为空值 (null)');
    clear.checked = initial === null;
    node.disabled = clear.checked;
    clear.onchange = () => { node.disabled = clear.checked; node.setCustomValidity(''); };
    wrapper.append(reset);
  }
  node.oninput = () => node.setCustomValidity('');
  const start = node.value;
  const wasNull = clear.checked;
  function setChoices(items, selected) {
    choices = items.map(item=>item.value);
    node.replaceChildren(new Option(f.placeholder || '请选择',''));
    items.forEach(({label},i)=>node.add(new Option(label,String(i))));
    node.setCustomValidity('');
    if (selected != null && selected !== '') {
      const index=choices.indexOf(selected);
      if (index>=0) node.value=String(index);
    }
  }
  function value(patch) {
    if (patch && !f.required && wasNull === clear.checked && (f.dictionary ?
        clear.checked || node.value !== '' && choices[Number(node.value)] === initial : node.value === start)) return;
    if (clear.checked) return null;
    if (node.value === '') {
      if (!patch || node.type === 'number' || tag === 'select') return;
      return '';
    }
    if (tag === 'select') return choices[Number(node.value)];
    return node.type === 'number' ? node.valueAsNumber : node.value;
  }
  return { f, wrapper, node, value, clear, initial, setChoices };
}

function payload(controls, patch = false) {
  const query = Object.create(null);
  const body = Object.create(null);
  for (const { f, value } of controls) {
    const v = value(patch && f.place === 'body');
    if (v !== undefined) (f.place === 'body' ? body : query)[f.name] = v;
  }
  return { query, body:controls.some(c => c.f.place === 'body') ? body : undefined };
}

function tableColumn(c,lookups) {
  const column = { field:c.name, title:c.label, minWidth:c.width ? c.width+'px' : '6rem', align:c.align };
  if (c.width) column.width = column.minWidth;
  if (c.format === 'badge') column.render = v => v == null ? '—' : element('span','nb-badge',String(v));
  if (c.format === 'boolean') column.format = v => v === true ? '是' : v === false ? '否' : v;
  if (c.format === 'text') column.format = v => v;
  if (c.format === 'number') column.format = v => typeof v === 'number' ? v.toFixed(2) : v;
  if (c.dictionary && lookups) column.render = (v,row,cleanup) => lookups.display(c,v,row,cleanup);
  return column;
}

const mounted = new WeakMap();
export function mountResource(root, createTable, mapping, operations, can, lookups) {
  mounted.get(root)?.destroy();
  const lifetime = new AbortController();
  const { rowKey, pageKey, sizeKey, rows, total, columns, pager } = mapping;
  const list = operations.find(op => op.kind === 'list');
  const card = element('div', 'nb-card nb-card-body nb-stack');
  const toolbar = element('div', 'nb-toolbar');
  const notice = element('div', 'nb-secondary');
  notice.hidden = true;
  function notify(message) {
    notice.hidden = false;
    notice.textContent = message;
  }
  notice.setAttribute('role', 'status');
  notice.tabIndex = -1;
  const dialog = element('dialog','nb-dialog nb-dialog-sm');
  let route, active, table, target, filters = {}, destroyed = false;
  root.replaceChildren(notice, card, dialog);
  card.append(toolbar);

  function open(op, row) {
    if (dialog.open || destroyed || !can(op.id, row)) return;
    const id = row?.[rowKey];
    if (op.row && ((!Number.isSafeInteger(id) && typeof id !== 'string') || ['', '.', '..'].includes(String(id)))) {
      notify('缺少有效的行键');
      return;
    }
    // Escape restores focus before the browser dispatches the close event.
    // A quick reopen must cancel the previous request immediately.
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const { signal } = controller;
    const form = element('form','nb-form');
    const error = element('div','nb-error');
    error.setAttribute('role','alert');
    const title = op.label + (op.row ? ' · ' + String(id) : '');
    dialog.setAttribute('aria-label', title);
    form.append(element('h2','nb-heading',title));
    if (op.confirm) form.append(element('p','nb-secondary',op.confirm));
    const controls = op.fields.filter(f => f.place !== 'output').map(f =>
      control(f, op.kind === 'edit' && f.place === 'body' && !f.writeOnly ? row[f.name] : undefined));
    for (const c of controls) form.append(c.wrapper);
    const ready = lookups?.bind(controls,signal);
    const cancel = button('取消');
    cancel.onclick = () => dialog.close();
    const submit = button(op.submitLabel || (op.kind === 'delete' ? '确认删除' : op.kind === 'detail' ? '查询' : '确认'),
      op.kind === 'delete' ? 'nb-button-danger' : 'nb-button-primary', 'submit');
    const footer = element('footer', 'nb-actions');
    footer.append(cancel,submit);
    form.append(error,footer);
    mapping.upload?.(controls, signal, submit, error, read);
    dialog.replaceChildren(form);
    dialog.onclose = () => {
      if (dialog.open) return;
      controller.abort();
      active = null;
      dialog.replaceChildren();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled || signal.aborted || !dialog.open) return;
      if (ready && !ready()) return;
      if (!can(op.id, row)) { error.textContent = '当前操作不可用'; return; }
      const data = payload(controls, op.method === 'PATCH');
      if (op.method === 'PATCH' && data.body && !Object.keys(data.body).length) {
        error.textContent = '请先修改字段';
        return;
      }
      error.textContent = '';
      submit.disabled = true;
      form.setAttribute('aria-busy','true');
      try {
        const response = await op.run({ ...data, id, signal });
        if (!dialog.open || signal.aborted) return;
        if (op.kind === 'detail') {
          const item = read(response, op.result);
          const result = element('dl','nb-stack');
          for (const f of op.fields.filter(f => f.place === 'output')) {
            const dd=element('dd');
            const value=item?.[f.name];
            if (f.dictionary && lookups) dd.append(lookups.display(f,value,item,stop=>signal.addEventListener('abort',stop,{once:true})));
            else dd.textContent=String(value ?? '—');
            result.append(element('dt','nb-secondary',f.label),dd);
          }
          cancel.textContent = '关闭';
          form.replaceChildren(form.firstElementChild, result, cancel);
          cancel.focus();
          return;
        }
        dialog.close();
        notify(op.label + '成功');
        if (op.after === 'refresh' && table) {
          notice.focus();
          table.refresh();
        }
        op.onSuccess?.();
      } catch (err) {
        if (!signal.aborted && dialog.open) {
          const messages = new Set();
          for (const { f, node } of controls) {
            const message = err?.fields?.[f.name];
            if (typeof message === 'string' && message) {
              node.setCustomValidity(message);
              messages.add(f.label+' · '+message);
            }
          }
          error.textContent = [...messages].join(' · ') || err?.message || '操作失败，请重试';
          form.reportValidity();
        }
      } finally {
        submit.disabled = false;
        form.removeAttribute('aria-busy');
      }
    };
    dialog.showModal();
    route?.(op,id);
    if (op.kind === 'detail' && !controls.length && !op.confirm) form.requestSubmit();
  }

  function attachTable() {
    target = element('table','nb-table');
    card.append(target);
    const actions = operations.filter(op => op.row).map(op => ({
      label: op.label, variant: op.variant || (op.kind === 'delete' ? 'danger' : 'ghost'),
      visible: row => can(op.id, row), onClick: row => open(op, row)
    }));
    const fields = columns.map(c=>tableColumn(c,lookups));
    table = createTable(target, {
      caption: root.getAttribute('aria-label') || '数据列表',
      columns: mapping.order?.columns(fields) || fields,
      selection: mapping.bulk ? 'multiple' : 'none',
      rowKey:rowKey || undefined, actions, pagination:{ ...(pager?.pagination || {pageSize:10}), ...mapping.pagination },
      labels:{ actions:'操作', selected:'条已选', select:'选择', selectPage:'选择本页', clearSelection:'清除选择', pageSize:'每页条数', loading:'正在查询…', refreshing:'正在刷新…', empty:'暂无数据', retry:'重试',
        error:'列表加载失败，请检查请求与响应映射', previous:'上一页', next:'下一页', page:'第', total:'共', records:'条记录' },
      async dataSource(state, { signal }) {
        if (!can(list.id)) throw new Error('列表不可用');
        const { page, pageSize } = state;
        const query = { ...filters };
        mapping.order?.query(query,state.sort);
        if (pager) pager.query(query,state);
        else if (pageKey) Object.assign(query, { [pageKey]:page, [sizeKey]:pageSize });
        const result = await list.run({ query, signal });
        const values = read(result, rows);
        if (!Array.isArray(values)) throw new Error('列表路径无效');
        if (pager) return pager.result(result,values,state,read);
        if (pageKey) return { rows:values, total:read(result,total) };
        return { rows:values.slice((page-1)*pageSize, page*pageSize), total:values.length };
      }
    });
  }
  if (list && can(list.id)) {
    const inputs = list.fields.filter(f => f.name !== pageKey && f.name !== sizeKey && !mapping.order?.reserved.includes(f.name)).map(f => control(f));
    if (inputs.length) {
      const form = element('form','nb-toolbar');
      for (const c of inputs) form.append(c.wrapper);
      const ready = lookups?.bind(inputs,lifetime.signal);
      const reset = button('清空筛选','nb-button-ghost');
      const required = inputs.some(c => c.f.required);
      reset.onclick = () => {
        form.reset();
        for (const {node} of inputs) {
          node.setCustomValidity('');
          // Invalidate dependent choices, including pending remote reads.
          node.dispatchEvent(new Event('change'));
        }
        filters = {};
        if (required) {
          table?.destroy();
          table = null;
          target?.remove();
          target = null;
          notify('请填写查询条件');
          inputs.find(c=>c.f.required && !c.node.disabled)?.node.focus();
        } else {
          refresh();
        }
      };
      function refresh() {
        notice.hidden = true;
        if (!table) attachTable();
        else if (pager?.pagination.mode==='cursor') table.reset();
        else if (table.getState().page !== 1) table.setPage(1);
        else table.refresh();
      }
      form.append(button(list.label, list.variant ? 'nb-button-'+list.variant : '', 'submit'), reset);
      form.onsubmit = event => {
        event.preventDefault();
        if (ready && !ready()) return;
        filters = payload(inputs).query;
        refresh();
      };
      toolbar.append(form);
    }
    if (inputs.some(c => c.f.required)) notify('请填写查询条件');
    else attachTable();
  }
  for (const op of operations.filter(o => o !== list && !o.row && can(o.id))) {
    const trigger = button(op.label,'nb-button-'+(op.variant || 'primary'));
    trigger.onclick = () => {
      // Some browsers do not focus a clicked button. Give the native dialog
      // a return target for Escape and cancellation.
      trigger.focus({preventScroll:true});
      open(op);
    };
    toolbar.append(trigger);
  }
  mapping.bulk?.({toolbar,table:()=>table,operations,can,notify,rowKey,signal:lifetime.signal});
  route=mapping.route?.({open,operations,rowKey,dialog,signal:lifetime.signal});
  toolbar.hidden = !toolbar.childElementCount;
  const view = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      lifetime.abort();
      active?.abort();
      if (dialog.open) dialog.close();
      table?.destroy();
      lookups?.destroy();
      root.replaceChildren();
      mounted.delete(root);
    }
  };
  mounted.set(root,view);
  return view;
}
