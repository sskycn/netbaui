// Optional contributor check. Both the host and the SSR fixture bind to loopback.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { root } from '../../compiler/src/native.mjs';
import { startSite } from '../../tests/serve-site.mjs';

assert.ok(process.argv[2] && process.env.NETBAUI_RS,
  'Set NETBAUI_RS to a native installation and supply the NetbaServer checkout as the argument.');
const compiler = resolve(process.env.NETBAUI_RS);
const server = resolve(process.argv[2]);
const sample = join(root,'compiler/examples/cargo');
const work = mkdtempSync(join(tmpdir(),'netbaui-host-'));
const app = join(work,'fleetdesk');
const base = process.argv[3] || '/ops/';
// The embedded output is owned by its source root. Each fixture needs its own Cargo OUT_DIR.
const target = join(work,'target');

function buildHost() {
  cpSync(join(root,'examples/applications/fleetdesk'),app,{recursive:true});
  const cli = (...args)=>execFileSync(compiler,args,{cwd:app,env:{...process.env,PATH:''}});
  cli('openapi','--write');
  cli('openapi','--check');
  cli('release','site');
  mkdirSync(join(work,'src'));
  copyFileSync(join(sample,'netbaserver.rs'),join(work,'src/website.rs'));
  copyFileSync(new URL('netbaserver.rs',import.meta.url),join(work,'src/main.rs'));
  copyFileSync(join(sample,'build.rs'),join(work,'build.rs'));
  cpSync(join(app,'src'),join(work,'web'),{recursive:true});
  writeFileSync(join(work,'netbaui.config.json'),JSON.stringify({src:'web',base,manifest:true,precompress:true}));
  copyFileSync(join(server,'Cargo.lock'),join(work,'Cargo.lock'));
  writeFileSync(join(work,'Cargo.toml'),readFileSync(join(sample,'Cargo.toml'),'utf8')+`
[dependencies]
netbaserver = { path = ${JSON.stringify(server)} }
http = "1"
bytes = "1"
`);
  execFileSync('cargo',['+1.100.0','build','--quiet'],{
    cwd:work,stdio:'inherit',
    env:{...process.env,CARGO_TARGET_DIR:target,NETBAUI_RS:compiler}
  });
}

async function check(url,status,contains,method='GET') {
  const res = await fetch(url,{method,signal:AbortSignal.timeout(5000)});
  assert.equal(res.status,status,url);
  const text = await res.text();
  if (contains) assert.ok(text.includes(contains),url);
  if (status === 405) assert.equal(res.headers.get('allow'),'GET, HEAD');
  console.log(method,new URL(url).pathname,status,Buffer.byteLength(text));
  return text;
}

// Fetch discards HEAD bodies. Read the wire to check the actual bytes.
async function head(url,size,encoding='identity') {
  const {hostname,port} = new URL(url);
  const socket = connect(Number(port),hostname);
  socket.setTimeout(5000,()=>socket.destroy(Error('HEAD timed out')));
  socket.write('HEAD '+base+' HTTP/1.1\r\nHost: localhost\r\nAccept-Encoding: '+encoding+'\r\nConnection: close\r\n\r\n');
  let wire = '';
  for await (const chunk of socket) wire+=chunk.toString('latin1');
  assert.match(wire,/^HTTP\/1\.1 200 /);
  assert.equal(wire.indexOf('\r\n\r\n'),wire.length-4);
  assert.equal(Number(/^content-length:\s*(\d+)/im.exec(wire)?.[1]),size);
  assert.equal(/^content-encoding:\s*(\w+)/im.exec(wire)?.[1] || 'identity',encoding);
  console.log('HEAD',base,encoding,200,size,'declared, 0 sent');
}

async function verify(site,origin) {
  if (base!=='/') {
    await check(site+'/',404);
    await check(site+base.slice(0,-1)+'x/',404);
  }
  site+=base;
  const home = await check(site,200,'澄川运维');
  await head(site,Buffer.byteLength(home));
  for(const [accept,encoding] of [['gzip,br','br'],['gzip;q=1, br;q=0.3','gzip'],['br;q=0, *;q=0.5','gzip'],['identity','identity']]){
    const res=await fetch(site,{headers:{'Accept-Encoding':accept},signal:AbortSignal.timeout(5000)});
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-encoding') || 'identity',encoding);
    assert.equal(res.headers.get('vary').toLowerCase(),'accept-encoding');
    assert.equal(await res.text(),home);
    await head(site,Number(res.headers.get('content-length')),encoding);
  }
  const unacceptable=await fetch(site,{headers:{'Accept-Encoding':'*;q=0'},signal:AbortSignal.timeout(5000)});
  assert.equal(unacceptable.status,406);
  for (const [path,value] of [
    ['devices/index.html','设备台账'],['orders/index.html','维护工单'],
    ['guide.html','值班手册'],['brief.html','交班简报预览'],['errors/404.html','未找到页面'],
    ['assets/shell.css','.shell'],['scripts/overview.js','/api/summary']
  ]) await check(site+path,200,value);
  for (const path of ['missing','index.html.br','index.html.gz','netbaui-manifest.json','netbaui.ssr.json']) await check(site+path,404);
  await check(site,405,null,'POST');
  const ssr = await startSite(compiler,app,{FLEETDESK_ORIGIN:origin},['--out-dir','site','--ssr','netbaui.ssr.json']);
  try {
    assert.equal(new URL(ssr.url).pathname,'/ops/');
    await check(ssr.url+'guide.html',200,'值班手册');
    await check(ssr.url+'brief.html',200,'Current shift');
    const html = await check(ssr.url+'shifts/8',200,'Check &lt;Pump 8&gt;');
    assert.doesNotMatch(html,/<Pump 8>|<script/i);
    await check(ssr.url+'missing',404,'未找到页面');
  } finally { await ssr.stop(); }
}

try {
  buildHost();
  const exe = process.platform==='win32'?'embedded-site.exe':'embedded-site';
  const host = spawn(join(target,'debug',exe),[],{cwd:work,stdio:['pipe','pipe','inherit']});
  const exit = once(host,'exit');
  const lines = createInterface({input:host.stdout})[Symbol.asyncIterator]();
  const timer = setTimeout(()=>host.kill('SIGKILL'),15000);
  try {
    const site = (await lines.next()).value;
    const origin = (await lines.next()).value;
    clearTimeout(timer);
    for (const url of [site,origin]) assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
    await verify(site,origin);
  } finally {
    clearTimeout(timer);
    host.stdin.end();
    const stop = setTimeout(()=>host.kill('SIGKILL'),10000);
    try { assert.equal((await exit)[0],0,'Host shutdown'); }
    finally { clearTimeout(stop); }
  }
  console.log('Host checks and shutdown passed.');
} finally { rmSync(work,{recursive:true,force:true}); }
