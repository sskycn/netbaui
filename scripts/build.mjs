import { build } from 'esbuild';
import { dirname, relative } from 'node:path';
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { bundle } from 'lightningcss';

// Only include files written by this build when staging the native compiler.
export const runtimeFiles = [];
function writeRuntime(file, code) {
  writeFileSync(file, code);
  runtimeFiles.push(file);
  measure(file, code);
}

function measure(file, code) {
  console.log(file, code.length, 'bytes | gzip', gzipSync(code).length, '| Brotli', brotliCompressSync(code).length);
}

mkdirSync('dist', { recursive: true });
for (const [name, filename] of Object.entries({
  netbaui: 'src/netbaui.css',
  'netbaui-reset': 'src/base/reset.css'
})) {
  for (const minify of [false, true]) {
    const { code, warnings } = bundle({ filename, minify });
    if (warnings.length || /@import|url\(/i.test(code.toString())) {
      throw new Error('Expected self-contained CSS without warnings: ' + JSON.stringify(warnings));
    }
    const file = 'dist/' + name + (minify ? '.min.css' : '.css');
    writeRuntime(file, code);
    writeFileSync(file.replace(/\.css$/, '.d.css.ts'), 'export {};\n');
  }
}

// Keep the module graph intact so that all imports share the same registries.
for (const file of readdirSync('src', { recursive: true })) {
  if (!/\.(js|d\.ts)$/.test(file) || file === 'auto.js' || file === 'auto.d.ts') continue;
  mkdirSync(dirname('dist/' + file), { recursive: true });
  copyFileSync('src/' + file, 'dist/' + file);
  if (file.endsWith('.js')) runtimeFiles.push('dist/' + file);
}

// Batch independent entry points without splitting or sharing standalone chunks.
const entries = { netbaui: 'src/auto.js' };
for (const name of ['pagination', 'form', 'data-form', 'repeat']) {
  entries['netbaui-' + name] = 'src/components/' + name + '.js';
}
for (const family of ['selection', 'hierarchy', 'calendar', 'files', 'layout', 'pages']) {
  entries['netbaui-' + family] = 'src/netbaui-' + family + '-core.js';
}
const data = "export { createTable } from './src/components/table.js'; export { createPagination } from './src/components/pagination.js';";
// Standalone bundles expose the same API as their modular entries.
for (const [name, entry] of Object.entries({ ...entries, 'netbaui-data': null })) {
  const target = 'dist/' + name + '.d.ts';
  if (entry === 'src/auto.js') copyFileSync('src/auto.d.ts', target);
  else {
    const modules = entry ? [entry] : ['src/components/table.js', 'src/components/pagination.js'];
    writeFileSync(target, modules.map(file => "export * from './" + file.slice(4) + "';\n").join(''));
  }
  writeFileSync('dist/' + name + '.min.d.ts', "export * from './" + name + ".js';\n");
}
const shared = readdirSync('src/core').sort().map(file => "export * from './src/core/" + file + "';").join('\n');
for (const minify of [false, true]) {
  const options = { bundle: true, format: 'esm', target: 'es2022', write: false, minify };
  const suffix = minify ? '.min.js' : '.js';
  const { outputFiles } = await build({ ...options, entryPoints: entries, outdir: 'dist', outExtension: { '.js': suffix } });
  for (const file of outputFiles) {
    writeRuntime(relative(process.cwd(), file.path), file.contents);
  }
  for (const [name, contents] of Object.entries({ data, shared })) {
    const result = await build({ ...options, stdin: { contents, resolveDir: process.cwd() } });
    const code = result.outputFiles[0].contents;
    if (name === 'shared') measure(minify ? 'shared (minified)' : 'shared (readable)', code);
    else {
      const path = 'dist/netbaui-data' + suffix;
      writeRuntime(path, code);
    }
  }
}
