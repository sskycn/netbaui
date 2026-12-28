import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { bundle, transform } from 'lightningcss';

const files = readdirSync('src', { recursive: true }).filter(f => f.endsWith('.css'));
for (const filename of files) {
  const code = readFileSync('src/' + filename);
  const css = code.toString();
  assert.doesNotMatch(css, /!important|url\(|https?:|--(?!nb-)[a-z]/i, filename);
  assert.deepEqual(transform({
    filename, code,
    visitor: {
      Selector(parts) {
        for (const part of parts) {
          if (part.type === 'class') assert.match(part.name, /^nb-[a-z0-9-]+$/, filename);
        }
      }
    }
  }).warnings, []);
}
const { code, warnings } = bundle({ filename: 'src/netbaui.css' });
assert.deepEqual(warnings, []);
assert.doesNotMatch(code.toString(), /@import|url\(/i);
console.log('Checked', files.length, 'CSS files and resolved core imports.');
