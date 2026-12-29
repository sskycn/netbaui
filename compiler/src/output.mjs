import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, posix, sep } from 'node:path';
import { logical, logicalRelative } from './paths.mjs';
import { fail, inside } from './html.mjs';

export const hash = data => createHash('sha256').update(data).digest('hex');
const stat = path => lstatSync(path, { throwIfNoEntry:false, bigint:true });
function conflict(path) { fail(null,'NB5001','Output collision or modified file: ' + path); }
function checkPath(file, directory = false, checked = new Set()) {
  if (directory && checked.has(file)) return;
  if (directory) checked.add(file);
  const info = stat(file);
  if (info && (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile()))) conflict(file);
  if (dirname(file) !== file) checkPath(dirname(file),true,checked);
  return info;
}
export function validateDirectories(src, outDir) {
  if (inside(src,outDir) || inside(outDir,src)) conflict('src and outDir must be disjoint');
  checkPath(outDir,true);
}
// Only reuse a prior content check for an untouched file in this builder.
// Full builds, checks and every replacement or retirement verify bytes.
function unchanged(info, saved, digest) {
  return saved && saved.digest === digest && info.dev === saved.dev && info.ino === saved.ino &&
    info.size === saved.size && info.ctimeNs === saved.ctimeNs && info.mtimeNs === saved.mtimeNs;
}
function snapshot({dev, ino, size, ctimeNs, mtimeNs},digest) {
  return {dev, ino, size, ctimeNs, mtimeNs, digest};
}
export function publish(config, files, check, verified) {
  const snapshots = new Map(), checked = new Set();
  const dir = config.outDir, parent = dirname(dir);
  validateDirectories(config.src, dir);
  const state = join(parent, '.' + basename(dir) + '.netbaui-state.json');
  const stateInfo = checkPath(state,false,checked);
  const owner = logicalRelative(parent, config.src);
  let previous = {};
  const variants = new Set();
  if (stateInfo) {
    let stored;
    try { stored = JSON.parse(readFileSync(state,'utf8')); } catch { conflict(state); }
    if (stored?.format !== 'netbaui-1' || typeof stored.source !== 'string' ||
        logical(stored.source) !== owner || !stored.files) conflict(state);
    previous = stored.files;
    // A single-document handoff from Rust must retire the previous encoding
    // of this page while retaining those belonging to unrelated pages.
    if (config.single && Array.isArray(stored.brotli)) {
      for (const name of stored.brotli) variants.add(name);
    }
    // Older Windows builds wrote native separators, sometimes mixed with '/'.
    if (sep !== '/') {
      previous = Object.create(null);
      for (const [name, digest] of Object.entries(stored.files)) {
        const key = logical(name);
        if (Object.hasOwn(previous, key)) conflict(name);
        previous[key] = digest;
      }
    }
  }
  const next = {}, changes = [], brotli = [];
  const fold = name => name.normalize().toLowerCase();
  // Validate both snapshots independently. A retired file may have the same
  // portable name as its replacement, but two live outputs must never do so.
  const oldNames = new Map();
  for (const name of Object.keys(previous)) {
    if (oldNames.has(fold(name))) conflict(name);
    oldNames.set(fold(name), name);
  }
  const unique = new Set();
  for (const name of files.keys()) {
    if (unique.has(fold(name))) conflict(name);
    unique.add(fold(name));
  }
  for (const key of oldNames.keys()) unique.add(key);
  const retired = Object.keys(previous).filter(name => !files.has(name)).sort();
  // Back up retired names first so a case-insensitive filesystem records the new spelling.
  for (const name of retired.concat([...files.keys()].sort())) {
    const dest = resolve(dir,name);
    const key = fold(name);
    if (!inside(dir,dest) || name !== logicalRelative(dir,dest) || !name || name === '__proto__') conflict(name);
    for (let part = posix.dirname(key); part !== '.'; part = posix.dirname(part)) if (unique.has(part)) conflict(name);
    let existing = checkPath(dest,false,checked);
    const prior = oldNames.get(key);
    if (prior && prior !== name) {
      if (config.single) conflict(name);
      if (existing) {
        // Only a second spelling of the verified file can be replaced.
        const original = stat(resolve(dir,prior));
        if (existing.nlink !== 1n || existing.dev !== original?.dev || existing.ino !== original.ino) conflict(name);
        existing = undefined;
      }
    }
    const old = Object.hasOwn(previous,name) ? previous[name] : null;
    const item = files.get(name);
    if (existing) {
      const saved = verified?.get(name);
      const reuse = !check && old && old === item?.hash && unchanged(existing,saved,old);
      if (!reuse && (!old || hash(readFileSync(dest)) !== old)) conflict(name);
      if (item) snapshots.set(name,reuse ? saved : snapshot(existing,old));
    }
    if (item) next[name] = item.hash;
    // A single-document compile must not retire unrelated pages in the same directory.
    else if (config.single && !(variants.has(name) && name.endsWith('.br') && files.has(name.slice(0,-3)))) {
      next[name] = old;
      if (variants.has(name)) brotli.push(name);
      continue;
    }
    if (existing ? old !== item?.hash : item) changes.push({name,dest,existing,data:item?.data});
  }
  if (check || (!changes.length && stateInfo && Object.keys(previous).length === Object.keys(next).length)) return snapshots;
  mkdirSync(parent,{recursive:true});
  const staging = mkdtempSync(join(parent,'.netbaui-stage-'));
  const applied = [];
  try {
    changes.push({dest:state,existing:stateInfo,data:JSON.stringify({format:'netbaui-1',source:owner,files:next,brotli:brotli.length ? brotli : undefined})});
    for (const [index, change] of changes.entries()) {
      change.stage = join(staging,'next-' + index);
      change.backup = join(staging,'old-' + index);
      if (change.data != null) writeFileSync(change.stage,change.data);
    }
    const created = new Set();
    for (const change of changes) {
      const folder = dirname(change.dest);
      if (!created.has(folder)) {
        mkdirSync(folder,{recursive:true});
        created.add(folder);
      }
      if (change.existing) renameSync(change.dest,change.backup);
      applied.push(change);
      if (change.data != null) {
        renameSync(change.stage,change.dest);
        if (change.name) snapshots.set(change.name,snapshot(stat(change.dest),next[change.name]));
      }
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
  return snapshots;
}
