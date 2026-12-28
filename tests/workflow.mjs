// Runs in an isolated browser document against ordinary production modules.
export async function workflow(count) {
  const { createListPage, createDetailPage, createFormPage } = await import('/dist/netbaui-pages-core.js');
  const { createSelect } = await import('/dist/components/select.js');
  const { dialog } = await import('/dist/components/dialog.js');
  const list = document.createElement('main');
  const detail = document.createElement('aside');
  const modal = document.createElement('dialog');
  document.body.replaceChildren(list, detail, modal);
  const before = document.querySelectorAll('*').length;
  const data = Array.from({ length: 24 }, (_,id) => ({ id, name: 'Device ' + id, active: id % 2 === 0 }));
  const columns = [{ field:'name', searchable:true }, { field:'active', filter:'boolean' }];
  let saves = 0, checks = 0;
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    const page = createListPage(list, { table:{ columns, data, rowKey:'id', selection:'single', pagination:{pageSize:5} } });
    if (createListPage(list) !== page) throw Error('Duplicate list');
    await page.table.setSearch('Device');
    await page.table.setFilter('active', true);
    await page.table.setPage(2);
    list.querySelector('tbody input').click();
    const [row] = page.table.getSelectedRows();
    if (row.id !== 10) throw Error('Invalid selection');
    const record = createDetailPage(detail, { sections:[{fields:[{field:'name',label:'Name'}]}], data:row });
    const panel = dialog.init(modal);
    panel.open();
    const editor = createFormPage(modal, { data:row, form:{
      fields:[{name:'name', required:true, rules:{ async validate(value) { checks++; return value.length > 0; } }}],
      async onSubmit(values) { saves++; row.name = values.name; }
    } });
    editor.form.setValue('name','Device edited ' + i);
    const [saved, duplicate] = await Promise.all([editor.form.submit(), editor.form.submit()]);
    if (!saved || duplicate || saves !== i+1 || checks !== saves) throw Error('Invalid save');
    panel.close();
    editor.destroy();
    panel.destroy();
    await page.refresh();
    if (page.getState().total !== 12 || !list.textContent.includes(row.name)) throw Error('Invalid refresh');
    record.destroy();
    page.destroy();
    page.destroy();
    const field = document.createElement('select');
    list.append(field);
    const select = createSelect(field, { options:[{value:0},{value:1}] });
    select.setValue(i%2);
    select.open();
    select.close();
    select.destroy();
    field.remove();
    if (modal.open || document.querySelectorAll('*').length !== before) throw Error('Residual DOM');
  }
  return { saves, checks, ms: performance.now()-start };
}
