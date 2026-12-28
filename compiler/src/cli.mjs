#!/usr/bin/env node
import { mkdirSync, writeFileSync, lstatSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { project, analyze, version } from './index.mjs';
import { watchProject, preview } from './dev.mjs';

const help = `NetbaUI optional HTML compiler
  netbaui init
  netbaui compile src/index.html -o dist/index.html
  netbaui build | check | analyze | watch | dev
  --config FILE  --src DIR  --out-dir DIR  --pages DIR  --base /path/
  --asset-mode auto|full  --minify  --manual  --manifest  --strict
  --optimize  --html-mode readable|compact  --css-mode full|shared|page  --js-mode modules|shared
  --host HOST  --port NUMBER  --help  --version
Use --no-minify, --no-manifest, --no-manual or --no-strict to override JSON.`;
function init() {
  const files = {
    'netbaui.config.json': '{\n  "src": "src",\n  "pages": "pages",\n  "outDir": "dist"\n}\n',
    'src/pages/index.html': '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Welcome</title></head>\n<body><nb-card title="Welcome"><nb-button variant="primary">Start</nb-button></nb-card></body></html>\n'
  };
  for (const path of ['src','netbaui.config.json']) {
    if (lstatSync(path,{throwIfNoEntry:false})) throw Error('NB5001 Refusing to replace ' + path);
  }
  mkdirSync('src/pages',{recursive:true});
  for (const [path,data] of Object.entries(files)) writeFileSync(path,data,{flag:'wx'});
}
function report(error, result) {
  if (error) return console.error(error.message);
  for (const warning of result.warnings) console.warn(warning.message);
  console.log('Verified ' + result.manifest.pages.length + ' pages, compiled ' + result.rebuilt.length);
}
async function main() {
  const str = {type:'string'}, flag = {type:'boolean'};
  const {values,positionals:[command,input,...rest]} = parseArgs({
    allowPositionals:true,allowNegative:true,options:{
      help:{...flag,short:'h'},version:{...flag,short:'v'},config:str,src:str,pages:str,'out-dir':str,
      output:{...str,short:'o'},base:str,'asset-mode':str,host:str,port:str,minify:flag,
      manifest:flag,strict:flag,manual:flag,optimize:flag,'html-mode':str,'css-mode':str,'js-mode':str
    }
  });
  if (values.version) return console.log(version);
  if (values.help || !command) return console.log(help);
  if (rest.length || (command === 'compile' ? !input : input || values.output) ||
      !['init','compile','check','build','watch','dev','analyze'].includes(command)) throw Error(help);
  if (command === 'init') return init();
  const args = Object.fromEntries(Object.entries(values).map(([k,v]) => [k.replace(/-([a-z])/g,(_,c) => c.toUpperCase()),v]));
  if (args.port != null) args.port = Number(args.port);
  const app = project({...args,input});
  if (command === 'watch' || command === 'dev') {
    const watcher = watchProject(app,report);
    let server;
    function stop() {
      watcher.close();
      server?.close();
    }
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
    if (command === 'dev') {
      server = preview(app.config);
      server.on('error',error => { stop(); console.error(error.message); process.exitCode = 1; });
      server.on('listening',() => console.log('http://' + app.config.host + ':' + app.config.port + (app.config.base || '/')));
    }
    return;
  }
  const result = await app.build({check:command === 'check' || command === 'analyze'});
  report(null,result);
  if (command === 'analyze') console.log(analyze(result.manifest));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
