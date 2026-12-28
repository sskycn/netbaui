import { watch, createReadStream, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, extname } from 'node:path';
import { inside } from './html.mjs';

export function watchProject(app, report, delay = 90) {
  let timer, closed = false, running = false;
  const changes = new Set();
  function schedule() {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(rebuild,delay);
  }
  async function rebuild(initial = false) {
    if (closed || running) return;
    running = true;
    const names = [...changes];
    changes.clear();
    try {
      const result = await app.build({changes:initial || names.includes(null) ? undefined : names});
      if (!closed) report(null,result);
    } catch (error) {
      if (!closed) report(error);
    } finally {
      running = false;
      if (changes.size) schedule();
    }
  }
  const watcher = watch(app.config.src,{recursive:true},(_,name) => {
    changes.add(name || null);
    schedule();
  });
  watcher.on('error',report);
  const ready = rebuild(true);
  return {ready,close() { closed = true; clearTimeout(timer); watcher.close(); }};
}

const mime = { '.html':'text/html', '.htm':'text/html', '.css':'text/css', '.js':'text/javascript',
  '.mjs':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.woff2':'font/woff2', '.json':'application/json' };
export function preview({outDir,base,host,port}) {
  const server = createServer((req,res) => {
    try {
      const path = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if (!path.startsWith(base || '/')) throw Error();
      const name = path.slice((base || '/').length) + (path.endsWith('/') ? 'index.html' : '');
      const file = resolve(outDir,name);
      if (!inside(outDir,file) || realpathSync(file) !== file || !statSync(file).isFile()) throw Error();
      res.writeHead(200,{'Content-Type':mime[extname(file)] ?? 'application/octet-stream','Cache-Control':'no-store'});
      createReadStream(file).on('error',() => res.destroy()).pipe(res);
    } catch { res.writeHead(404).end('Missing output. Check the build diagnostics.'); }
  });
  return server.listen(port,host);
}
