import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { project } from '../compiler/src/index.mjs';

test.use({ javaScriptEnabled: true });

test('multiple entry URLs execute independently while the preloaded TS dependency runs once', async ({ page }, info) => {
  const cwd = info.outputPath('modules');
  mkdirSync(join(cwd, 'src/pages'), { recursive: true });
  writeFileSync(join(cwd, 'src/pages/index.html'), '<!doctype html><meta charset="utf-8">' +
    '<link rel="modulepreload" href="../shared.ts">' +
    '<script type="module" src="../app.js?one"></script>' +
    '<script type="module" src="../app.js?two"></script>' +
    '<script type="module">import "../app.js#three";</script>');
  writeFileSync(join(cwd, 'src/app.js'), '\uFEFF/* 数据 */ import {id} from "./shared.ts";\n' +
    'globalThis.views = (globalThis.views ?? []).concat(id);');
  writeFileSync(join(cwd, 'src/shared.ts'),
    'globalThis.loads = (globalThis.loads ?? 0) + 1; export const id: number = globalThis.loads;');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const assets = new Map();
  await page.route('http://modules.test/**', route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!assets.has(path)) return route.abort();
    return route.fulfill({ body: assets.get(path), contentType: path.endsWith('.js') ? 'text/javascript' : 'text/html' });
  });
  for (const maxCompress of [false, true]) {
    const builder = project({ cwd, maxCompress, precompress: false });
    try {
      const { manifest } = await builder.build();
      assets.clear();
      for (const { path } of manifest.files) assets.set(path, readFileSync(join(cwd, 'dist', path)));
      expect(assets.has('shared.ts')).toBe(false);
      await page.goto('http://modules.test/index.html');
      expect(await page.locator('link[rel=modulepreload]').getAttribute('href')).toBe('shared.js');
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => [window.loads, window.views])).toEqual([1, [1, 1, 1]]);
    } finally {
      builder.dispose();
    }
  }
});
