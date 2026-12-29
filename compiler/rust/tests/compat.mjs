// The golden digests were recorded from the independent Node implementation at 7d95e3b.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { batch, unwrap } from '../../src/native.mjs';
import { definitions, version } from '../../src/index.mjs';

const here = fileURLToPath(new URL('../', import.meta.url));
const fixtures = JSON.parse(readFileSync(join(here, '../tests/mappings.json')));
const examples = realpathSync(join(here, '../examples/src'));
const cases = [];
function digest(value) {
  const canonical = JSON.stringify(value,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])) : v);
  return createHash('sha256').update(canonical).digest('base64');
}

function add(source,settings={}) {
  cases.push({input:{source,cwd:process.cwd(),...settings}});
}
assert.deepEqual(Object.keys(fixtures), Object.keys(definitions));
const attributeValues = {
  size:'lg', variant:'danger', columns:'4', gap:'5', orientation:'vertical',
  activation:'manual', href:'/about', open:'editor'
};
for (const [name,{source}] of Object.entries(fixtures)) {
  const tag = '<nb-' + name;
  for (const htmlMode of ['readable','compact']) {
    add(source,{htmlMode});
    add(source.replace(tag,tag+' class="mine mine" data-scope="茶" tabindex="0"'),{htmlMode});
  }
  add(source.replace(tag,tag+' imaginary'));
  // Exercise each accepted component-specific attribute independently of the golden case.
  for (const key of definitions[name][1]?.split(' ') ?? []) {
    const start = source.slice(0,source.indexOf('>'));
    const rest = source.slice(start.length);
    const clean = start.replace(new RegExp(' '+key+'(?:="[^"]*")?(?= |$)'), '');
    const attr = value => clean+' '+key+'="'+value+'"'+rest;
    let value = attributeValues[key] ?? 'test';
    if (key === 'type') value = name === 'button' ? 'reset' : 'date';
    if (key === 'placement') value = name === 'drawer' ? 'end' : 'bottom';
    const target = key === 'open' && name === 'button' ? '<dialog id="editor"></dialog>' : '';
    add(attr(value)+target);
    cases.at(-1).label=name+' '+key;
    add(attr('false'));
  }
}

for (const [name, variants] of Object.entries({
  button:'primary secondary outline ghost danger', badge:'primary success warning danger info',
  tag:'primary success warning danger info', alert:'success warning danger info'
})) {
  for (const variant of variants.split(' ')) add('<nb-'+name+' variant="'+variant+'">A</nb-'+name+'>');
}
for (const name of ['input','select','textarea','button','dialog']) {
  for (const size of ['sm','md','lg']) add('<nb-'+name+' size="'+size+'" title="Tea"></nb-'+name+'>');
}

const pages = readdirSync(join(examples,'pages'),{recursive:true}).filter(p=>p.endsWith('.html')).sort();
assert.ok(pages.length >= 11);
for (const path of pages) {
  const filename = join('pages',path);
  const source = readFileSync(join(examples,filename),'utf8');
  for (const htmlMode of ['readable','compact']) {
    const options = {cwd:examples,filename,htmlMode};
    add(source,options);
    cases.at(-1).label=filename;
  }
}

for (const source of [
  '<i id="tip"></i><nb-input label="Area" help="Units" error="Too big" aria-describedby="tip" min="1" required readonly disabled></nb-input>',
  '<nb-checkbox label="Tea" checked help="OK" error="No"></nb-checkbox><nb-radio label="B" required></nb-radio>',
  '<nb-input label="A"></nb-input><nb-switch label="X"></nb-switch><i id="nb-1"></i>',
  '<nb-button open="#d">X</nb-button><nb-dialog id="d" title="茶" backdrop open><nb-button close>Close</nb-button></nb-dialog>',
  '<nb-button open="d">X</nb-button><nb-drawer id="d" title="B" placement="start" backdrop><nb-slot name="footer">F</nb-slot></nb-drawer>',
  '<nb-button open="d">X</nb-button><dialog id="d"></dialog>',
  '<nb-button open="d">X</nb-button><nb-collapse id="d" title="More"></nb-collapse>',
  '<nb-button open="d">X</nb-button><nb-popover id="d" label="Info" placement="bottom-end"></nb-popover>',
  '<nb-menu enhance></nb-menu><nb-app enhance></nb-app><nb-header sticky></nb-header>',
  '<nb-tooltip disabled text="Hi" placement="bottom-start">X</nb-tooltip>',
  '<nb-grid columns="auto" gap="6" style="--nb-gap:0"></nb-grid><nb-divider vertical></nb-divider>',
  '<nb-tabs orientation="vertical" activation="manual"><nb-tab title="X" disabled>A</nb-tab><nb-tab title="B" selected id="two"><nb-input label="Y"></nb-input></nb-tab></nb-tabs>',
  '<nb-accordion multiple><!--keep--><details><summary>A</summary>X</details></nb-accordion>',
  '<nb-select id="1-a" searchable></nb-select><nb-table id="t" row-key="id" pagination><nb-column field="id" searchable sortable></nb-column></nb-table>',
  '<nb-table caption="中文 &amp; &quot;" id="a🌿"><nb-column field="a" title="&lt;B&gt;"></nb-column><nb-column field="b" title=""></nb-column></nb-table>',
  '<nb-card><!--keep--></nb-card><nb-page-header><nb-slot name="header">Title</nb-slot><nb-slot name="actions">Go</nb-slot></nb-page-header>',
  '<button data-nb-toggle="dialog" data-nb-target="#d" data-nb-tooltip="a">Go</button><dialog id="d"></dialog>',
  '<button aria-controls="other"></button><label for="missing">Farm</label>',
  '<!-- leading --><!doctype html><html><title>茶 🌿</title><body><nb-card>A</nb-card></body></html>',
  '<!-- preserve --><x-box data-x="a &quot; b">茶 🌿 &amp; &lt; &gt; &nbsp;<br></x-box><pre>\n\n x  y </pre><textarea>\n\n z </textarea>',
  '<svg viewBox="0 0 1 1"><path d="M0 0"></path></svg><template><span class="inside">{{ user }}</span></template>',
  '<style>b::before{content:"<nb-tag>"}</style><script>const raw="<nb-button>";</script><code><b><nb-tag>A</nb-tag></b></code>',
  '<pre>{{nb:example}}</pre>{{ rust }} {% if x %}<textarea>&lt;nb-tag&gt;</textarea>',
  '<table><tr><td><nb-button>OK</nb-button></td></tr></table>',
  '<nb-card></nb-card><input disabled="false"><div id="a"></div>',
  '<nb-container fluid><nb-button block class="nb-button mine">Go</nb-button></nb-container>',
  '<nb-card title="A &lt; B &amp; C" data-x="&#39; &quot;"></nb-card>',
  '<!DOCTYPE html>\r\n<html><body>\r\nA\r\n</body></html>',
  '<svg viewBox="0 0"><use xlink:href="#a"/></svg>',
  '<template><span id="x"></span></template><span id="x"></span>',
  '<nb-card><nb-slot name="header"><!-- a --></nb-slot></nb-card>',
  '<pre><nb-button class="abc">x</nb-button></pre>',
  '<nb-textarea>\n\nA</nb-textarea>',
  '<p>A<p>B',
  '<nb-card title="   ">Farm</nb-card><nb-page-header title="  "></nb-page-header>',
  '<nb-card><nb-slot name="header"> \n <!-- label --> </nb-slot><nb-slot name="footer">  </nb-slot></nb-card>',
  '<nb-input id="a" type="number" name="a" min="1" max="9" step="2" value="3" readonly disabled required tabindex="0" placeholder="A" autocomplete="off" title="x"></nb-input>',
  '<nb-link href="/a" class="x x" id="a" title="A" style="color:red" lang="en" dir="ltr" hidden inert tabindex="0" role="link" accesskey="a" autofocus draggable translate spellcheck contenteditable>Farm</nb-link>',
  '<nb-input label="X"></nb-input>'.repeat(2)+'<span id="nb-1"></span>',
  '<nb-button type="submit" form="a" disabled></nb-button>',
  '<nb-card>'.repeat(199)+'A'+'</nb-card>'.repeat(199),
]) {
  add(source);
  add(source,{htmlMode:'compact'});
}

for (const source of [
  '<nb-input/><b>after</b>', '茶🌿<nb-input/>', '<nb-card>', '<nb-card><nb-card>A</nb-card>',
  '<nb-form><form></form></nb-form>', '<form><form></form></form>', '<p><nb-card></nb-card></p>',
  '<table><nb-button></nb-button></table>', '<select><nb-button></nb-button></select>', '<nb-select><div></div></nb-select>',
  '<svg><nb-tag></nb-tag></svg>', '<template><nb-input></nb-input></template>', '<nb-button><input></nb-button>',
  '<nb-tab></nb-tab>', '<nb-input>42</nb-input>', '<nb-textarea><b>A</b></nb-textarea>',
  '<nb-tabs><nb-tab title="A" disabled></nb-tab></nb-tabs>', '<nb-accordion>A</nb-accordion>',
  '<nb-tabs><nb-tab title="A" selected></nb-tab><nb-tab title="B" selected></nb-tab></nb-tabs>',
  '<nb-tabs><nb-tab></nb-tab></nb-tabs>', '<nb-table></nb-table>', '<nb-table><nb-column field="x"></nb-column><nb-column field="x"></nb-column></nb-table>',
  '<nb-input required="false"></nb-input>', '<nb-button variant="other"></nb-button>', '<nb-grid columns="0"></nb-grid>',
  '<nb-button open="x" close></nb-button>', '<nb-unknown></nb-unknown>', '<nb-dialog></nb-dialog>',
  '<nb-card><nb-slot name="wrong"></nb-slot></nb-card>', '<i id="x"></i><nb-input id="x"></nb-input>',
  '<nb-button open="absent"></nb-button>', '<!doctype html><label for="missing">A</label>',
  '<button data-nb-toggle="dialog">A</button>', '<nb-select id="a-b" searchable></nb-select><nb-select id="a_b" searchable></nb-select>',
  '<nb-input error="Invalid" aria-invalid="false"></nb-input>', '<nb-button open="x" aria-controls="y">Open</nb-button><dialog id="x"></dialog>',
  '<button data-nb-target="#d" data-nb-toggle="dialog"></button><div id="d"></div>',
  '<nb-button open="d"></nb-button>'.repeat(2)+'<nb-dropdown id="d"></nb-dropdown>',
  '<b>{{nb:missing</b>', '&#123;{nb:missing}}', '<nb-card title="A"><nb-slot name="header">B</nb-slot></nb-card>',
  '<nb-use src="missing.html"></nb-use>', '<nb-include src="../outside.html"></nb-include>',
  '<nb-use src="https://example.org/card.html"></nb-use>', '<nb-use src="{{nb:path}}"></nb-use>',
  '<nb-layout src="missing.html"></nb-layout><b>after</b>', '<nb-slot></nb-slot>', '<nb-column></nb-column>',
  '<nb-card title="x" title="y"></nb-card>', '<nb-card>\n  茶🌿<nb-unknown></nb-unknown></nb-card>',
  '<div attr="x" a=></div>', '<nb-card title="A"', '<div/>', '<a href="&amp"></a>',
  '<!-- missing', '<script>this', '<html><head></head><head></head></html>',
  '<nb-card>\r\nX\r\n🌿<nb-bad></nb-bad></nb-card>', '🌿'.repeat(110)+'<nb-bad></nb-bad>',
  '<nb-card><nb-tag></nb-card></nb-tag>', '<div data-nb-tooltip data-nb-toggle="tooltip" data-nb-target="#x"></div>',
  '<select><nb-tag/></select>', '<table><nb-button/></table>',
  '<nb-tabs><nb-tab title="A" selected></nb-tab><nb-tab title="B" selected disabled="false"></nb-tab></nb-tabs>',
  '<nb-tabs><nb-tab></nb-tab><nb-tab title="B" disabled="false"></nb-tab></nb-tabs>',
  '<nb-input id="a" id="b"></nb-input>',
  '<nb-card title="x" title="y"></nb-card><nb-input/>',
  ...['thead','tbody','tfoot','colgroup','tr','option'].map(tag=>'<'+tag+'><nb-button>X</nb-button></'+tag+'>'),
]) add(source);

add('<nb-future><nb-tag>Hi</nb-tag></nb-future>',{strict:false});
add('<!doctype html><label for="missing">Name</label>',{strict:false});
add('<button data-nb-toggle="dialog">Go</button>',{manual:true});
add('<nb-tag></nb-tag>',{filename:'../outside.html'});
add('<nb-button></nb-button>',{maxBytes:37,htmlMode:'compact'});
add('<div>'.repeat(201));

function compare() {
  const inputs=cases.map(({input})=>input);
  const goldens=readFileSync(join(here,'tests/node-golden.txt'),'utf8').trim().split('\n');
  assert.equal(goldens.length,cases.length);
  const reference=batch(inputs.map(({source,...settings})=>({op:'html',source,settings})));
  for (const [i,response] of reference.entries()) {
    const value=response.Ok ?? response.Err;
    if (cases[i].label) assert.ok(value.html,cases[i].label);
    assert.equal(digest(value),goldens[i],'Node compatibility case '+i+' '+inputs[i].source.slice(0,80));
    cases[i].expected=value;
  }
  const data=[...inputs,...inputs.map(input=>({...input,htmlMode:'minimal'}))].map(input=>JSON.stringify(input)).join('\n')+'\n';
  const lines=execFileSync('cargo',['run','--quiet','--locked','--example','compile_html'],{
    cwd:here, input:data, encoding:'utf8', maxBuffer:16*1024*1024
  }).trimEnd().split('\n');
  assert.equal(lines.length,cases.length*2);
  const trees=batch(cases.flatMap(({expected},i)=>{
    if (expected.code) return [];
    const document=/<(!doctype|html|head|body)\b/i.test(expected.html);
    return [expected.html,JSON.parse(lines[i+cases.length]).html].map(source=>({op:'parse',source,document}));
  }));
  let cursor=0,errors=0,warnings=0,failures=0;
  for (const [i,{input,expected}] of cases.entries()) {
    const actual=JSON.parse(lines[i]);
    if (expected.code) errors++;
    warnings+=expected.warnings?.length ?? 0;
    try {
      assert.deepEqual(actual,expected);
      if (expected.options) assert.deepEqual(Object.keys(actual.options),Object.keys(expected.options));
      // Minimal HTML can differ in syntax only. Keep whitespace, comments,
      // element namespaces, diagnostics, bindings and option values observable.
      const minimal=JSON.parse(lines[i+cases.length]);
      if (expected.code) assert.deepEqual(minimal,expected);
      else {
        const original=trees[cursor++],optimized=trees[cursor++];
        assert.ok(Buffer.byteLength(minimal.html)<=Buffer.byteLength(expected.html));
        assert.deepEqual({...minimal,html:unwrap(optimized)},{...expected,html:unwrap(original)});
      }
    } catch (error) {
      failures++;
      console.error(input.filename ?? input.source.slice(0,110),input.htmlMode ?? 'readable',error.message.slice(0,1200));
    }
  }
  console.log('Node golden outputs',version,'vs Rust |',cases.length,'cases in both exact and minimal comparisons,',errors,'errors expected,',warnings,'warnings expected,',failures,'differences');
  assert.equal(failures,0);
}

const cwd=realpathSync(mkdtempSync(join(tmpdir(),'netbaui-parity-')));
try {
  const write=(name,source)=>{
    const path=join(cwd,name);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,source);
  };
  const scoped=(source,opts={})=>add(source,{cwd,filename:'pages/index.html',...opts});
  write('base.html','<!doctype html><title>{{nb:title}}</title><nb-include src="./heading.html"></nb-include><main><nb-slot></nb-slot></main><footer><nb-slot name="foot">fallback</nb-slot></footer>');
  write('heading.html','<strong>{{nb:title}}</strong>');
  write('card.html','<nb-card title="{{nb:name}}"><nb-slot></nb-slot><nb-slot name="footer">F</nb-slot></nb-card>');
  write('field.html','<span title="&#123;{nb:label}}">&#123;{nb:label}}</span>');
  write('cycle.html','<nb-include src="./cycle.html"></nb-include>');
  write('nested.html','<nb-include src="./bad.html"></nb-include>');
  write('bad.html','\n  <nb-missing></nb-missing>');
  write('inert.html','<script>{{nb:name}}</script><style>{{nb:name}}</style><pre>{{nb:name}}</pre><template>{{nb:name}}</template>');
  const use='<nb-use src="../card.html" name="&lt;茶&gt; &amp; &quot;">A<nb-slot name="footer">B</nb-slot></nb-use>';
  scoped('<!--a--><nb-layout src="../base.html" title="Tea">'+use.repeat(2)+'<nb-slot name="foot">C</nb-slot></nb-layout>');
  scoped('<nb-layout src="../base.html" title="T"></nb-layout>');
  scoped('<nb-use src="../field.html" label="Tea"></nb-use>');
  scoped('<nb-use src="../field.html" label="&lt;X&gt;"></nb-use><nb-use src="../field.html" label="二"></nb-use>');
  scoped('<nb-use src="../inert.html" name="literal"></nb-use>');
  scoped('<nb-include src="../nested.html"></nb-include><nb-include src="../bad.html"></nb-include>',{strict:false});
  scoped('<nb-include src="../cycle.html"></nb-include>');
  scoped('<nb-include src="../nested.html"></nb-include>');
  scoped('<nb-include src="../nested.html"></nb-include>',{depth:2});
  scoped('<nb-include src="../nested.html"></nb-include>',{maxBytes:50});
  scoped(use.repeat(2),{maxBytes:350});
  scoped('<nb-use src="../card.html" name="x"><nb-slot name="x">unused</nb-slot></nb-use>');
  scoped('<nb-use src="../card.html" name="x"><nb-slot></nb-slot>X</nb-use>');
  for(const [i,body] of ['{{nb:missing}}','<nb-slot></nb-slot>'.repeat(2),'<b onclick="{{nb:name}}"></b>',
    '<a href="javascript:{{nb:name}}">Bad</a>','<nb-include src="{{nb:name}}"></nb-include>'].entries()) {
    write('case'+i+'.html',body);
    scoped(use.replace('card.html','case'+i+'.html'));
  }
  if (process.platform!=='win32') {
    symlinkSync(join(cwd,'card.html'),join(cwd,'link.html'));
    scoped(use.replace('card.html','link.html'));
  }
  compare();
} finally {
  rmSync(cwd,{recursive:true,force:true});
}
