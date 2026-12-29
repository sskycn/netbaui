// Generate isolated browser fixtures and storage inventories from either checkout.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { parse } from './dom.mjs';

const root = resolve(process.argv[2] || '.');
const output = resolve(process.argv[3] || 'test-results/compiler-review');
const {project, version} = await import(pathToFileURL(join(root,'compiler/src/index.mjs')));
const report = {version};
const config = join(root,'compiler/examples/netbaui.config.json');
const variants = version === '0.7.0' ? {baseline:{}} : {
  full:{}, preset:{optimize:true}, page:{optimize:true,cssMode:'page'},
  shared:{optimize:true,jsMode:'shared'},
  guide:{optimize:true,cssMode:'page',jsMode:'shared',base:'/guide/'}
};
const minimal = join(output,'minimal-source');
mkdirSync(minimal,{recursive:true});
writeFileSync(join(minimal,'index.html'),'<!doctype html><html><head><title>Demo</title></head><body><nb-button>Save</nb-button></body></html>');
function inventory(outDir,manifest) {
  const files = new Map();
  for (const {path,bytes} of manifest.files) {
    const data = readFileSync(join(outDir,path));
    const type = path.endsWith('.js') ? 'js' : path.endsWith('.html') ? 'html' : path.endsWith('.css') ? 'css' : 'other';
    const info = {raw:bytes,gzip:gzipSync(data).length,brotli:brotliCompressSync(data).length,[type]:bytes,
      init:path.endsWith('.init.js') ? bytes : 0,options:path.endsWith('.options.js') ? bytes : 0};
    if (type === 'html') {
      Object.assign(info,{elements:0,depth:0,attributes:0,classes:0,emptyRegions:0});
      function count(node,depth) {
        if (node.tagName) {
          info.elements++;
          info.depth = Math.max(info.depth,++depth);
          info.attributes += node.attrs.length;
          const classes = node.attrs.find(a => a.name === 'class')?.value.split(/\s+/) ?? [];
          info.classes += classes.length;
          if (classes.some(c => /^nb-(card|drawer)-(body|header|footer)$/.test(c)) && !node.childNodes.length) info.emptyRegions++;
        }
        for (const child of node.childNodes ?? []) count(child,depth);
      }
      count(parse(data.toString()),0);
    }
    files.set(path,info);
  }
  function group(pages) {
    const paths = new Set(pages.flatMap(p => [p.html,...Object.keys(p.assets)]));
    const stats = {files:paths.size};
    for (const path of paths) for (const [key,value] of Object.entries(files.get(path))) {
      stats[key] = key === 'depth' ? Math.max(stats[key] ?? 0,value) : (stats[key] ?? 0)+value;
    }
    return stats;
  }
  const result = {site:group(manifest.pages)};
  for (const prefix of ['static/','agri/']) result[prefix] = group(manifest.pages.filter(p => p.html.startsWith(prefix)));
  for (const page of manifest.pages) result[page.html] = group([page]);
  return result;
}
for (const [name,options] of Object.entries(variants)) {
  const outDir = join(output,name);
  const {manifest} = await project({config,outDir,...options}).build();
  report[name] = inventory(outDir,manifest);
  const dir = join(output,'minimal-'+name);
  const single = await project({cwd:output,src:minimal,input:join(minimal,'index.html'),outDir:dir,minify:true,...options}).build();
  report[name].minimal = inventory(dir,single.manifest).site;
}
console.log(JSON.stringify(report,null,2));
