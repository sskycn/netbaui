import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binary, root } from '../compiler/src/native.mjs';
import { listen, startSite } from './serve-site.mjs';

async function withGuide(enhance, run) {
  const cwd=mkdtempSync(join(tmpdir(),'netbaui-guide-'));
  const api=createServer((req,res)=>{
    const id=req.url.split('/')[2];
    if (id==='sample') return res.end(JSON.stringify({farm:{name:'茶 & <em>River</em>',crop:'<b>Apple</b>',hectares:0}}));
    if (!['north','south'].includes(id)) return res.writeHead(404).end();
    res.end(readFileSync(join(cwd,'api/farms',id,'detail.json')));
  });
  let site;
  try {
    cpSync(join(root,'docs/serve-example'),cwd,{recursive:true});
    if (enhance) {
      const file=join(cwd,'src/pages/farm.html');
      const dialog='<nb-button open="more">More</nb-button><nb-dialog id="more" title="About"><nb-button close>Done</nb-button></nb-dialog>';
      writeFileSync(file,readFileSync(file,'utf8').replace('</main>',dialog+'</main>'));
    }
    execFileSync(binary,['--ui-root',root,'build'],{cwd});
    site=await startSite(binary,cwd,{FARM_API_ORIGIN:await listen(api)},['--ssr','netbaui.ssr.json']);
    await run(site.url);
  } finally {
    await site?.stop();
    api.close();
    api.closeAllConnections();
    rmSync(cwd,{recursive:true,force:true});
  }
}

test('SSR serves the first view and native links without JavaScript',async({page})=>{
  const requests=[];
  page.on('request',r=>requests.push(r));
  await withGuide(false,async url=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto(url);
    const north=page.getByRole('link',{name:'North farm'});
    await north.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveTitle('Willow & Reed');
    await expect(page.getByRole('heading',{level:1})).toHaveText('Willow & Reed');
    await expect(page.locator('dd')).toHaveText(['Pears','12']);
    expect(await page.evaluate(()=>document.styleSheets[0].cssRules.length>0 && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('link',{name:'All farms'}).click();
    await page.getByRole('link',{name:'South farm'}).click();
    await expect(page).toHaveTitle('Lake Orchard');
    await expect(page.locator('dd')).toHaveText(['Peaches','8']);
    await page.goto(url+'farms/sample');
    await expect(page).toHaveTitle('茶 & <em>River</em>');
    await expect(page.locator('dd')).toHaveText(['<b>Apple</b>','0']);
    await expect(page.locator('b,em,script')).toHaveCount(0);
    expect(requests.every(r=>r.url().startsWith(url) && ['document','stylesheet'].includes(r.resourceType()))).toBe(true);
  });
});

test.describe('progressive enhancement',()=>{
  test.use({javaScriptEnabled:true});
  test('a rendered document keeps one working dialog initializer',async({page})=>{
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await withGuide(true,async url=>{
      await page.goto(url+'farms/north');
      await expect(page.locator('script[type=module]')).toHaveCount(1);
      const trigger=page.getByRole('button',{name:'More'});
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog',{name:'About'})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect(page.locator('h1')).toHaveText('Willow & Reed');
      expect(errors).toEqual([]);
    });
  });
});
