import { expect } from '@playwright/test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';

export async function workspace(run,template = 'shell',env = {},flags = []) {
  const dir = mkdtempSync(join(tmpdir(),'netbaui-studio-'));
  const cwd = join(dir,'workspace');
  try {
    execFileSync(binary,['--ui-root',root,'init','workspace','--template',template],{ cwd:dir });
    await development(cwd,run,{env,flags});
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

export async function development(cwd,run,{env={},flags=[],base='/console/',kit}={}) {
  const available = createServer();
  available.listen(0,'127.0.0.1');
  await once(available,'listening');
  const port = available.address().port;
  await new Promise(resolve => available.close(resolve));
  const args = kit ? [] : ['--ui-root',root];
  let dev;
  try {
    dev = spawn(kit || binary,[...args,'dev','--port',String(port),'--base',base,...flags],{ cwd, env:{...process.env,...env} });
    let log = '';
    dev.stdout.on('data',chunk => { log += chunk; });
    dev.stderr.on('data',chunk => { log += chunk; });
    const address = () => log.match(/NetbaUI Studio: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
    await expect.poll(() => address() || log).toMatch(/^http:\/\//);
    await run(address(),'http://127.0.0.1:' + port + base,cwd);
  } finally {
    if (dev && dev.exitCode == null && dev.signalCode == null) {
      dev.kill('SIGTERM');
      await once(dev,'exit');
    }
  }
}
