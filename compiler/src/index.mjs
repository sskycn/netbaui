import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, dirname, basename, extname } from 'node:path';
import { compose, output, fail, inside } from './html.mjs';
import { expandComponents } from './components.mjs';
import { assets, version } from './assets.mjs';
import { publish, hash, validateDirectories } from './output.mjs';

export { version };
export { definitions } from './components.mjs';
const defaults = {
  src:'src', outDir:'dist', pages:'pages', layouts:'layouts', components:'components', assets:'assets',
  base:'', assetMode:'auto', minify:false, strict:true, manual:false, manifest:false,
  modules:[], extra:[], depth:32, maxBytes:8388608, host:'127.0.0.1', port:4177
};
function invalid(message) { fail(null,'NB5002',message); }
function readConfig(file) {
  try {
    const value = JSON.parse(readFileSync(file,'utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (error) { invalid('Cannot read JSON configuration: ' + error.message); }
  invalid('Configuration must be a JSON object');
}
function configure({cwd = process.cwd(), config, input, output: dest, ...cli}) {
  const file = resolve(realpathSync(cwd),config ?? 'netbaui.config.json');
  const root = dirname(file);
  const options = { ...defaults, ...(config || existsSync(file) ? readConfig(file) : {}), ...cli };
  for (const [key,value] of Object.entries(options)) {
    if (!Object.hasOwn(defaults,key) || typeof value !== typeof defaults[key]) invalid('Unsupported option or type: ' + key);
  }
  if (!['full','auto'].includes(options.assetMode)) invalid('assetMode must be full or auto');
  if (options.base && !/^\/(?:[\w-]+\/)*$/.test(options.base)) invalid('base must be empty or a path such as /team/');
  for (const key of ['modules','extra']) {
    if (!Array.isArray(options[key]) || options[key].some(n => typeof n !== 'string' || !n || n.startsWith('/') || n.includes('\\') ||
        n.split('/').some(p => !p || p === '..' || p === '.'))) invalid('Expected safe relative paths in ' + key);
  }
  for (const key of ['depth','maxBytes','port']) {
    if (!Number.isSafeInteger(options[key]) || options[key] < 1) invalid('Expected positive integer ' + key);
  }
  if (options.depth > 128 || options.port > 65535 || !options.host) invalid('Invalid depth, host or port');
  for (const key of ['src','outDir','pages','layouts','components','assets']) {
    if (!options[key].trim() || options[key].includes('\0')) invalid('Invalid path ' + key);
  }
  const single = input && resolve(root,input);
  let src = resolve(root,options.src);
  if (single && !inside(src,single) && !config && !existsSync(file) && !cli.src) src = dirname(single);
  if (!existsSync(src)) invalid('Missing source directory ' + options.src);
  src = realpathSync(src);
  if (!statSync(src).isDirectory()) invalid('src must be a directory');
  for (const key of ['pages','layouts','components','assets']) {
    if (!inside(src,resolve(src,options[key]))) invalid(key + ' must be under src');
  }
  const pages = resolve(src,options.pages);
  let outDir = resolve(root,options.outDir);
  let name;
  if (single) {
    if (!inside(src,single) || !/\.html?$/i.test(single)) invalid('Compile an HTML file inside src');
    const target = dest ? resolve(root,dest) : resolve(outDir,basename(single));
    if (!/\.html?$/i.test(target)) invalid('Expected -o file.html');
    outDir = dirname(target);
    name = basename(target);
  } else if (dest) invalid('Use outDir for a multi-page build');
  validateDirectories(src,outDir);
  return {...options,src,outDir,pages,single,name};
}

function context(config) {
  return { ...config, components:[], actions:[], links:new Set(), deps:new Set(), options:new Map(), warnings:[] };
}
// Expand HTML in memory without publishing files or injecting deployment-specific resources.
export function compileHTML(source, { cwd = process.cwd(), filename = 'index.html', ...settings } = {}) {
  const ctx = context({ ...defaults,...settings,src:realpathSync(cwd),cache:new Map() });
  const file = resolve(ctx.src,filename);
  if (!inside(ctx.src,file)) invalid('filename must be inside cwd');
  const root = compose(ctx,file,source);
  expandComponents(root,ctx);
  return { html:output(root,ctx), options:Object.fromEntries(ctx.options), actions:ctx.actions, warnings:ctx.warnings };
}

function entries(config) {
  const { src, single, name, pages } = config;
  if (single) return new Map([[relative(src,single),name]]);
  if (!existsSync(pages) || realpathSync(pages) !== pages || !statSync(pages).isDirectory()) invalid('Expected a pages directory under src');
  return new Map(readdirSync(pages,{recursive:true,withFileTypes:true})
    .filter(f => f.isFile() && /\.html?$/i.test(f.name)).map(f => relative(pages,resolve(f.parentPath,f.name)))
    .sort().map(path => [relative(src,resolve(pages,path)),path]));
}

async function page(config, entry, dest) {
  const ctx = context(config);
  const root = compose(ctx,resolve(ctx.src,entry));
  expandComponents(root,ctx);
  const { output: files, reasons } = await assets(ctx,root,dest);
  if (files.has(dest)) fail(root,'NB5001','Asset collides with page ' + dest);
  files.set(dest,{data:Buffer.from(output(root,ctx)),owner:'page:' + entry});
  const record = {
    entry, html:dest, dependencies:[...ctx.deps].sort(), links:[...ctx.links].sort(), components:ctx.components,
    interactions:[...new Set(ctx.actions.map(a => a.kind))].sort(),
    assets:Object.fromEntries([...reasons].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)),
    scriptFree: !ctx.hasScript
  };
  return {record,files,warnings:ctx.warnings};
}

export function project(settings = {}) {
  const config = configure(settings);
  const cache = new Map(), resources = new Map(), dirty = new Set();
  let previous = new Map();
  async function build({ changes, check = false } = {}) {
    const pagesMap = entries(config);
    const all = !changes || !previous.size;
    for (const entry of previous.keys()) if (!pagesMap.has(entry)) dirty.add(entry);
    if (all) {
      cache.clear();
      resources.clear();
      for (const entry of previous.keys()) dirty.add(entry);
    }
    for (const change of changes ?? []) {
      const name = relative(config.src,resolve(config.src,change));
      dirty.add(name);
      for (const key of cache.keys()) if (key === name || key.startsWith(name + '/')) cache.delete(key);
      for (const result of previous.values()) {
        for (const dep of result.record.dependencies) if (dep.startsWith(name + '/')) dirty.add(dep);
      }
      for (const key of resources.keys()) if (key.startsWith('src:' + name + ':') || key.startsWith('src:' + name + '/')) resources.delete(key);
    }
    const next = new Map(), rebuilt = [], files = new Map(), warnings = [];
    for (const [entry,dest] of pagesMap) {
      let result = previous.get(entry);
      if (all || !result || result.record.links.some(name => !pagesMap.has(name)) || result.record.dependencies.some(name => dirty.has(name))) {
        result = await page({...config,cache,resources,pagesMap},entry,dest);
        rebuilt.push(entry);
      }
      next.set(entry,result);
      warnings.push(...result.warnings);
      for (const [path,file] of result.files) {
        const old = files.get(path);
        if (old && (file.owner !== old.owner || !file.data.equals(old.data))) fail(null,'NB5001','Two outputs target ' + path);
        if (!old) files.set(path,file);
      }
    }
    const paths = [...files.keys()].sort();
    const records = [...next.values()].map(r => r.record);
    const totals = {html:0,css:0,js:0,other:0};
    const manifest = {version,pages:records,files:paths.map(path => {
      const file = files.get(path);
      file.hash = hash(file.data);
      const bytes = file.data.length, ext = extname(path).slice(1).toLowerCase();
      const type = ['js','mjs','cjs'].includes(ext) ? 'js' : ['htm','html'].includes(ext) ? 'html' : ext === 'css' ? 'css' : 'other';
      totals[type] += bytes;
      return {path,bytes,hash:file.hash};
    }),totals};
    if (config.manifest) {
      const path = 'netbaui-manifest.json';
      if (files.has(path)) fail(null,'NB5001','Reserved manifest path');
      const data = Buffer.from(JSON.stringify(manifest,null,2) + '\n');
      files.set(path,{data,hash:hash(data)});
    }
    publish(config,files,check);
    if (!check) {
      previous = next;
      dirty.clear();
    }
    return { manifest, rebuilt, warnings };
  }
  return {config,build};
}
export function analyze({pages,totals}) {
  const usage = new Map();
  for (const page of pages) for (const name of new Set(page.components)) usage.set(name,(usage.get(name) ?? 0)+1);
  const count = pages.reduce((sum,p) => sum + p.components.length,0);
  return [
    pages.length + ' pages, ' + count + ' components, ' + [...usage.values()].filter(n => n > 1).length + ' shared component types',
    Object.entries(totals).map(([k,n]) => k + ' ' + n).join(', ') + ', total ' + Object.values(totals).reduce((a,b) => a+b,0) + ' bytes',
    'No JS: ' + pages.filter(p => p.scriptFree).map(p => p.html).join(', '),
    ...pages.flatMap(p => [p.html + ' ← ' + p.dependencies.join(', '),
      ...Object.entries(p.assets).map(([file,reason]) => '  ' + file + ' ← ' + reason)])
  ].join('\n');
}
