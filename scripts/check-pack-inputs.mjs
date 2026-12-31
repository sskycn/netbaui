// pnpm pack includes entire directories from "files". Never move or delete a
// user's other build outputs to make a mixed checkout look ready for release.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, checkCompiler } from '../compiler/src/native.mjs';
import { hashes } from './release-files.mjs';

checkCompiler();
const work = mkdtempSync(join(tmpdir(), 'netbaui-pack-'));
try {
  cpSync('src', join(work, 'src'), { recursive: true });
  execFileSync(binary, ['ui', 'dist', '--manifest'], { cwd: work, env: { ...process.env, PATH: '' } });
  assert.deepEqual(hashes('dist'), hashes(join(work, 'dist')), 'Unexpected or stale dist files. Rebuild in a clean checkout.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
