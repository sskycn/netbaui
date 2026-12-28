import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileHTML, definitions } from '../src/index.mjs';

const json = path => JSON.parse(readFileSync(new URL(path,import.meta.url)));
const fixtures = json('./mappings.json');
const { classes } = json('../../docs/public-api.json');
const html = source => compileHTML(source).html;
const rejects = (source,code) => assert.throws(() => html(source),{code});

test('every definition has a golden example', () => assert.deepEqual(Object.keys(definitions),Object.keys(fixtures)));
for (const [name,fixture] of Object.entries(fixtures)) {
  test('native output and dependencies of nb-' + name, () => {
    const {source,html:expected,actions = [],options = {}} = fixture;
    assert.deepEqual(compileHTML(source),{html:expected,actions,options,warnings:[]});
    for (const [,list] of expected.matchAll(/class="([^"]+)"/g)) {
      for (const cls of list.split(' ')) assert.ok(classes.includes(cls),cls);
    }
    const withAttr = attr => source.replace('<nb-' + name,'<nb-' + name + ' ' + attr);
    assert.match(html(withAttr('class="mine mine" data-scope="茶"')),/ mine"[^>]*data-scope="茶"/);
    rejects(withAttr('imaginary'),'NB1002');
  });
}

test('variants and sizes use real classes, default md has no suffix', () => {
  const states = 'success danger info warning';
  for (const [name,values] of Object.entries({button:'primary secondary outline ghost danger',tag:'primary '+states,badge:'primary '+states,alert:states})) {
    for (const variant of values.split(' ')) {
      const cls = 'nb-' + name + '-' + variant;
      assert.ok(classes.includes(cls));
      assert.ok(html('<nb-'+name+' variant="'+variant+'"></nb-'+name+'>').includes(cls));
    }
  }
  for (const name of ['input','select','textarea','button','dialog']) {
    for (const size of ['md','sm','lg']) {
      const cls = 'nb-' + name + '-' + size;
      const value = html('<nb-'+name+' title="X" size="'+size+'"></nb-'+name+'>');
      assert.equal(value.includes(cls),size !== 'md');
      assert.equal(classes.includes(cls),size !== 'md');
    }
  }
  assert.match(html('<nb-grid columns="auto" gap="6" style="--nb-gap:0"></nb-grid>'),/space-6\);--nb-gap:0" class="nb-grid nb-grid-auto"/);
  assert.match(html('<nb-button block class="nb-button mine">X</nb-button>'),/class="nb-button nb-button-block mine"/);
});

test('native fields preserve attributes on the real control and associate descriptions', () => {
  const attrs = 'id="a" type="number" min="1" max="9" step="2" name="a" value="3" readonly disabled required tabindex="0" placeholder="A" autocomplete="off" title="x"';
  const result = html('<i id="help"></i><nb-input label="Area" '+attrs+' help="Units" error="Too big" aria-describedby="help"></nb-input>');
  assert.ok(result.includes('<input class="nb-input" ' + attrs.replace(/readonly disabled required/,'readonly="" disabled="" required=""')));
  assert.match(result,/for="a">Area/);
  assert.match(result,/aria-describedby="help nb-1 nb-2" aria-invalid="true"/);
  assert.match(html('<nb-select multiple disabled><option selected>42</option></nb-select>'),/multiple="" disabled=""/);
  assert.match(html('<nb-textarea minlength="2" maxlength="3" readonly></nb-textarea>'),/minlength="2" maxlength="3" readonly=""/);
  assert.equal(html('<nb-card></nb-card>'),'<section class="nb-card"></section>');
  assert.equal(html('<input disabled="false">'),'<input disabled="false">');
});

test('HTML parsing preserves Unicode, foreign elements and inert text', () => {
  const body = '<!-- <nb-ghost> --><x-box>茶 🌿 &amp; <br></x-box><svg viewBox="0 0 1 1"><path></path></svg>' +
    '<style>b::before{content:"<nb-tag>"}</style><script>const raw="<nb-button>";</script>' +
    '<textarea>&lt;nb-tag&gt;</textarea><pre>\n\n  x  y </pre><template><b>Hi</b></template>';
  assert.equal(html('<!doctype html><html><head></head><body>'+body+'</body></html>'),
    '<!DOCTYPE html><html><head></head><body>'+body+'</body></html>');
  assert.equal(html('<code><b><nb-tag>A</nb-tag></b></code>'),'<code><b>&lt;nb-tag&gt;A&lt;/nb-tag&gt;</b></code>');
  assert.equal(html('<pre>{{nb:example}}</pre>'),'<pre>{{nb:example}}</pre>');
  assert.equal(html('{{ rust }} {% if x %}'), '{{ rust }} {% if x %}');
});

test('IDs, references and explicit application options are deterministic', () => {
  const source = '<nb-input label="X"></nb-input>'.repeat(2)+'<span id="nb-1"></span>';
  assert.equal(html(source),html(source));
  assert.match(html(source),/for="nb-2".*id="nb-2".*for="nb-3".*id="nb-3"/);
  const result = compileHTML('<nb-button open="x">Open</nb-button><nb-dialog title="D" id="x"></nb-dialog>');
  assert.match(result.html,/data-nb-toggle="dialog" data-nb-target="#x" aria-controls="x"/);
  assert.deepEqual(result.actions,[{kind:'dialog',id:'nb-2',target:'#x'}]);
  const opts = compileHTML('<nb-select id="1-a" searchable></nb-select><nb-table id="t" row-key="id" pagination><nb-column field="id" searchable></nb-column></nb-table>');
  assert.deepEqual(opts.options,{_1_aOptions:{searchable:true},tOptions:{rowKey:'id',pagination:true,columns:[{field:'id',title:'id',searchable:true}]}});
  assert.deepEqual(opts.actions,[]);
  const warning = compileHTML('<nb-new></nb-new>',{strict:false});
  assert.equal(warning.html,'<nb-new></nb-new>');
  assert.equal(warning.warnings[0].severity,'warning');
});

test('malformed, ambiguous and unresolved input gets stable diagnostics', () => {
  for (const source of [
    '<nb-input/><b>after</b>','<nb-card>','<nb-form><form></form></nb-form>',
    '<form><form></form></form>','<p><nb-card></nb-card></p>','<table><nb-button></nb-button></table>',
    '<select><nb-button></nb-button></select>','<nb-select><div></div></nb-select>',
    '<svg><nb-tag></nb-tag></svg>','<template><nb-input></nb-input></template>',
    '<nb-button><input></nb-button>','<nb-tab></nb-tab>','<nb-input>42</nb-input>',
    '<nb-tabs><nb-tab title="A" disabled></nb-tab></nb-tabs>','<nb-accordion>A</nb-accordion>'
  ]) rejects(source,'NB1004');
  for (const source of ['<nb-input required="false"></nb-input>','<nb-button variant="other"></nb-button>',
    '<nb-grid columns="0"></nb-grid>','<nb-button open="x" close></nb-button>']) rejects(source,'NB1002');
  rejects('<nb-unknown></nb-unknown>','NB1001');
  rejects('<nb-dialog></nb-dialog>','NB1003');
  rejects('<nb-card><nb-slot name="wrong"></nb-slot></nb-card>','NB4002');
  rejects('<i id="x"></i><nb-input id="x"></nb-input>','NB3001');
  rejects('<nb-button open="absent"></nb-button>','NB3002');
  rejects('<!doctype html><label for="missing">A</label>','NB3002');
  rejects('<button data-nb-toggle="dialog">A</button>','NB3002');
});

test('configuration symbols, native targets and generated accessibility states cannot conflict', () => {
  rejects('<nb-select id="a-b" searchable></nb-select><nb-select id="a_b" searchable></nb-select>','NB3001');
  rejects('<nb-input error="Invalid" aria-invalid="false"></nb-input>','NB1002');
  rejects('<nb-button open="x" aria-controls="y">Open</nb-button><dialog id="x"></dialog>','NB1002');
  rejects('<button data-nb-target="#d" data-nb-toggle="dialog"></button><div id="d"></div>','NB3002');
  rejects('<nb-button open="d"></nb-button>'.repeat(2)+'<nb-dropdown id="d"></nb-dropdown>','NB3002');
  rejects('<b>{{nb:missing</b>','NB4001');
  const {actions} = compileHTML('<nb-button open="d">X</nb-button><nb-collapse id="d" title="More"></nb-collapse>');
  assert.deepEqual(actions,[{id:'nb-1',kind:'collapse',target:'#d'}]);
});
