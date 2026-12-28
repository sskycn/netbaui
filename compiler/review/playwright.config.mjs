import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../',import.meta.url));
process.env.NETBA_SITE = 'http://127.0.0.1:4188/guide/';
export default defineConfig({
  testDir:root,
  testMatch:['**/tests/compiler.spec.mjs','**/compiler/review/compare.spec.mjs'],
  testIgnore:['**/test-results/**','**/node_modules/**'],
  workers:3,
  use:{javaScriptEnabled:false,reducedMotion:'reduce'},
  projects:['chromium','firefox','webkit'].map(browserName => ({name:browserName,use:{browserName}})),
  webServer:{
    command:'node scripts/serve.mjs',cwd:root,port:4188,
    env:{PORT:'4188',STATIC_ROOT:process.env.REVIEW_SITES || 'test-results/compiler-review'}
  }
});
