import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { arch, cpus, platform } from 'node:os';
import { chromium } from '@playwright/test';

const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: { ...process.env, PORT: '4200' }, stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server exited'); })]);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  console.log(platform(), arch(), cpus()[0].model, 'Chromium', browser.version());
  await page.goto('http://127.0.0.1:4200/examples/minimal/');
  const results = await page.evaluate(async () => {
    const { createSelect } = await import('/dist/components/select.js');
    const { createTree } = await import('/dist/components/tree.js');
    const { createDatePicker } = await import('/dist/components/date-picker.js');
    const { createUpload } = await import('/dist/components/upload.js');
    const { createImagePreview } = await import('/dist/components/image-preview.js');
    const { landscape } = await import('/examples/advanced/image.js');
    const output = [];
    function host(tag, type) {
      const element = document.createElement(tag);
      if (type) element.type = type;
      document.body.append(element);
      return element;
    }
    async function measure(name, size, run) {
      const samples = [];
      let rendered;
      for (let i = -2; i < 9; i++) {
        const start = performance.now();
        const result = await run();
        void document.body.offsetHeight;
        const elapsed = performance.now() - start;
        if (i >= 0) samples.push(elapsed);
        rendered = result?.count;
        result?.dispose?.();
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      output.push({ name, size, medianMs: Number(samples.sort((a,b) => a - b)[4].toFixed(2)), rendered });
    }
    for (const size of [100,1000,10000]) {
      const options = Array.from({ length:size }, (_, value) => ({ value, label:'Option ' + value }));
      const select = host('select');
      await measure('Select init + open', size, () => {
        const api = createSelect(select, { options, searchable:true });
        api.open();
        return { count:document.querySelectorAll('.nb-option').length, dispose:api.destroy };
      });
      select.remove();
    }
    for (const size of [1000,10000]) {
      const nodes = Array.from({ length:size / 100 }, (_, i) => ({ id:'root-' + i,
        children:Array.from({ length:99 }, (_, j) => ({ id:i * 100 + j })) }));
      const el = host('div');
      await measure('Tree init',size, () => {
        const tree = createTree(el, { nodes });
        return { count:el.childElementCount, dispose:tree.destroy };
      });
      if (size === 10000) {
        const tree = createTree(el, { nodes });
        await measure('Tree expand + collapse',20, () => {
          for (let i = 0; i < 20; i++) { tree.expand('root-0'); tree.collapse('root-0'); }
        });
        tree.destroy();
      }
      el.remove();
    }
    const picker = createDatePicker(host('input','date'), { today:'2026-03-10' });
    await measure('Calendar open + close',20, () => {
      for (let i = 0; i < 20; i++) { picker.open(); picker.close(); }
    });
    picker.destroy();
    const files = Array.from({ length:100 }, (_, i) => new File(['data'],'sample-' + i));
    const upload = createUpload(host('input','file'), { multiple:true, upload:async file => file.name });
    await measure('Queue add + settle',files.length, async () => {
      upload.add(files);
      upload.start();
      while (upload.isPending()) await Promise.resolve();
      if (upload.getResults().length !== files.length) throw Error('Missing results');
      return { dispose:upload.clear };
    });
    upload.destroy();
    const trigger = host('button');
    const images = [landscape('demo','#336699')];
    await measure('Preview create + open + destroy',20, () => {
      for (let i = 0; i < 20; i++) {
        const preview = createImagePreview(trigger, { images });
        preview.open();
        preview.destroy();
      }
    });
    return output;
  });
  console.table(results);
} finally {
  server.kill();
  await browser?.close();
}
