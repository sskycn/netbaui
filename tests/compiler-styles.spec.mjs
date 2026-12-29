import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { project } from '../compiler/src/index.mjs';

test.use({ javaScriptEnabled: false });

test('closed page pruning preserves native controls, focus, layout and theme', async ({ page }, info) => {
  const cwd = info.outputPath('styles');
  mkdirSync(join(cwd,'src/pages'),{recursive:true});
  writeFileSync(join(cwd,'src/pages/index.html'),`<!doctype html><html lang="en">
    <head><meta charset="utf-8"><title>Preferences</title></head>
    <body data-nb-theme="system" data-nb-density="compact">
      <nb-grid gap="5" columns="2">
        <nb-input label="Crop" name="crop" required help="Required"></nb-input>
        <nb-button variant="primary">Save</nb-button>
        <nb-button disabled>Reset</nb-button>
        <nb-tag variant="success">Ready</nb-tag>
      </nb-grid>
    </body></html>`);
  async function build(cssMode) {
    const builder = project({cwd,outDir:cssMode,cssMode,maxCompress:true,precompress:false});
    try {
      const {manifest} = await builder.build();
      expect(manifest.totals.js).toBe(0);
      if (cssMode === 'page') {
        const code = manifest.files.map(file => readFileSync(join(cwd,cssMode,file.path),'utf8')).join('');
        expect(code).toContain('.nb-button-primary');
        expect(code).not.toContain('.nb-button-danger');
        expect(code).not.toContain('--nb-font-mono:');
      }
      return manifest.totals.css + manifest.totals.html;
    } finally {
      builder.dispose();
    }
  }
  expect(await build('page')).toBeLessThan(await build('full'));

  for (const [width,colorScheme] of [[360,'light'],[1024,'dark']]) {
    await page.setViewportSize({width,height:800});
    await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
    const snapshot = async mode => {
      await page.goto(pathToFileURL(join(cwd,mode,'index.html')).href);
      await page.keyboard.press('Tab');
      await expect(page.getByLabel('Crop')).toBeFocused();
      await expect(page.getByRole('button',{name:'Reset'})).toBeDisabled();
      await expect(page.locator('.nb-grid')).toHaveCSS('gap','20px');
      return page.locator('body *').evaluateAll(nodes => nodes.map(node => {
        const rect = node.getBoundingClientRect();
        const css = getComputedStyle(node);
        return [node.tagName,rect.x,rect.y,rect.width,rect.height,css.color,css.backgroundColor,
          css.fontSize,css.borderColor,css.outline,css.transitionDuration,css.colorScheme];
      }));
    };
    expect(await snapshot('page')).toEqual(await snapshot('full'));
  }
});
