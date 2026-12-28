import { build, transform as javascript } from 'esbuild';
import { transform as stylesheet } from 'lightningcss';
import { readFileSync } from 'node:fs';
import { resolve, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selection, stylePath, selectedCSS } from './styles.mjs';
import { attr, children, element, fail, inside, local, walk } from './html.mjs';

const dist = fileURLToPath(new URL('../../dist', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
export const version = pkg.version;
const external = /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i;
const quote = JSON.stringify;
function url(ctx, from, to) {
  const path = ctx.base ? ctx.base + to : relative(dirname(from), to);
  return path.split('/').map(encodeURIComponent).join('/');
}
function modulePath(from, to) {
  const name = relative(dirname(from), to).split('/').map(encodeURIComponent).join('/');
  return name.startsWith('.') ? name : './' + name;
}
function library(name, at) {
  const entry = pkg.exports['./' + name] ?? (/^components\/[\w-]+$/.test(name) ? './dist/' + name + '.js' : '');
  if (!entry.endsWith('.js') || name === 'auto') fail(at, 'NB2003', 'Use a modular @netba/ui entry: ' + name);
  return entry.slice(7);
}
function interaction(ctx, file, use) {
  const imports = new Map(), calls = [];
  function useModule(path, symbol) {
    const dest = use(path, 'native interaction');
    imports.set(path, 'import { ' + symbol + ' } from ' + quote(modulePath(file, dest)) + ';');
  }
  const repeated = ctx.actions.filter(a => ['dialog','drawer','collapse'].includes(a.kind)).length > 1;
  let scan = false;
  for (const { kind, id, target } of ctx.actions) {
    const host = 'document.getElementById(' + quote(id) + ')';
    if (kind === 'app' || kind === 'menu') {
      const app = kind === 'app', fn = app ? 'createAppLayout' : 'createMenu';
      useModule('components/' + (app ? 'app-layout' : 'menu') + '.js', fn);
      calls.push(fn + '(' + host + ');');
    } else if (ctx.assetMode === 'full') scan = true;
    else {
      useModule('components/' + kind + '.js', kind);
      if (['dialog','drawer','collapse'].includes(kind)) {
        const listener = '.addEventListener("click", event => {\n' +
          '  if (event.defaultPrevented || event.currentTarget.matches(":disabled,[aria-disabled=true]")) return;\n' +
          '  event.preventDefault();\n  ';
        if (repeated) {
          if (!imports.has('bind')) imports.set('bind','function bind(host, component, target) {\n  host' +
            listener + 'component.init(target).toggle(event.currentTarget, "trigger");\n  });\n}');
          calls.push('bind(' + host + ', ' + kind + ', ' + quote(target) + ');');
        } else calls.push(host + listener + kind + '.init(' + quote(target) + ').toggle(event.currentTarget, "trigger");\n});');
      } else calls.push(kind + '.init(' + host + ');');
    }
  }
  if (scan) {
    useModule('declarative.js', 'init');
    calls.unshift('init(document);');
  }
  return [...imports.values(), '', ...calls, ''].join('\n');
}

// Keep modules independent so application code and generated initializers share registries.
async function moduleCode(source, file, minify, link) {
  const result = await build({
    stdin: { contents: source, sourcefile: file, resolveDir: process.cwd() },
    bundle: true, treeShaking: false, format: 'esm', target: 'es2022', minify, write: false, logLevel: 'silent',
    plugins: [{ name: 'local-modules', setup(api) {
      api.onResolve({ filter: /.*/ }, args => {
        if (!['import-statement','dynamic-import'].includes(args.kind)) throw Error('Expected a native ES module');
        return { path: link(args.path), external: true };
      });
    } }]
  });
  return result.outputFiles[0].contents;
}

function srcset(value, rewrite) {
  // Commas inside data URLs are part of the URL. Descriptors end at the next comma.
  const list = [];
  let tail = value.trim();
  while (tail) {
    const token = tail.match(/^\S+/)[0];
    tail = tail.slice(token.length);
    if (token.endsWith(',')) {
      list.push(rewrite(token.slice(0,-1)));
    } else {
      const end = tail.indexOf(',');
      list.push(rewrite(token) + (end < 0 ? tail : tail.slice(0, end)));
      tail = end < 0 ? '' : tail.slice(end + 1);
    }
    tail = tail.trimStart();
  }
  return list.join(', ');
}

export async function assets(ctx, root, out) {
  const pending = new Map(), reasons = new Map(), output = new Map();
  const configFile = out.replace(/\.html?$/i, '.options.js');
  function put(name, data, reason, owner) {
    if (output.has(name)) fail(root,'NB5001','Conflicting asset ' + name);
    output.set(name, { data: Buffer.isBuffer(data) ? data : Buffer.from(data), owner });
    reasons.set(name, reason);
  }
  function request(name, ui, why, at, mode = 'file') {
    const dest = ui ? '_netba/' + name : name;
    const previous = pending.get(dest);
    if (previous && (previous.ui !== ui || previous.mode !== mode)) fail(at,'NB5001','Conflicting resource ' + dest);
    if (!previous) pending.set(dest,{ name, ui, why, at, mode });
    return dest;
  }
  const use = (name, why) => request(name,true,why,root,'module');
  const simple = async code => ctx.minify ? (await javascript(code, { format:'esm', minify:true, target:'es2022' })).code : code;
  if (ctx.options.size) {
    const code = [...ctx.options].map(([key, value]) => 'export const ' + key + ' = ' + JSON.stringify(value,null,2) + ';\n').join('');
    put(configFile, await simple(code), 'application-owned static options', out + ':options');
  }
  const init = [], scripts = new Set();
  if (ctx.actions.length && !ctx.manual) {
    const file = out.replace(/\.html?$/i, '.init.js');
    const code = interaction(ctx, file, use);
    scripts.add(file);
    put(file,await simple(code),'interaction bindings',out + ':init');
    init.push(element(root,'script',{type:'module',src:url(ctx,out,file)}));
  }
  for (const module of ctx.modules) scripts.add(use(library(module, root),'explicit module'));
  for (const file of ctx.extra) {
    const module = /\.[cm]?js$/.test(file);
    request(file,false,'explicit asset',root,module ? 'module' : 'file');
    if (module) scripts.add(file);
  }

  function reference(raw, node, mode) {
    if (!raw || external.test(raw) || raw.includes('{{')) return raw;
    const path = raw.split(/[?#]/)[0];
    const tail = raw.slice(path.length);
    let decoded;
    try { decoded = decodeURIComponent(path); }
    catch { fail(node,'NB2003','Invalid URL encoding ' + path); }
    const file = resolve(ctx.src,dirname(node.origin.file),decoded);
    if (!inside(ctx.src,file)) fail(node,'NB2003','Reference outside src: ' + raw);
    const name = relative(ctx.src,file);
    const page = ctx.pagesMap.get(name);
    if (page) {
      ctx.links.add(name);
      return url(ctx,out,page) + tail;
    }
    if (/\.html?$/i.test(path)) fail(node,'NB2001','Unknown entry page ' + name);
    if (mode === 'link' && (!extname(name) || path.endsWith('/'))) return raw;
    const dest = request(name,false,node.tagName + ' in ' + node.origin.file,node,mode === 'module' ? 'module' : 'file');
    if (mode === 'module') scripts.add(dest);
    return url(ctx,out,dest) + tail;
  }
  let head;
  const styles = ctx.cssMode === 'full' ? null : selection(ctx);
  ctx.hasScript = Boolean(init.length);
  walk(root, node => {
    styles?.visit(node);
    if (node.tagName === 'script') ctx.hasScript = true;
    if (node.tagName === 'head') head = node;
    if (node.tagName === 'base') fail(node,'NB1004','Configure base instead of an HTML base element');
    for (const a of node.attrs ?? []) {
      if (a.name === 'srcset') a.value = srcset(a.value, v => reference(v,node));
      else if (['href','src','poster'].includes(a.name)) {
        const mode = node.tagName === 'script' && attr(node,'type') === 'module' ? 'module' : node.tagName === 'a' ? 'link' : 'file';
        a.value = reference(a.value,node,mode);
      }
    }
  });
  const css = ctx.minify ? 'netbaui.min.css' : 'netbaui.css';
  const names = styles?.finish();
  const dest = styles ? stylePath(ctx,names) : request(css,true,'full CSS for scoped, native and dynamically rendered classes',root);
  if (names) {
    reasons.set(dest,names.includes('*') ? 'full CSS fallback for dynamic markup' : 'CSS modules: ' + names.join(', '));
    if (ctx.cssMode === 'page' || ctx.single) output.set(dest,await selectedCSS(ctx,names));
  }
  const link = element(root,'link',{rel:'stylesheet',href:url(ctx,out,dest)});
  if (head) {
    const items = head.childNodes;
    let i = items.findIndex(n => ['link','style','script'].includes(n.tagName));
    if (i < 0) i = items.length;
    children(head,[...items.slice(0,i),link,...init,...items.slice(i)]);
  } else children(root,[link,...init,...root.childNodes]);

  for (const [dest, task] of pending) {
    const { name, ui, at, why, mode } = task;
    const base = ui ? dist : ctx.src;
    const key = (ui ? 'ui:' : 'src:') + name + ':' + mode;
    if (!ui) ctx.deps.add(name);
    let resource = ctx.resources.get(key);
    if (!resource) {
      const file = resolve(base,name);
      const refs = [];
      const input = readFileSync(local(base,file,at));
      let code = input;
      const source = { origin:{file:name,source:mode === 'module' || name.endsWith('.css') ? input.toString() : ''} };
      function dependency(raw, js) {
        if (external.test(raw)) return raw;
        if (js && raw === '@netba/options') {
          if (!ctx.options.size) fail(source,'NB3002','No options on this page');
          return modulePath(dest,configFile);
        }
        const path = raw.split(/[?#]/)[0];
        const pkg = js && path.startsWith('@netba/ui/');
        if (js && !pkg && !path.startsWith('.')) fail(source,'NB2003','Use a relative ES module or @netba/ui entry');
        const resolved = pkg ? library(path.slice(10),source) : relative(base,resolve(dirname(file),decodeURIComponent(path)));
        if (!pkg && !inside(base,resolve(base,resolved))) fail(source,'NB2003','Dependency outside source root');
        const native = pkg || ui;
        refs.push({resolved,native,raw,js});
        return modulePath(dest,(native ? '_netba/' : '') + resolved) + raw.slice(path.length);
      }
      try {
        if (mode === 'module') code = await moduleCode(source.origin.source,name,ctx.minify,raw => dependency(raw,true));
        else if (!ui && name.endsWith('.css')) {
          code = stylesheet({filename:name,code:input,minify:ctx.minify,visitor:{
            Url(item) { dependency(item.url,false); },
            Rule:{ import(rule) { dependency(rule.value.url,false); } }
          }}).code;
        }
      } catch (error) {
        if (error.code?.startsWith('NB')) throw error;
        const problem = error.errors?.[0];
        if (problem?.detail?.code?.startsWith('NB')) throw problem.detail;
        source.sourceCodeLocation = {startLine:problem?.location?.line ?? error.loc?.line, startCol:(problem?.location?.column ?? 0)+1};
        fail(source,'NB2005',problem?.text ?? error.message);
      }
      resource = { file:{data:Buffer.isBuffer(code) ? code : Buffer.from(code),owner:key}, refs,source };
      if (mode !== 'module' || !input.includes('@netba/options')) ctx.resources.set(key,resource);
    }
    for (const {resolved,native,raw,js} of resource.refs) {
      const origin = resource.source.origin;
      // Resolve the call chain per use. A shared module may have a different
      // importer after a rename or removal. Compute excerpt positions lazily.
      request(resolved,native,'imported by '+dest,{
        origin:{...origin,chain:[...(at.origin.chain ?? []),name]},
        get sourceCodeLocation() {
          const index = origin.source.indexOf(raw);
          const prefix = origin.source.slice(0,Math.max(index,0)).split('\n');
          return {startLine:prefix.length,startCol:prefix.at(-1).length+1};
        }
      },js ? 'module' : 'file');
    }
    if (output.has(dest)) fail(at,'NB5001','Conflicting asset ' + dest);
    output.set(dest,resource.file);
    reasons.set(dest,why);
  }
  if (ctx.options.size) scripts.add(configFile);
  return { output, reasons, names, scripts:[...scripts] };
}
