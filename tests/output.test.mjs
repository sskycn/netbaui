import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bundle, transform } from 'lightningcss';

test('distribution contains only self-contained, reproducible CSS', () => {
  const outputs = readdirSync('dist');
  assert.equal(outputs.length, 4);
  for (const file of outputs) {
    assert.match(file, /^netbaui(-reset)?(\.min)?\.css$/);
    const code = readFileSync('dist/' + file);
    assert.deepEqual(transform({ code, filename: file }).warnings, []);
    assert.doesNotMatch(code.toString(), /@import|url\(|https?:|!important/i);
    const filename = file.includes('reset') ? 'src/base/reset.css' : 'src/netbaui.css';
    assert.deepEqual(code, bundle({ filename, minify: file.includes('.min') }).code);
  }
  assert.deepEqual(JSON.parse(readFileSync('package.json')).dependencies ?? {}, {});
});

test('all showcase and example classes exist, resources stay local', () => {
  const core = readFileSync('dist/netbaui.css', 'utf8');
  const classes = new Set(core.match(/\.nb-[\w-]+/g));
  const showcase = readFileSync('examples/showcase/index.html', 'utf8');
  for (const name of classes) assert.ok(showcase.includes(name.slice(1)), name);
  for (const file of readdirSync('examples', { recursive: true })) {
    if (!/\.(html|css)$/.test(file)) continue;
    const content = readFileSync('examples/' + file, 'utf8');
    assert.doesNotMatch(content, /(?:src|href)="(?:https?:)?\/\/|@import|url\(https?:/i);
    if (!file.startsWith('showcase')) assert.doesNotMatch(content, /<script/i);
    for (const [, names] of content.matchAll(/class="([^"]+)"/g)) {
      for (const name of names.split(/\s+/)) {
        if (name.startsWith('nb-')) assert.ok(classes.has('.' + name), name);
      }
    }
  }
});
