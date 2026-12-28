// Run the same browser probe against any checkout with dist already built.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: resolve(process.argv[2] || '.'), env: { ...process.env, PORT:'4197' }, stdio:['ignore','pipe','inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout,'data'), once(server,'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport:{ width:1280, height:900 } });
  await page.goto('http://127.0.0.1:4197/examples/minimal/');
  const report = await page.evaluate(async () => {
    const { createTable } = await import('/dist/components/table.js');
    const { generate, columns } = await import('/examples/data/large/rows.js');
    const table = document.createElement('table');
    document.body.replaceChildren(table);
    const data = generate(100000);
    let broken = false;
    const fields = columns.map(c => c.field === 'active' ? { ...c, filter:{
      type:'boolean', predicate(value,wanted) {
        if (broken) throw Error('probe');
        return value === wanted;
      }
    } } : c);
    const api = createTable(table,{ data, columns:fields, selection:'multiple', rowKey:'id' });
    await api.setFilter('active',true);
    const paging = [], recovery = [];
    for (let round=-5;round<21;round++) {
      void table.offsetHeight;
      const start = performance.now();
      for (let i=0;i<40;i++) {
        api.setPage(2-i%2);
        void table.offsetHeight;
      }
      const elapsed = (performance.now()-start)/40;
      broken = true;
      if (await api.refresh() || api.getState().status !== 'error') throw Error('Expected failure');
      void table.offsetHeight;
      broken = false;
      const retry = performance.now();
      const success = await api.refresh();
      void table.offsetHeight;
      const recovered = performance.now()-retry;
      if (!success || api.getState().status !== 'ready' || table.tBodies[0].rows.length !== 20) throw Error('Recovery failed');
      if (round >= 0) { paging.push(elapsed); recovery.push(recovered); }
    }
    api.destroy();
    const summary = items => {
      items.sort((a,b)=>a-b);
      return { medianMs:items[10], p95Ms:items[19] };
    };
    return { paging:summary(paging), recovery:summary(recovery) };
  });
  console.log(JSON.stringify(report));
} finally {
  server.kill();
  await browser?.close();
}
