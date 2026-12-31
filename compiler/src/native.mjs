import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { delimiter, join, resolve } from 'node:path';

export const root = fileURLToPath(new URL('../../',import.meta.url));
// Resolve once so subprocesses can change cwd and clear PATH.
function locate() {
  if (process.env.NETBA_BIN) return resolve(process.env.NETBA_BIN);
  const name = process.platform === 'win32' ? 'netba.exe' : 'netba';
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const candidate = resolve(dir, name);
    try { accessSync(candidate, constants.X_OK); return candidate; } catch {}
  }
  throw Error('Install Netba CLI on PATH or set NETBA_BIN to the netba executable.');
}
export const binary = locate();
export const version = JSON.parse(readFileSync(join(root,'package.json'))).version;
const api = '1@' + version;

// Probe once per executable, including after an atomic replacement in a checkout.
let checked;
export function checkCompiler(path = binary) {
  const file = statSync(path,{bigint:true});
  if (checked?.path === path && checked.ino === file.ino && checked.mtimeNs === file.mtimeNs) return;
  const result = spawnSync(path,['__node_api'],{encoding:'utf8',timeout:10000});
  if (result.error) throw result.error;
  if (result.status !== 0 || result.stdout.trim() !== api) {
    const actual = result.status === 0 ? result.stdout.trim() : 'unsupported';
    throw Object.assign(Error('NB5003 Expected NetbaUI Node API '+api+', found '+actual+' at '+path+
      '. Install a matching Netba CLI kit or set NETBA_BIN to the matching executable.'),{code:'NB5003'});
  }
  checked = {path,ino:file.ino,mtimeNs:file.mtimeNs};
}

export function unwrap(response) {
  if (response.Err) throw Object.assign(new Error(response.Err.message),response.Err);
  return response.Ok;
}

export function batch(requests) {
  if (!requests.length) return [];
  const input = requests.map(value=>JSON.stringify(value)).join('\n')+'\n';
  checkCompiler();
  const run = spawnSync(binary,['__bridge',api],{input,encoding:'utf8',maxBuffer:256*1024*1024});
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr || 'Compiler exited '+run.signal);
  return run.stdout.trimEnd().split('\n').map(line=>JSON.parse(line));
}

export function sync(request) {
  return unwrap(batch([request])[0]);
}

// Keep incremental state in Rust. Pending requests keep the event loop alive,
// idle builders do not. EOF releases all graphs when the Node client exits.
let worker;
function start() {
  checkCompiler();
  const child = spawn(binary,['__bridge',api],{stdio:['pipe','pipe','inherit']});
  const pending = [];
  const lines = createInterface({input:child.stdout});
  const refs = method => {
    for (const stream of [child,child.stdin,child.stdout]) stream[method]();
  };
  function failed(error) {
    if (worker === send) worker = undefined;
    for (const task of pending.splice(0)) task.reject(error);
    child.stdin.destroy();
  }
  child.on('error',failed);
  child.stdin.on('error',failed);
  child.on('close',code=>failed(Error('Compiler exited '+code)));
  lines.on('line',line=>{
    const task = pending.shift();
    if (!task) return;
    try { task.resolve(unwrap(JSON.parse(line))); }
    catch (error) { task.reject(error); }
    if (!pending.length) refs('unref');
  });
  function send(request) {
    return new Promise((resolve,reject)=>{
      const line = JSON.stringify(request)+'\n';
      if (!pending.length) refs('ref');
      pending.push({resolve,reject});
      child.stdin.write(line);
    });
  }
  return send;
}
export function request(value) {
  return (worker ??= start())(value);
}
export function release(id) {
  worker?.({op:'dispose',id}).catch(()=>{});
}
