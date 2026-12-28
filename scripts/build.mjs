import { build } from 'esbuild';
import { dirname } from 'node:path';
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

for (const minify of [false, true]) {
  const { outputFiles } = await build({
    entryPoints: ['src/auto.js'], bundle: true, format: 'esm', target: 'es2022',
    write: false, minify
  });
  const file = minify ? 'dist/netbaui.min.js' : 'dist/netbaui.js';
  const code = outputFiles[0].contents;
  writeFileSync(file, code);
  measure(file, code);

  // Measure each entry with all transitive imports, independently of auto.js.
  const families = ['selection', 'hierarchy', 'calendar', 'files', 'layout', 'pages'];
  for (const name of ['data', 'pagination', 'form', 'data-form', 'repeat', ...families]) {
    const entry = name === 'data' ? {
      stdin: { contents: "export { createTable } from './src/components/table.js'; export { createPagination } from './src/components/pagination.js';", resolveDir: process.cwd() }
    } : { entryPoints: [families.includes(name) ? 'src/netbaui-' + name + '-core.js' : 'src/components/' + name + '.js'] };
    const result = await build({ ...entry, bundle: true, format: 'esm', target: 'es2022', write: false, minify });
    const path = 'dist/netbaui-' + name + (minify ? '.min.js' : '.js');
    writeFileSync(path, result.outputFiles[0].contents);
    measure(path, result.outputFiles[0].contents);
  }

  // Measure shared modules as a single transfer without shipping a second bundle.
  const source = readdirSync('src/core').sort().map(file => "export * from './src/core/" + file + "';").join('\n');
  const shared = await build({
    stdin: { contents: source, resolveDir: process.cwd() },
    bundle: true, format: 'esm', target: 'es2022', write: false, minify
  });
  measure(minify ? 'shared (minified)' : 'shared (readable)', shared.outputFiles[0].contents);
}
