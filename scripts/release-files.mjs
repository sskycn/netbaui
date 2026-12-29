import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');

export function files(root) {
  const paths = [];
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    assert.ok(item.isFile(), 'Expected regular files in ' + root);
    paths.push(relative(root, join(item.parentPath, item.name)).split(sep).join('/'));
  }
  return paths.sort();
}

export function hashes(root) {
  return Object.fromEntries(files(root).map(path => [path, digest(join(root, path))]));
}
