import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { bundle } from 'lightningcss';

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
    console.log(file, code.length, 'bytes | gzip', gzipSync(code).length, '| Brotli', brotliCompressSync(code).length);
  }
}
