import { watch, watchFile, unwatchFile, createReadStream, existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, extname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { inside } from './paths.mjs';

// FSEvents can miss a save while a recursive watch starts. Compare file
// identities around the first build only, without following links or polling.
function sourceStamp(root) {
  try {
    return readdirSync(root,{recursive:true,withFileTypes:true})
      .filter(entry => !entry.isDirectory()).map(entry => {
        const file = resolve(entry.parentPath,entry.name);
        const {ino,mtimeNs,ctimeNs} = lstatSync(file,{bigint:true});
        return [file,ino,mtimeNs,ctimeNs];
      });
  } catch {
    // A concurrent rename can invalidate a directory listing. Recheck in the builder.
    return null;
  }
}

export function watchProject(app, report, delay = 90) {
  let timer, closed = false, running = false;
  const mac = process.platform === 'darwin';
  let startup;
  const changes = new Set();
  function schedule() {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(rebuild,delay);
  }
  async function rebuild(initial = false) {
    if (closed || running || (!initial && !changes.size)) return;
    running = true;
    const before = startup;
    startup = undefined;
    // A recursive watcher can report only the vanished temporary file of
    // an atomic save. In that case the destination is unknown. Fall back
    // to a rescan instead of publishing the previous page as up to date.
    const names = [...changes];
    changes.clear();
    try {
      const rescan = initial || names.some(name => !name || !existsSync(resolve(root,name)));
      const result = await app.build({changes:rescan ? undefined : names});
      if (!closed) report(null,result);
    } catch (error) {
      if (!closed) report(error);
    } finally {
      running = false;
      if (!closed && root !== app.config.src) {
        watcher.close();
        watcher = observeSource();
        changes.add(null);
      } else if (!closed && before !== undefined && (!before || !isDeepStrictEqual(before,sourceStamp(root)))) {
        changes.add(null);
      }
      if (changes.size) schedule();
    }
  }
  let root;
  function observeSource() {
    root = app.config.src;
    const source = watch(root,{recursive:true},(_,name) => {
      changes.add(name || null);
      schedule();
    }).on('error',error => { if (!closed) report(error); });
    if (mac) startup = sourceStamp(root);
    return source;
  }
  let watcher = observeSource();
  const file = app.config.configFile;
  // Editors replace the file atomically. Poll only this one path, including
  // when it is initially absent, without watching build outputs in its parent.
  function changed(current,previous) {
    if (!current.nlink && !previous.nlink) return;
    changes.add(null);
    schedule();
  }
  if (file) watchFile(file,{interval:100},changed);
  const ready = new Promise(resolve => setImmediate(resolve)).then(() => rebuild(true));
  function close() {
    if (closed) return;
    closed = true;
    startup = undefined;
    clearTimeout(timer);
    watcher.close();
    if (file) unwatchFile(file,changed);
    app.dispose?.();
  }
  return {ready,close};
}

const mime = { '.html':'text/html', '.htm':'text/html', '.css':'text/css', '.js':'text/javascript',
  '.mjs':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.woff2':'font/woff2', '.json':'application/json' };
export function preview(config) {
  const server = createServer((req,res) => {
    try {
      const {outDir,base} = config;
      const path = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if (!path.startsWith(base || '/')) throw Error();
      const name = path.slice((base || '/').length) + (path.endsWith('/') ? 'index.html' : '');
      const file = resolve(outDir,name);
      if (!inside(outDir,file) || realpathSync(file) !== file || !statSync(file).isFile()) throw Error();
      res.writeHead(200,{'Content-Type':mime[extname(file)] ?? 'application/octet-stream','Cache-Control':'no-store'});
      createReadStream(file).on('error',() => res.destroy()).pipe(res);
    } catch { res.writeHead(404).end('Missing output. Check the build diagnostics.'); }
  });
  return server.listen(config.port,config.host);
}
