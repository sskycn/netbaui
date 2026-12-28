import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, relative } from 'node:path';
import { fail, inside } from './html.mjs';

export const hash = data => createHash('sha256').update(data).digest('hex');
const stat = path => lstatSync(path, { throwIfNoEntry:false });
function conflict(path) { fail(null,'NB5001','Output collision or modified file: ' + path); }
function checkPath(file, directory = false) {
  const info = stat(file);
  if (info && (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile()))) conflict(file);
  if (dirname(file) !== file) checkPath(dirname(file),true);
}
export function validateDirectories(src, outDir) {
  if (inside(src,outDir) || inside(outDir,src)) conflict('src and outDir must be disjoint');
  checkPath(outDir,true);
}
export function publish(config, files, check) {
  const dir = config.outDir, parent = dirname(dir);
  validateDirectories(config.src, dir);
  const state = join(parent, '.' + basename(dir) + '.netbaui-state.json');
  checkPath(state);
  const owner = relative(parent, config.src);
  let previous = {};
  if (stat(state)) {
    const stored = JSON.parse(readFileSync(state,'utf8'));
    if (stored.format !== 'netbaui-1' || stored.source !== owner || !stored.files) conflict(state);
    previous = stored.files;
  }
  const next = {}, changes = [];
  const names = [...new Set([...Object.keys(previous),...files.keys()])].sort();
  const unique = new Set();
  for (const name of names) {
    const dest = resolve(dir,name);
    const key = name.normalize().toLowerCase();
    if (unique.has(key) || !inside(dir,dest) || name !== relative(dir,dest) || !name || name === '__proto__') conflict(name);
    unique.add(key);
    for (let part = dirname(key); part !== '.'; part = dirname(part)) if (unique.has(part)) conflict(name);
    checkPath(dest);
    const existing = stat(dest);
    const old = Object.hasOwn(previous,name) ? previous[name] : null;
    const item = files.get(name);
    if (existing && (!old || hash(readFileSync(dest)) !== old)) conflict(name);
    if (item) next[name] = item.hash;
    // A single-document compile must not retire unrelated pages in the same directory.
    else if (config.single) { next[name] = old; continue; }
    if (existing ? old !== item?.hash : item) changes.push({name,dest,existing,data:item?.data});
  }
  if (check || (!changes.length && stat(state) && Object.keys(previous).length === Object.keys(next).length)) return;
  mkdirSync(parent,{recursive:true});
  const staging = mkdtempSync(join(parent,'.netbaui-stage-'));
  const applied = [];
  try {
    changes.push({dest:state,existing:stat(state),data:JSON.stringify({format:'netbaui-1',source:owner,files:next})});
    for (const [index, change] of changes.entries()) {
      change.stage = join(staging,'next-' + index);
      change.backup = join(staging,'old-' + index);
      if (change.data != null) writeFileSync(change.stage,change.data);
    }
    for (const change of changes) {
      mkdirSync(dirname(change.dest),{recursive:true});
      if (change.existing) renameSync(change.dest,change.backup);
      applied.push(change);
      if (change.data != null) renameSync(change.stage,change.dest);
    }
  } catch (error) {
    for (const c of applied.reverse()) {
      if (stat(c.dest)) renameSync(c.dest,c.stage);
      if (c.existing) renameSync(c.backup,c.dest);
    }
    throw error;
  } finally {
    rmSync(staging,{recursive:true,force:true});
  }
}
