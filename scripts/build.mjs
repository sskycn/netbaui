import { build } from 'esbuild';
import { dirname, relative } from 'node:path';
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { bundle } from 'lightningcss';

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
    writeFileSync(file, code);
    measure(file, code);
  }
}

// Keep the module graph intact so that all imports share the same registries.
for (const file of readdirSync('src', { recursive: true })) {
  if (!file.endsWith('.js') || file === 'auto.js') continue;
  mkdirSync(dirname('dist/' + file), { recursive: true });
  copyFileSync('src/' + file, 'dist/' + file);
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
const shared = readdirSync('src/core').sort().map(file => "export * from './src/core/" + file + "';").join('\n');
for (const minify of [false, true]) {
  const options = { bundle: true, format: 'esm', target: 'es2022', write: false, minify };
  const suffix = minify ? '.min.js' : '.js';
  const { outputFiles } = await build({ ...options, entryPoints: entries, outdir: 'dist', outExtension: { '.js': suffix } });
  for (const file of outputFiles) {
    writeFileSync(file.path, file.contents);
    measure(relative(process.cwd(), file.path), file.contents);
  }
  for (const [name, contents] of Object.entries({ data, shared })) {
    const result = await build({ ...options, stdin: { contents, resolveDir: process.cwd() } });
    const code = result.outputFiles[0].contents;
    if (name === 'shared') measure(minify ? 'shared (minified)' : 'shared (readable)', code);
    else {
      const path = 'dist/netbaui-data' + suffix;
      writeFileSync(path, code);
      measure(path, code);
    }
  }
}
