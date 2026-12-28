import { test, expect } from '@playwright/test';
import { workflow } from './workflow.mjs';

test.use({ javaScriptEnabled:true });

for (const n of [10,100]) test('list, detail and asynchronous editor lifecycle × ' + n, async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/examples/minimal/');
  const { saves, checks } = await page.evaluate(workflow, n);
  expect([saves,checks,errors]).toEqual([n,n,[]]);
});

test('public entries compose with native fields, server errors and controllable remote paging', async ({ page }) => {
  await page.goto('/examples/minimal/');
  expect(await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const { createForm } = await import('/dist/components/form.js');
    const { createMenu, createMasterDetail } = await import('/dist/netbaui-layout-core.js');
    const { createUpload } = await import('/dist/components/upload.js');
    const { createDateRangePicker } = await import('/dist/components/date-range-picker.js');
    const make = (tag, parent = document.body) => parent.appendChild(document.createElement(tag));
    const data = [{name:'A'},{name:'B'}];
    const node = make('table');
    const columns = [{field:'name'}];
    const remote = createTable(node,{columns,pagination:{pageSize:1},
      dataSource:async ({page,pageSize}) => ({rows:data.slice((page-1)*pageSize,page*pageSize),total:data.length})});
    await remote.setPage(2);
    const form = make('form');
    const input = make('input',form);
    input.name = 'name';
    input.required = true;
    const api = createForm(form, { onSubmit(values,{setErrors}) { setErrors({name:'Unavailable'}); } });
    api.load(data[0]);
    const saved = await api.submit();
    const start = make('input'), end = make('input');
    start.type = end.type = 'date';
    const dates = createDateRangePicker(start, {end});
    dates.setValue({start:'2024-02-29',end:'2024-03-01'});
    const menu = createMenu(make('nav'), { items:[{id:0,label:'Group',children:[{id:1,label:'One',href:'#one'}]}] });
    menu.setActive(1);
    const host = make('main');
    host.className = 'nb-master-detail';
    const view = createMasterDetail(host);
    view.select(1);
    const file = make('input');
    file.type = 'file';
    const upload = createUpload(file,{upload:async item => item.name});
    upload.add([new File(['a'],'data.txt')]);
    upload.start();
    await Promise.resolve();
    const result = [node.tBodies[0].textContent,saved,api.getErrors().name,dates.getValue(),
      menu.getActive(),view.getSelected(),upload.getResults()];
    for (const handle of [remote,api,dates,menu,view,upload]) handle.destroy();
    return result;
  })).toEqual(['B',false,'Unavailable',{start:'2024-02-29',end:'2024-03-01'},1,1,['data.txt']]);
});
