import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { logicalRelative } from './paths.mjs';
import { fail } from './html.mjs';

// One esbuild graph per project, with the same entry URLs as modular output.
// Only feed it files already resolved, checked and read by the asset pipeline.
export async function splitModules(config, files, pages, records) {
  const modules = new Map([...files].filter(([,f]) => /:(module|init|options)$/.test(f.owner)));
  if (!modules.size) return records;
  const entries = new Set(pages.flatMap(p => p.scripts));
  // Preserve module identity for suffixed imports and module-relative resources.
  if (!entries.size || [...modules].some(([key,f]) => !key.endsWith('.js') || f.preserveModules || f.data.includes('import.meta'))) return records;
  const cwd = config.src;
  const key = path => logicalRelative(cwd,path);
  let result;
  try {
    result = await build({
      absWorkingDir:cwd,entryPoints:[...entries].sort(),bundle:true,splitting:true,metafile:true,
      target:'es2022',format:'esm',write:false,outdir:'output',outbase:'.',minify:config.minify,
      chunkNames:'_netba/chunks/[name]-[hash]',logLevel:'silent',
      plugins:[{name:'resolved-graph',setup(api) {
        api.onResolve({filter:/.*/},args => {
          if (args.kind !== 'entry-point' && !args.path.startsWith('.')) return {path:args.path,external:true};
          const path = args.kind === 'entry-point' ? resolve(cwd,args.path) :
            resolve(dirname(args.importer),decodeURIComponent(args.path));
          if (!modules.has(key(path))) throw Error('Use modules mode for ' + args.path);
          return {path};
        });
        api.onLoad({filter:/.*/},args => ({contents:modules.get(key(args.path)).data,loader:'js'}));
      }}]
    });
  } catch (error) { fail(null,'NB2005',error.errors?.[0]?.text ?? error.message); }
  const directory = resolve(cwd,'output');
  for (const path of modules.keys()) files.delete(path);
  for (const file of result.outputFiles) {
    const name = logicalRelative(directory,file.path);
    if (files.has(name)) fail(null,'NB5001','Chunk collision ' + name);
    files.set(name,{data:Buffer.from(file.contents),owner:'chunk:' + name});
  }
  return records.map((record,i) => {
    const assets = Object.fromEntries(Object.entries(record.assets).filter(([name]) => !modules.has(name)));
    function add(path,reason) {
      if (Object.hasOwn(assets,path)) return;
      const meta = result.metafile.outputs['output/'+path];
      if (!meta) fail(null,'NB2005','Missing bundled entry ' + path);
      assets[path] = reason;
      for (const edge of meta.imports) if (!edge.external) add(edge.path.slice('output/'.length),'shared import of ' + path);
    }
    for (const name of pages[i].scripts) add(name,record.assets[name]);
    return {...record,assets};
  });
}
