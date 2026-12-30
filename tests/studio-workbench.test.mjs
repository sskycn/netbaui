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

test('moving an asset or a module updates static links in one checked transaction',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  const call=async(path,body={},expected=200)=>{
    const response=await fetch(studio+path,{method:'POST',headers,body:JSON.stringify(body)});
    const data=await response.json();
    assert.equal(response.status,expected,JSON.stringify(data).slice(0,400));
    return data;
  };
  const file=name=>join(cwd,'src',name);
  const {revision,assets}=await call('work/tree');
  const plan=(operation,status)=>call('work/plan',{operation,revision},status);
  const apply=({id},status)=>call('apply',{id},status);
  const icon=assets+'/icon.svg';
  const svg='<svg xmlns="http://www.w3.org/2000/svg"><circle r="6"/></svg>';
  const upload={kind:'asset',to:icon,data:Buffer.from(svg).toString('base64')};
  await apply(await plan(upload));
  assert.equal(readFileSync(file(icon),'utf8'),svg);
  await plan(upload,409);
  const data=await call('work/read',{entry:icon});
  assert.equal(data.image,'data:image/svg+xml;base64,'+upload.data);
  const replacement=await plan({...upload,digest:data.digest,data:Buffer.from(svg.replace('6','8')).toString('base64')});
  writeFileSync(file(icon),svg+'\n');
  await apply(replacement,409);
  assert.equal(readFileSync(file(icon),'utf8'),svg+'\n');
  await plan({...upload,to:assets+'/a.png'},409);
  const files={
    'ui.html':`<!-- ${icon} --><img src="./${icon}"><a href="#fixed">x</a>`,
    'a.css':`/* keep */ .card { background-image: url("./${icon}"); }`,
    'a.ts':`import { foo } from './impl.ts'; const s: string = './impl.ts';`,
    'b.js':`export {foo} from './impl.ts';`,
    'impl.ts':`export const foo: number = 1;`,
    'card.html':`<nb-use src="./ui.html"></nb-use>`
  };
  for(const [name,text] of Object.entries(files))writeFileSync(file(name),text);
  const uses=await call('work/uses');
  assert.deepEqual(uses[icon],['a.css','ui.html']);
  assert.deepEqual(uses['impl.ts'],['a.ts','b.js']);
  assert.deepEqual(uses['ui.html'],['card.html']);
  const moved=assets+'/next.svg';
  const proposed=await plan({kind:'move',from:icon,to:moved});
  assert.equal(proposed.changes.length,4);
  await apply(proposed);
  assert.equal(readFileSync(file('ui.html'),'utf8'),files['ui.html'].replace('./'+icon,'./'+moved));
  assert.equal(readFileSync(file('a.css'),'utf8'),files['a.css'].replace(icon,moved));
  const move={kind:'move',from:'impl.ts',to:'lib/base.ts'};
  const p=await plan(move);
  writeFileSync(file('b.js'),files['b.js']+'\n');
  await apply(p,409);
  assert.equal(readFileSync(file('a.ts'),'utf8'),files['a.ts']);
  assert.ok(!existsSync(file('lib/base.ts')));
  assert.ok(existsSync(file('impl.ts')));
  await apply(await plan(move));
  assert.equal(readFileSync(file('a.ts'),'utf8'),files['a.ts'].replace('./impl.ts','./lib/base.ts'));
  assert.equal(readFileSync(file('b.js'),'utf8'),files['b.js'].replace('./impl.ts','./lib/base.ts')+'\n');
  await apply(await plan({kind:'move',from:'ui.html',to:'lib/ui.html'}));
  assert.equal(readFileSync(file('card.html'),'utf8'),files['card.html'].replace('./ui.html','./lib/ui.html'));
  assert.equal(readFileSync(file('lib/ui.html'),'utf8'),files['ui.html'].replace('./'+icon,'../'+moved));
},'minimal'));

test('independent edits merge and history refuses partial replay across tabs',async()=>{
  const {changes,mergeText}=await import('../compiler/rust/src/dev/studio/drafts.js');
  assert.equal(mergeText('abc','Abc','abC'),'AbC');
  assert.equal(mergeText('abc','aBc','aXC'),null);
  assert.equal(mergeText('abc','0abc','1abc'),null);
  const undo={},redo={},warnings=[];
  const [a,b]=['page','style'].map(entry=>({entry,past:[],future:[],text:entry}));
  let active=a;
  const tabs=new Map([[a.entry,a],[b.entry,b]]);
  const h=changes(undo,redo,tabs,()=>active,()=>{},msg=>warnings.push(msg));
  h.commit([{t:a,text:'pageX'},{t:b,text:'styleX'}]);
  active=b;
  h.commit([{t:b,text:'styleY'}]);
  active=a;
  undo.onclick();
  assert.deepEqual([a.text,b.text,warnings.length],['pageX','styleY',1]);
  active=b;
  undo.onclick();
  undo.onclick();
  assert.deepEqual([a.text,b.text],['page','style']);
  redo.onclick();
  assert.deepEqual([a.text,b.text],['pageX','styleX']);
  tabs.delete('page');
  undo.onclick();
  assert.equal(warnings.length,2);
  assert.deepEqual([a.text,b.text],['pageX','styleX']);
});
