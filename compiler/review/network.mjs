// Cold contexts and repeat navigations on a cacheable uncompressed loopback origin.
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { once } from 'node:events';
import { inside } from '../src/paths.mjs';
const root = resolve(process.argv[2] || 'test-results/compiler-review');
const mime = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'};
let requests;
const server = createServer(async (req,res) => {
  try {
    const file = resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if (!inside(root,file) || !mime[extname(file)]) throw Error();
    const data = await readFile(file);
    requests.push([file,data.length]);
    res.writeHead(200,{'content-type':mime[extname(file)],'cache-control':file.endsWith('.html')?'no-store':'public, max-age=600'}).end(data);
  } catch { res.writeHead(404).end(); }
}).listen(0,'127.0.0.1');
await once(server,'listening');
const browser = await chromium.launch();
const report = {};
const median = values => +values.sort((a,b) => a-b)[Math.floor(values.length/2)].toFixed(2);
const agri = ['agri/index.html','agri/farms.html','agri/farm.html','agri/devices.html','agri/settings.html'];
try {
  for (const variant of ['baseline','full','page','preset','shared','guide']) {
    const cases = [[...agri],['interactive.html'],['select.html'],['index.html'],['native.html'],['static/index.html','static/about.html']];
    const data = report[variant] = {};
    for (const paths of cases) {
      const samples = {};
      for (let i=0;i<6;i++) {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror',e => errors.push(e.message));
        page.on('response',r => { if (r.status() >= 400) errors.push(r.url()); });
        for (const [step,path] of [...paths,paths[0]].entries()) {
          requests = [];
          await page.goto('http://127.0.0.1:'+server.address().port+'/'+variant+'/'+path);
          if (errors.length) throw Error(errors.join(', '));
          const ready = await page.evaluate(() => {
            const nav = performance.getEntriesByType('navigation')[0];
            return {domMs:nav.domContentLoadedEventEnd,modulesMs:nav.domContentLoadedEventEnd-nav.domInteractive,
              wire:performance.getEntriesByType('resource').reduce((s,r)=>s+r.transferSize,nav.transferSize)};
          });
          if (!i) continue;
          const key = step === paths.length ? 'repeat' : path;
          const values = samples[key] ??= {};
          for (const [k,v] of Object.entries({...ready,requests:requests.length,bytes:requests.reduce((s,r)=>s+r[1],0),
            js:requests.filter(([file])=>file.endsWith('.js')).length})) (values[k] ??= []).push(v);
        }
        await page.close();
      }
      for (const row of Object.values(samples)) for (const key in row) row[key] = median(row[key]);
      data[paths[0]] = samples;
    }
  }
  console.log(JSON.stringify(report,null,2));
} finally { await browser.close(); server.close(); }
