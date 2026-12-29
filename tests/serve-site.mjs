import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';

export async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
}

export async function startSite(binary,cwd,env,flags,port,wrapper) {
  if (!port) {
    const probe = createServer();
    port = new URL(await listen(probe)).port;
    await new Promise(resolve => probe.close(resolve));
  }
  const args = ['serve','--port',String(port),...flags];
  const child = spawn(wrapper ? process.execPath : binary,wrapper ? [wrapper,...args] : args,
    { cwd, env:{...process.env,...env,NETBAUI_RS:binary,PATH:''} });
  let log = '';
  child.stderr.on('data',chunk=>{ log+=chunk; });
  const exited = once(child,'exit');
  const url = await new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>{child.kill('SIGKILL');reject(Error('Startup timeout: '+log));},15000);
    let output = '';
    child.stdout.on('data',chunk=>{
      output+=chunk;
      if (output.includes('\n')) {
        clearTimeout(timer);
        resolve(output.split('\n')[0].trim());
      }
    });
    exited.then(()=>{ clearTimeout(timer); reject(Error(log)); },reject);
  });
  assert.ok(url.startsWith('http://127.0.0.1:'+port+'/'),url);
  return {url,port,log:()=>log,async stop(signal='SIGTERM') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill(signal);
    const timer = setTimeout(()=>child.kill('SIGKILL'),7000);
    try {
      const [code] = await exited;
      if (process.platform!=='win32') assert.equal(code,0,log);
    } finally { clearTimeout(timer); }
  }};
}
