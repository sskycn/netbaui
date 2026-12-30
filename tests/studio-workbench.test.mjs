import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { studioHeaders, workspace } from './studio-workspace.mjs';
import { definitions, compileHTML } from '../compiler/src/index.mjs';
import { definitions as catalog, library, accepts } from '../compiler/rust/src/dev/studio/library.js';
import { typed, splice } from '../compiler/rust/src/dev/studio/ranges.js';

test('each compiler component has an insertable, compilable Studio example',()=>{
  const all=JSON.parse(readFileSync(new URL('../docs/public-api.json',import.meta.url))).components;
  for(const {name} of all){
    const tag=name==='app-layout'?'nb-app':'nb-'+name;
    assert.ok(library.some(d=>d.key===tag || d.key===name),name);
  }
  for(const {key,source} of library){
    const wrapped=key==='nb-tab'?'<nb-tabs>'+source+'</nb-tabs>':
      key==='nb-column'?'<nb-table id="test">'+source+'</nb-table>':source;
    assert.ok(compileHTML(wrapped).html,key);
  }
  for(const key of Object.keys(definitions)){
    const d=catalog.get('nb-'+key);
    assert.equal(d.native,definitions[key][0]);
    assert.ok(d.name && d.events.length);
    assert.ok(compileHTML(d.source).html,key);
  }
  assert.equal(new Set(library.map(d=>d.key)).size,library.length);
  assert.equal(accepts('nb-tabs','div'),false);
  assert.equal(accepts('nb-tabs','nb-tab'),true);
  assert.equal(accepts('input','span'),false);
});

test('byte range edits preserve mixed newlines, BOM, dynamic logic and comments',()=>{
  const raw='\uFEFF---\r\ntitle: 文\n---\r\n<!-- 😀 -->\r<p>old</p>\n@if(active) { @name }\r\n';
  const i=Buffer.byteLength(raw.slice(0,raw.indexOf('old')));
  const after=splice(raw,[{start:i,end:i+3,value:'新文本'}]);
  assert.equal(after,raw.replace('old','新文本'));
  assert.equal(typed(raw,after.replace(/\r\n?/g,'\n'),'\r\n'),after);
  assert.throws(()=>splice(raw,[{start:1,end:2,value:'bad'}]));
});

test('file and folder changes are reviewed, scoped to source and checked again at apply',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  async function call(path,data={},status=200){
    const response=await fetch(studio+path,{method:'POST',headers,body:JSON.stringify(data)});
    const json=await response.json();
    assert.equal(response.status,status,JSON.stringify(json).slice(0,500));
    return json;
  }
  const {revision}=await call('work/tree');
  const review=(request,status)=>call('work/plan',{revision,...request},status);
  const apply=({id},status)=>call('apply',{id},status);
  const op=async operation=>apply(await review({operation}));
  const file=name=>join(cwd,'src',name);
  const entry='pages/index.html';
  const {digest,text}=await call('work/read',{entry});
  const next=text.replace('<body>','<body><!-- 原样 -->');
  for(const entry of ['../index.html','/pages/index.html','pages//index.html','.config.js','x\\y.js','a:foo.ts','data.json']){
    await review({edits:[{entry,text:'x'}]},409);
  }
  await op({kind:'mkdir',to:'parts'});
  await op({kind:'mkdir',to:'parts/empty'});
  const edits=[{entry,digest,text:next},...['ts','js','css'].map(ext=>({entry:'parts/base.'+ext,text:'/* 保留 */\r\n'}))];
  const plan=await review({edits});
  assert.equal(readFileSync(file(entry),'utf8'),text);
  writeFileSync(file(entry),text+'\n');
  await apply(plan,409);
  assert.equal(existsSync(file('parts/base.ts')),false);
  await review({edits},409);
  writeFileSync(file(entry),text);
  const saved=await apply(await review({edits}));
  assert.ok(saved.totals.html>0);
  assert.equal(readFileSync(file(entry),'utf8'),next);
  const copy={kind:'copy',from:'parts',to:'backup'};
  const stale=await review({operation:copy});
  writeFileSync(file('parts/base.ts'),'export const x: number = 1;');
  await apply(stale,409);
  assert.equal(existsSync(file('backup')),false);
  await op(copy);
  assert.ok(existsSync(file('backup/empty')));
  await op({kind:'move',from:'backup/base.ts',to:'backup/renamed.ts'});
  assert.equal(readFileSync(file('backup/renamed.ts'),'utf8'),'export const x: number = 1;');
  const move={kind:'move',from:'backup',to:'archive'};
  const pending=await review({operation:move});
  writeFileSync(file('backup/late.js'),'// arrived');
  await apply(pending,409);
  assert.equal(readFileSync(file('backup/late.js'),'utf8'),'// arrived');
  assert.ok(existsSync(file('backup/empty')));
  assert.ok(existsSync(file('backup/renamed.ts')));
  assert.equal(existsSync(file('archive')),false);
  await op(move);
  assert.ok(existsSync(file('archive/empty')));
  assert.equal(existsSync(file('backup')),false);
  await review({operation:{kind:'move',from:'parts',to:'archive'}},409);
  mkdirSync(file('parts/.private'));
  await review({operation:copy},409);
  if(process.platform!=='win32'){
    symlinkSync(file('archive'),file('linked'));
    await call('work/read',{entry:'linked/renamed.ts'},409);
    await review({operation:{kind:'mkdir',to:'linked/unsafe'}},409);
  }
},'minimal'));
