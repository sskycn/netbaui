import { readFileSync } from 'node:fs';
import { sync } from '../compiler/src/native.mjs';
export { checkCompiler as prepare } from '../compiler/src/native.mjs';

export function stylesheet(filename) {
  const core = filename === 'src/netbaui.css';
  return sync({op:'css',filename,core,source:core ? undefined : readFileSync(filename,'utf8')});
}

export function classes(source,filename) {
  return sync({op:'css',lint:true,filename,source}).classes;
}

export function bundle({entry,source,cwd=process.cwd()}) {
  const { code,min,inputs } = sync({op:'bundle',cwd,entry,source});
  return {code:Buffer.from(code),min:Buffer.from(min),inputs};
}
