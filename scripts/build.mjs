// Optional package-manager entry point. The Rust CLI owns the entire build.
import { execFileSync } from 'node:child_process';
import { prepare } from './compiler.mjs';
import { binary } from '../compiler/src/native.mjs';

prepare();
execFileSync(binary, ['ui', 'dist'], { stdio: 'inherit' });
