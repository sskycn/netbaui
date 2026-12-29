// The release package carries the current platform's CLI. Consumers of CSS and
// browser modules never import this build helper or launch a compiler.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { binary, checkCompiler, executable, packaged, sync, root } from '../compiler/src/native.mjs';

export function prepare() {
  let compiler = binary;
  if (!process.env.NETBAUI_RS) {
    execFileSync('cargo', ['+1.100.0', 'build', '--release', '--locked', '--features', 'project',
      '--manifest-path', 'compiler/rust/Cargo.toml', '--bin', 'netbaui-rs'], { stdio: 'inherit', cwd: root });
    compiler = resolve(root, process.env.CARGO_TARGET_DIR || 'compiler/rust/target', 'release', executable);
  }
  checkCompiler(compiler);
  if (compiler !== packaged) {
    mkdirSync(dirname(packaged), { recursive: true });
    // Replacing an executable in place can leave macOS using its old code signature.
    const stage = mkdtempSync(packaged + '-');
    try {
      const next = resolve(stage, executable);
      copyFileSync(compiler, next);
      renameSync(next, packaged);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}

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
