// Node 24 development-only instrumentation. Run apart from elapsed-time samples.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
let counters;
export function begin() {
  counters = { scans:0, exists:0, metadata:0, realpath:0, reads:0, readBytes:0, outputReads:0,
    outputBytes:0, hashes:0, writes:0, writeBytes:0, copies:0, mkdir:0, rename:0, remove:0,
    parses:0, tokenizations:0, parseMs:0, cloneMs:0, expandMs:0, serializeMs:0, bySource:{} };
}
export function end() {
  const sample = counters;
  counters = null;
  for (const key in sample) if (key.endsWith('Ms')) sample[key] = +sample[key].toFixed(2);
  return sample;
}

export function instrument(root) {
  const track = (object,key,name) => {
    const original = object[key];
    object[key] = function(...args) {
      if (counters) counters[name]++;
      const result = original.apply(this,args);
      if (counters && name === 'writes') counters.writeBytes += Buffer.byteLength(args[1]);
      if (counters && name === 'reads') {
        const bytes = Buffer.byteLength(result);
        counters.readBytes += bytes;
        if (/\/\.?site(?:\/|\.netbaui-state)/.test(String(args[0]))) {
          counters.outputReads++;
          counters.outputBytes += bytes;
        }
      }
      return result;
    };
  };
  for (const [key,name] of Object.entries({readdir:'scans',exists:'exists',stat:'metadata',lstat:'metadata',
    realpath:'realpath',readFile:'reads',writeFile:'writes',mkdir:'mkdir',copyFile:'copies',rename:'rename',rm:'remove'})) {
    track(fs,key+'Sync',name);
  }
  track(crypto,'createHash','hashes');
  syncBuiltinESMExports();
  globalThis.measureStage = (name,fn,file) => {
    if (!counters) return fn();
    const start = performance.now();
    if (file) {
      counters.parses++;
      counters.bySource[file] = (counters.bySource[file] ?? 0)+1;
    }
    try { return fn(); }
    finally { counters[name] += performance.now() - start; }
  };
  globalThis.tokenized = () => { if (counters) counters.tokenizations++; };
  registerHooks({load(url,context,next) {
    const result = next(url,context);
    if (!url.startsWith(root)) return result;
    let source = result.source.toString();
    if (url.endsWith('/html.mjs')) {
      source = source.replace('function parse(origin) {',
        'function parse(origin) { return measureStage("parseMs",()=>parseSource(origin),origin.file); }\nfunction parseSource(origin) {')
        .replaceAll('parser.tokenizer.write(', 'tokenized(); parser.tokenizer.write(')
        .replace(/const root = (structuredClone\(cached.ast\)|cloneTree\(cached.ast, origin\));/,
          'const root = measureStage("cloneMs",()=>$1);')
        .replace('const value = serialize(root);','const value = measureStage("serializeMs",()=>serialize(root));');
    }
    if (url.endsWith('/index.mjs')) source = source.replaceAll('expandComponents(root,ctx);',
      'measureStage("expandMs",()=>expandComponents(root,ctx));');
    return {...result,source};
  }});
}
