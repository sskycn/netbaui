import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { resolve, dirname, basename, extname } from 'node:path';
import { logicalRelative } from './paths.mjs';
import { compose, output, fail, inside, diagnostic } from './html.mjs';
import { expandComponents } from './components.mjs';
import { assets, version } from './assets.mjs';
import { splitModules } from './chunks.mjs';
import { validateStyles, selectedCSS, stylePath } from './styles.mjs';
import { publish, hash, validateDirectories } from './output.mjs';

export { version };
export { definitions } from './components.mjs';
const defaults = {
  src:'src', outDir:'dist', pages:'pages', layouts:'layouts', components:'components', assets:'assets',
  base:'', assetMode:'auto', minify:false, strict:true, manual:false, manifest:false,
  htmlMode:'readable',cssMode:'full',jsMode:'modules',optimize:false,styles:[],
  modules:[], extra:[], depth:32, maxBytes:8388608, host:'127.0.0.1', port:4177
};
function invalid(message) { fail(null,'NB5002',message); }
function readConfig(file) {
  let source = '';
  try {
    source = readFileSync(file,'utf8');
    const value = JSON.parse(source);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (error) {
    const [,line,column] = /line (\d+) column (\d+)/.exec(error.message) ?? [];
    throw diagnostic({origin:{file:basename(file),source},sourceCodeLocation:{
      startLine:Number(line || 1),startCol:Number(column || 1)
    }},'NB5002','Cannot read JSON configuration: ' + error.message);
  }
  invalid('Configuration must be a JSON object');
}
function loadSettings({cwd = process.cwd(), config, input, output: dest, ...cli}) {
  const file = resolve(realpathSync(cwd),config ?? 'netbaui.config.json');
  const root = dirname(file);
  const explicit = { ...(config || existsSync(file) ? readConfig(file) : {}), ...cli };
  const options = { ...defaults, ...(explicit.optimize ? {minify:true,htmlMode:'compact',cssMode:'shared'} : {}), ...explicit };
  for (const [key,values] of Object.entries({htmlMode:['readable','compact'],cssMode:['full','page','shared'],jsMode:['modules','shared']})) {
    if (!values.includes(options[key])) invalid('Expected ' + key + ' from ' + values.join(', '));
  }
  for (const [key,value] of Object.entries(options)) {
    if (!Object.hasOwn(defaults,key) || typeof value !== typeof defaults[key]) invalid('Unsupported option or type: ' + key);
  }
  if (!['full','auto'].includes(options.assetMode)) invalid('assetMode must be full or auto');
  if (options.base && !/^\/(?:[\w-]+\/)*$/.test(options.base)) invalid('base must be empty or a path such as /team/');
  for (const key of ['modules','extra','styles']) {
    if (!Array.isArray(options[key]) || options[key].some(n => typeof n !== 'string' || !n || n.startsWith('/') || n.includes('\\') ||
        n.split('/').some(p => !p || p === '..' || p === '.'))) invalid('Expected safe relative paths in ' + key);
  }
  validateStyles(options.styles);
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
  return {...options,src,outDir,pages,single,name,configFile:file};
}

function configure(settings) {
  try { return loadSettings(settings); }
  catch (error) {
    const file = resolve(settings.cwd ?? process.cwd(),settings.config ?? 'netbaui.config.json');
    if (error.code !== 'NB5002' || error.file !== 'project' || !existsSync(file)) throw error;
    const source = readFileSync(file,'utf8');
    const lines = source.split('\n');
    const index = lines.findIndex(l => {
      const key = /"([^"]+)"\s*:/.exec(l)?.[1];
      return key && error.message.includes(key);
    });
    const startLine = Math.max(1,index+1);
    throw diagnostic({origin:{file:basename(file),source},sourceCodeLocation:{
      startLine,startCol:Math.max(1,lines[startLine-1].indexOf('"')+1)
    }},error.code,error.message.split('NB5002 ').at(-1));
  }
}

function context(config) {
  return { ...config, components:[], actions:[], links:new Set(), deps:new Set(), options:new Map(), warnings:[] };
}
// Expand HTML in memory without publishing files or injecting deployment-specific resources.
export function compileHTML(source, { cwd = process.cwd(), filename = 'index.html', ...settings } = {}) {
  const ctx = context({ ...defaults,...(settings.optimize ? {htmlMode:'compact'} : {}),...settings,src:realpathSync(cwd),cache:new Map() });
  if (!['compact','readable'].includes(ctx.htmlMode)) invalid('Expected htmlMode readable or compact');
  const file = resolve(ctx.src,filename);
  if (!inside(ctx.src,file)) invalid('filename must be inside cwd');
  const root = compose(ctx,file,source);
  expandComponents(root,ctx);
  return { html:output(root,ctx), options:Object.fromEntries(ctx.options), actions:ctx.actions, warnings:ctx.warnings };
}

function entries(config) {
  const { src, single, name, pages } = config;
  if (single) return new Map([[logicalRelative(src,single),name]]);
  if (!existsSync(pages) || realpathSync(pages) !== pages || !statSync(pages).isDirectory()) invalid('Expected a pages directory under src');
  return new Map(readdirSync(pages,{recursive:true,withFileTypes:true})
    .filter(f => f.isFile() && /\.html?$/i.test(f.name)).map(f => logicalRelative(pages,resolve(f.parentPath,f.name)))
    .sort().map(path => [logicalRelative(src,resolve(pages,path)),path]));
}

async function page(config, entry, dest) {
  const ctx = context(config);
  const root = compose(ctx,resolve(ctx.src,entry));
  expandComponents(root,ctx);
  const { output: files, reasons, names, scripts } = await assets(ctx,root,dest);
  if (files.has(dest)) fail(root,'NB5001','Asset collides with page ' + dest);
  files.set(dest,{data:Buffer.from(output(root,ctx)),owner:'page:' + entry});
  const record = {
    entry, html:dest, dependencies:[...ctx.deps].sort(), links:[...ctx.links].sort(), components:ctx.components,
    interactions:[...new Set(ctx.actions.map(a => a.kind))].sort(),
    assets:Object.fromEntries([...reasons].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)),
    scriptFree: !ctx.hasScript
  };
  return {record,files,names,scripts,warnings:ctx.warnings};
}

// A builder owns one committed graph. Explicit changes are relative to src.
// Unknown directories and structural changes always fall back to discovery.
export function project(settings = {}) {
  const config = configure(settings);
  const cache = new Map(), resources = new Map(), dirty = new Set(), reverse = new Map();
  let liveAssets = new Set();
  let previous = new Map(), discovered, verified, retry = false, busy = false, disposed = false;
  function reset() {
    cache.clear();
    resources.clear();
    reverse.clear();
    dirty.clear();
    previous.clear();
    liveAssets.clear();
    discovered = verified = undefined;
  }
  function stats() {
    let edges = 0;
    for (const entries of reverse.values()) edges += entries.size;
    return {sources:cache.size,resources:resources.size,pages:previous.size,edges,outputs:verified?.size ?? 0};
  }
  function invalidate(name) {
    if (reverse.has(name)) dirty.add(name);
    cache.delete(name);
    for (const mode of ['file','module']) resources.delete('src:' + name + ':' + mode);
  }
  function link(result,add) {
    for (const name of result.record.dependencies) {
      let users = reverse.get(name);
      if (add) {
        if (!users) reverse.set(name,users = new Set());
        users.add(result.record.entry);
      } else {
        users.delete(result.record.entry);
        if (!users.size) reverse.delete(name);
      }
    }
  }
  async function run({ changes, check = false }) {
    const current = configure(settings);
    if (JSON.stringify(current) !== JSON.stringify(config)) {
      reset();
      Object.assign(config,current);
    }
    const all = !changes || !discovered || check;
    let discover = all || retry;
    if (all) {
      cache.clear();
      resources.clear();
      for (const entry of previous.keys()) dirty.add(entry);
    } else for (const change of new Set(changes)) {
      const absolute = resolve(config.src,change);
      const name = logicalRelative(config.src,absolute);
      if (!inside(config.src,absolute) || !name) return run({check});
      invalidate(name);
      const info = lstatSync(absolute,{throwIfNoEntry:false});
      if (!info || !info.isFile()) {
        for (const dep of reverse.keys()) if (dep.startsWith(name + '/')) invalidate(dep);
      }
      if (inside(config.pages,absolute) && (!info?.isFile() || (!discovered.has(name) && /\.html?$/i.test(name)))) discover = true;
    }
    const pagesMap = discover ? entries(config) : discovered;
    const affected = new Set();
    for (const name of dirty) for (const entry of reverse.get(name) ?? []) affected.add(entry);
    const next = new Map(), rebuilt = [], files = new Map(), warnings = [];
    const context = {...config,cache,resources,pagesMap};
    for (const [entry,dest] of pagesMap) {
      let result = previous.get(entry);
      if (all || !result || affected.has(entry) || (discover && result.record.links.some(name => !pagesMap.has(name)))) {
        result = await page(context,entry,dest);
        rebuilt.push(entry);
      }
      next.set(entry,result);
      warnings.push(...result.warnings);
      for (const [path,file] of result.files) {
        const old = files.get(path);
        if (old && (file.owner !== old.owner || (file.data !== old.data && !file.data.equals(old.data)))) {
          fail(null,'NB5001','Two outputs target ' + path + ' (' + old.owner + ', ' + file.owner + ')');
        }
        if (!old) files.set(path,file);
      }
    }
    let records = [...next.values()].map(r => r.record);
    if (config.cssMode === 'shared' && !config.single && records.length) {
      const union = new Set([...next.values()].flatMap(r => r.names));
      const names = union.has('*') ? ['*'] : [...union].sort();
      const path = stylePath(config,names);
      if (files.has(path)) fail(null,'NB5001','Asset collides with shared CSS ' + path);
      files.set(path,await selectedCSS(context,names));
    }
    const used = new Set();
    for (const file of files.values()) if (resources.has(file.owner)) used.add(file.owner);
    if (config.jsMode === 'shared') records = await splitModules(config,files,[...next.values()],records);
    const totals = {html:0,css:0,js:0,other:0};
    const manifest = {version,pages:records,files:[...files.keys()].sort().map(path => {
      const file = files.get(path);
      file.hash ??= hash(file.data);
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
    const snapshots = publish(config,files,check,all ? undefined : verified);
    if (!check) {
      for (const [name,old] of previous) if (old !== next.get(name)) link(old,false);
      for (const name of rebuilt) link(next.get(name),true);
      previous = next;
      discovered = pagesMap;
      retry = false;
      verified = snapshots;
      liveAssets = used;
      dirty.clear();
      for (const key of cache.keys()) if (!reverse.has(key)) cache.delete(key);
      for (const key of resources.keys()) if (!used.has(key)) resources.delete(key);
    } else retry = true;
    return { manifest, rebuilt, warnings };
  }
  async function build(options = {}) {
    if (disposed || busy) invalid(disposed ? 'Builder disposed' : 'Await the current build first');
    busy = true;
    try { return await run(options); }
    catch (error) {
      // Drop uncommitted sources without losing the unaffected layout cache.
      for (const key of cache.keys()) if (!reverse.has(key) || dirty.has(key)) cache.delete(key);
      // The checkout's immutable UI assets survive a source error. Reloading
      // them on every recovery would strand one new CSS buffer per edit.
      for (const key of resources.keys()) {
        if (!key.startsWith('ui:') || !liveAssets.has(key)) resources.delete(key);
      }
      retry = true;
      throw error;
    } finally {
      busy = false;
      if (disposed) reset();
    }
  }
  return {config,build,stats,dispose() { disposed = true; if (!busy) reset(); }};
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
