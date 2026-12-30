import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {inventorySources} from '../../compiler/rust/src/dev/studio/inventory.js';

export function inventory(cwd){
  const path=entry=>join(cwd,'src',entry);
  for(const [entry,text] of Object.entries(inventorySources(name=>existsSync(path(name))))){
    mkdirSync(dirname(path(entry)),{recursive:true});
    writeFileSync(path(entry),text);
  }
}
