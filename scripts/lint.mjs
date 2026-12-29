import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { prepare, classes, stylesheet } from './compiler.mjs';

prepare();

const files = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.css'));
for (const filename of files) {
  const code = readFileSync('src/' + filename);
  const css = code.toString();
  assert.doesNotMatch(css, /!important|url\(|https?:|--(?!nb-)[a-z]/i, filename);
  for (const name of classes(css,filename)) assert.match(name,/^nb-[a-z0-9-]+$/,filename);
}
const { code } = stylesheet('src/netbaui.css');
assert.doesNotMatch(code.toString(), /@import|url\(/i);
console.log('Checked', files.length, 'CSS files and resolved core imports.');
