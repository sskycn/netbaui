#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { binary, checkCompiler, root } from './native.mjs';

try {
  checkCompiler();
} catch (error) {
  console.error(error.message);
  if (error.code !== 'NB5003') console.error('Run pnpm build or set NETBAUI_RS to a matching executable.');
  process.exit(1);
}
const child = spawn(binary,['--ui-root',root,...process.argv.slice(2)],{stdio:'inherit'});
child.on('error',error=>{
  console.error(error.message,'Run pnpm build in the checkout or set NETBAUI_RS to a compatible binary.');
  process.exitCode = 1;
});
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill(signal));
child.on('exit',code=>{process.exitCode=code ?? 1;});
