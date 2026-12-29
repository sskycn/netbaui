import { readFileSync } from 'node:fs';
import { root, request, sync, unwrap, release } from './native.mjs';
export { definitions } from './components.mjs';
export const version = JSON.parse(readFileSync(new URL('../../package.json',import.meta.url))).version;

export function compileHTML(source,settings = {}) {
  const page = sync({op:'html',source,settings:{cwd:process.cwd(),
    htmlMode:settings.optimize ? 'compact' : 'readable',...settings}});
  if (settings.manual) for (const action of page.actions) {
    if (['dialog','drawer','collapse','dropdown','popover'].includes(action.kind)) action.target ??= undefined;
  }
  return page;
}

let nextId = 0;
const finalizers = new FinalizationRegistry(release);
const empty = () => ({sources:0,resources:0,pages:0,edges:0,outputs:0});
export function project({cwd=process.cwd(),config:filename,input,output,...overrides} = {}) {
  const id = ++nextId;
  const settings = {cwd,config:filename,input,output,uiRoot:root,overrides};
  const config = sync({op:'config',settings});
  let stats = empty(), busy = false, disposed = false;
  async function build({changes,check=false} = {}) {
    if (disposed || busy) {
      throw Object.assign(Error(disposed ? 'Builder disposed' : 'Await the current build first'),{code:'NB5002'});
    }
    busy = true;
    try {
      const result = await request({op:'build',id,settings,changes,check});
      Object.assign(config,result.config);
      stats = result.stats;
      return unwrap(result.report);
    } finally {
      busy = false;
    }
  }
  const app = {config,build,stats:()=>disposed ? empty() : {...stats},dispose() {
    if (disposed) return;
    disposed = true;
    finalizers.unregister(app);
    release(id);
  }};
  finalizers.register(app,id,app);
  return app;
}
export function analyze({pages,totals,files,brotli,gzip}) {
  const usage = new Map();
  for (const page of pages) for (const name of new Set(page.components)) usage.set(name,(usage.get(name) ?? 0)+1);
  const count = pages.reduce((sum,p) => sum + p.components.length,0);
  return [
    pages.length + ' pages, ' + count + ' components, ' + [...usage.values()].filter(n => n > 1).length + ' shared component types',
    Object.entries(totals).map(([k,n]) => k + ' ' + n).join(', ') + ', total ' + Object.values(totals).reduce((a,b) => a+b,0) + ' bytes',
    'No JS: ' + pages.filter(p => p.scriptFree).map(p => p.html).join(', '),
    ...[['Brotli',brotli],['Gzip',gzip]].filter(([,entries])=>entries?.length).map(([label,entries])=>{
      const sizes=new Map(files.map(f=>[f.path,f.bytes]));
      const saved=entries.reduce((n,f)=>n+sizes.get(f.path.slice(0,-3))-f.bytes,0);
      const bytes=Object.values(totals).reduce((a,b)=>a+b,0)-saved;
      return label+': '+entries.length+' variants, '+bytes+' bytes with identity fallback, '+saved+' bytes saved';
    }),
    ...pages.flatMap(p => [p.html + ' ← ' + p.dependencies.join(', '),
      ...Object.entries(p.assets).map(([file,reason]) => '  ' + file + ' ← ' + reason)])
  ].join('\n');
}
