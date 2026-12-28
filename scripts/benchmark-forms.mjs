import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { arch, cpus, platform } from 'node:os';
import { chromium } from '@playwright/test';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: { ...process.env, PORT: '4199' }, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  console.log(platform(), arch(), cpus()[0].model, 'Chromium', browser.version());
  await page.goto('http://127.0.0.1:4199/examples/minimal/');
  const results = await page.evaluate(async () => {
    const { createForm } = await import('/dist/components/form.js');
    const { discover } = await import('/dist/form/fields.js');
    const results = [];
    for (const count of [10, 50, 100, 500]) {
      const times = {};
      const record = Object.fromEntries(Array.from({ length: count }, (_, i) => ['f' + i, i]));
      const next = Object.fromEntries(Array.from({ length: count }, (_, i) => ['f' + i, count - i]));
      const batch = 20;
      const forms = Array.from({ length: batch }, () => {
        const form = document.createElement('form');
        for (let i = 0; i < count; i++) {
          const input = document.createElement('input');
          input.name = 'f' + i;
          input.type = i % 2 ? 'text' : 'number';
          input.required = true;
          form.append(input);
        }
        document.body.append(form);
        return form;
      });
      for (let run = -2; run < 9; run++) {
        async function measure(key, action) {
          const start = performance.now();
          for (let i = 0; i < batch; i++) await action(i);
          const value = (performance.now() - start) / batch;
          if (run >= 0) (times[key] ??= []).push(value);
        }
        const apis = [];
        await measure('discover', i => discover(forms[i]));
        await measure('init', i => { apis[i] = createForm(forms[i]); });
        await measure('setValues', i => apis[i].setValues(record));
        await measure('getValues', i => apis[i].getValues());
        await measure('load', i => apis[i].load(next));
        await measure('validate', async i => {
          if (!await apis[i].validate()) throw Error('Expected a valid form');
        });
        await measure('isDirty', i => apis[i].isDirty());
        for (const api of apis) api.setValue('f0', 1000);
        await measure('reset', i => apis[i].reset());
        await measure('destroy', i => apis[i].destroy());
        for (const form of forms) form.reset();
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      results.push({ count, ...Object.fromEntries(Object.entries(times).map(([key, samples]) =>
        [key, Number(samples.sort((a, b) => a - b)[4].toFixed(3))])) });
      for (const form of forms) form.remove();
    }
    return results;
  });
  console.table(results);
} finally {
  server.kill();
  await browser?.close();
}
