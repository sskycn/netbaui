import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs';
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
  await apply(await plan({kind:'copy',from:'ui.html',to:'lib/clone.html'}));
  assert.equal(readFileSync(file('card.html'),'utf8'),files['card.html']);
  assert.equal(readFileSync(file('lib/clone.html'),'utf8'),files['ui.html'].replace('./'+icon,'../'+moved));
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

test('branch cuts and close propagate across chained multi-file commands',async()=>{
  const {changes,mergeText,mergeBlocks}=await import('../compiler/rust/src/dev/studio/drafts.js');
  const [a,b,c]=['a','b','c'].map(entry=>({entry,past:[],future:[],text:entry}));
  const undo={},redo={},tabs=new Map([a,b,c].map(t=>[t.entry,t]));
  let active=a;
  const h=changes(undo,redo,tabs,()=>active,()=>{},()=>{});
  const edit=(...files)=>h.commit(files.map(t=>({t,text:t.text+'!'})));
  edit(a,b);
  edit(b,c);
  assert.equal(undo.disabled,true);
  active=b;
  undo.onclick();
  undo.onclick();
  active=a;
  edit(a);
  active=c;
  h.update();
  assert.equal(redo.disabled,true);
  assert.equal(b.future.length,0);
  edit(a,b);
  edit(b,c);
  h.forget(c);
  assert.equal(a.past.length,0);
  assert.equal(b.past.length,0);
  const raw='\uFEFF<!-- keep -->\r\n  <p class="a">Title</p>\n  <b>Other</b>\r\n';
  const ours=raw.replace('"a"','"wide"').replace('Other','Other!');
  const theirs=raw.replace('Title','Heading');
  assert.equal(mergeText(raw,ours,theirs),ours.replace('Title','Heading'));
  const overlap=mergeBlocks('a\nb\nc\nd\n','A\nb\nC\nD\n','1\nB\n3\nd\n');
  assert.deepEqual(overlap.filter(p=>typeof p!=='string').map(p=>p.original),['a','c']);
  assert.equal(overlap.map(p=>p.ours??p).join(''),'A\nB\nC\nD\n');
});


test('project draft transactions retain active conflicts and recover a torn manifest',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  async function call(data={},status=200){
    const r=await fetch(studio+'work/drafts',{method:'POST',headers,body:JSON.stringify(data)});
    const result=await r.json();
    assert.equal(r.status,status,JSON.stringify(result).slice(0,200));
    return result;
  }
  const entry='pages/new.html';
  const write=(i,session='a',parent)=>({session:session.repeat(32),changes:[{entry,time:i,text:'<p>'+i+'</p>',base:'',parent}]});
  const empty=await call();
  assert.equal(empty.records.length,0);
  const one=await call(write(1));
  const version=one.records[0].version;
  const two=await call(write(2,'b',version));
  const three=await call(write(3,'c',version));
  assert.equal(three.records.filter(v=>v.active).length,2);
  const invalid=write(4);
  invalid.changes.push({entry:'pages/other.html',time:4,text:'Unsafe',base:'',digest:'invalid'});
  await call(invalid,409);
  assert.deepEqual(await call(),three);
  await call({version,key:'wrong'},409);
  const drafts=join(cwd,'.netbaui/drafts');
  const dir=join(drafts,readdirSync(drafts).find(f=>/^[a-f0-9]{64}$/.test(f)));
  writeFileSync(join(dir,'index.json'),'{');
  const recovered=await call();
  assert.equal(recovered.recovered,true);
  assert.deepEqual(recovered.records,two.records);
  const old=two.records[0];
  assert.equal((await call({version:old.version,key:old.key})).text,'<p>2</p>');
  let next;
  for(let i=5;i<20;i++)next=await call(write(i));
  assert.equal(next.records.length,12);
  assert.equal(next.records.filter(v=>v.active).length,2);
  assert.equal((await call({version:old.version})).text,'<p>2</p>');
  assert.ok(!existsSync(join(cwd,'src',entry)));
  assert.ok(!existsSync(join(cwd,'dist/.netbaui')));
},'minimal'));

test('line diff handles repeated suffixes and overlapping CRLF changes without stalling',async()=>{
  const {mergeBlocks}=await import('../compiler/rust/src/dev/studio/drafts.js');
  const raw='\uFEFF<div>\r\n  First\r\n  Second\r\n  Third\r\n</div>';
  const parts=mergeBlocks(raw,raw.replace('First','My').replace('Third','My third'),raw.replace('First','Your').replace('Second','Your second'));
  assert.equal(parts.filter(p=>typeof p!=='string').length,1);
  assert.equal(parts.map(p=>p.theirs??p).join(''),'\uFEFF<div>\r\n  Your\r\n  Your second\r\n  My third\r\n</div>');
});

test('reopening a path from an undone create does not resurrect or replace the new tab',async()=>{
  const {changes}=await import('../compiler/rust/src/dev/studio/drafts.js');
  const tab=(entry,text)=>({entry,text,past:[],future:[],digest:null});
  const page=tab('index.html','A'),part=tab('part.html','');
  const tabs=new Map([[page.entry,page],[part.entry,part]]);
  const undo={},redo={};
  const h=changes(undo,redo,tabs,()=>page,()=>{},()=>{});
  h.commit([{t:page,text:'B'},{t:part,text:'New',create:true}]);
  undo.onclick();
  assert.equal(redo.disabled,false);
  assert.equal(tabs.has(part.entry),false);
  const other=tab('part.html','Independent');
  tabs.set(part.entry,other);
  h.reopened(part.entry);
  assert.equal(redo.disabled,true);
  redo.onclick();
  assert.equal(page.future.length,0);
  assert.equal(page.text,'A');
  assert.equal(other.text,'Independent');
});

test('draft branch capacity rejects the entire update and keeps every active version',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  const send=body=>fetch(studio+'work/drafts',{method:'POST',headers,body:JSON.stringify(body)});
  const entry='pages/pending.html';
  let saved;
  for(let i=0;i<13;i++){
    const r=await send({session:i.toString(16).repeat(32),changes:[{entry,time:i,text:'v'+i,base:''}]});
    if(i===12){assert.equal(r.status,409);break;}
    assert.equal(r.status,200);
    saved=await r.json();
  }
  assert.deepEqual(await (await send({})).json(),saved);
  const v=saved.records.at(-1);
  assert.equal((await (await send({version:v.version,key:v.key})).json()).text,'v0');
  const root=join(cwd,'.netbaui/drafts');
  const dir=join(root,readdirSync(root).find(f=>f.length===64));
  writeFileSync(join(dir,v.key+'.draft'),'torn');
  assert.equal((await send({version:v.version})).status,409);
  assert.equal((await (await send({version:saved.records[0].version})).json()).text,'v11');
},'minimal'));

test('published changes require a fresh draft index and cleanup cannot retire other heads',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  async function post(path,body={},status=200){
    const r=await fetch(studio+path,{method:'POST',headers,body:JSON.stringify(body)});
    const data=await r.json();
    assert.equal(r.status,status,JSON.stringify(data).slice(0,200));
    return data;
  }
  const entry='pages/index.html';
  const {revision}=await post('work/tree');
  const {text,digest}=await post('work/read',{entry});
  const write=(session,time)=>post('work/drafts',{session:session.repeat(32),changes:[{entry,text:text+time,digest,base:text,time}]});
  const initial=await write('a',1);
  const request={revision,edits:[{entry,digest,text:text+' '}],draftStamp:initial.stamp};
  const {id}=await post('work/plan',request);
  await write('b',2);
  await post('apply',{id},409);
  await post('work/plan',request,409);
  const latest=await write('a',3);
  assert.ok(latest.used>0 && latest.used<latest.capacity);
  const prune={session:'a'.repeat(32),prune:entry};
  await post('work/drafts',{...prune,stamp:initial.stamp},409);
  const result=await post('work/drafts',{...prune,stamp:latest.stamp});
  assert.deepEqual(result.records,latest.records.filter(v=>v.active));
  assert.equal(result.records.length,2);
  assert.equal(readFileSync(join(cwd,'src',entry),'utf8'),text);
},'minimal'));

test('page data emission rejects cycles, credentials and edited controllers and preserves user code',async()=>{
  const {emit,parseModule}=await import('../compiler/rust/src/dev/studio/data-source.js');
  const source=sources=>({sources,bindings:[],events:[]});
  const cycle=source([{name:'items',type:'api',method:'GET',url:'/api',params:{q:'$filter'}},{name:'filter',type:'derived',from:'items'}]);
  assert.throws(()=>emit(cycle),/循环依赖/);
  const api=source([{name:'products',type:'api',method:'GET',url:'/products',headers:{Authorization:'test'}}]);
  assert.throws(()=>emit(api),/敏感/);
  assert.throws(()=>emit({...source([{name:'text',type:'state'}]),bindings:[{target:'host',source:'text',kind:'attr',key:'onclick'}]}),/属性/);
  delete api.sources[0].headers;
  const prefix='\uFEFF// handwritten\r\n',suffix='// more hooks\r\n';
  const code=emit(api);
  const authored=prefix+code.replaceAll('\n','\r\n')+suffix;
  const result=parseModule(authored);
  assert.deepEqual(result.model,api);
  assert.equal(result.prefix,prefix);
  assert.equal(result.suffix,suffix);
  assert.doesNotMatch(code,/postMessage|createTable|createRepeat|createForm/);
  assert.throws(()=>parseModule(code.replace('new Map()','custom()')),/源码模式/);
  assert.equal(parseModule(code.replace('/products','/items')).model.sources[0].url,'/items');
});

test('moving module sources rebases the optional file list and rejects stale manifest writes',()=>workspace(async(studio,app,cwd)=>{
  const headers={...await studioHeaders(studio),'Content-Type':'application/json'};
  const call=async(path,body={},status=200)=>{
    const response=await fetch(studio+path,{method:'POST',headers,body:JSON.stringify(body)});
    const data=await response.json();
    assert.equal(response.status,status,JSON.stringify(data).slice(0,400));
    return data;
  };
  const file=entry=>join(cwd,'src',entry),entry='pages/catalog.html';
  const item={id:'products',title:'Catalog',version:'1.0.0',entry,files:[entry],roles:[],depends:[]};
  const saved=JSON.stringify({version:1,modules:[item]},null,2)+'\n';
  writeFileSync(file(entry),'<h1>Catalog</h1>');
  writeFileSync(file('modules.json'),saved);
  const {revision}=await call('work/tree');
  const to='pages/catalogue.html';
  const move=()=>call('work/plan',{revision,operation:{kind:'move',from:entry,to}});
  const stale=await move();
  writeFileSync(file('modules.json'),saved.replace('Catalog','New name'));
  await call('apply',{id:stale.id},409);
  assert(existsSync(file(entry)));
  await call('apply',{id:(await move()).id});
  const updated=JSON.parse(readFileSync(file('modules.json'),'utf8')).modules[0];
  assert.deepEqual(updated,{...item,title:'New name',entry:to,files:[to]});
},'minimal'));
