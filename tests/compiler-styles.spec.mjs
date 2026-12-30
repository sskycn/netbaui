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

test.describe('linked controller styles', () => {
  test.use({ javaScriptEnabled: true });

  test('finite class combinations match full CSS and the native form remains interactive', async ({page}, info) => {
    const cwd=info.outputPath('controllers');
    mkdirSync(join(cwd,'src/pages'),{recursive:true});
    writeFileSync(join(cwd,'src/pages/index.html'),'<!doctype html><html lang="en"><head><title>Farm</title></head>'+
      '<body><button id="status">Update</button><form id="farm"><label>Farm<input name="row" disabled value="A"></label>'+
      '<label>Plot<input class="nb-input" name="row" value="B"></label></form><output id="message"></output>'+
      '<script type="module" src="../start.ts"></script></body></html>');
    writeFileSync(join(cwd,'src/start.ts'),'import {createFormPage} from "@netba/ui/form-page";'+
      'const node=document.getElementById("status");const tone=location.hash?"danger":"primary";'+
      'node.className=`nb-button nb-button-${tone}`;node.classList.toggle("nb-button-block",!!location.hash);'+
      'createFormPage("#farm",{form:{onSubmit(values){document.getElementById("message").textContent=values.row[0];}}});');
    for(const mode of ['auto','full']) {
      const app=project({cwd,outDir:mode,maxCompress:true,precompress:false,...(mode==='full'?{cssMode:'full'}:{})});
      try {
        const {manifest}=await app.build();
        const js=manifest.files.filter(f=>f.path.endsWith('.js')).map(f=>readFileSync(join(cwd,mode,f.path),'utf8')).join('');
        expect(js).not.toContain('Expected a detached native control');
        const css=manifest.files.filter(f=>f.path.endsWith('.css')).map(f=>readFileSync(join(cwd,mode,f.path),'utf8')).join('');
        expect(css.includes('.nb-calendar-nav')).toBe(mode==='full');
      } finally {app.dispose();}
    }
    await page.route('https://netbaui.test/**',route=>{
      const path=new URL(route.request().url()).pathname;
      return route.fulfill({path:join(cwd,path)});
    });
    for(const [hash,colorScheme] of [['','light'],['#danger','dark']]) {
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      const snapshot=async mode=>{
        await page.goto('https://netbaui.test/'+mode+'/index.html'+hash);
        const button=page.locator('#status');
        await expect(button).toHaveClass(new RegExp(hash?'nb-button-danger':'nb-button-primary'));
        await page.getByLabel('Plot').fill('South');
        await page.getByRole('button',{name:'Save'}).click();
        await expect(page.locator('#message')).toHaveText('South');
        return page.locator('button, input, form').evaluateAll(nodes=>nodes.map(node=>{
          const css=getComputedStyle(node);
          return [node.className,css.color,css.backgroundColor,css.border,css.padding,css.width,css.height];
        }));
      };
      expect(await snapshot('auto')).toEqual(await snapshot('full'));
    }
  });
});

test.describe('optimized component and private name behavior',()=>{
  test.use({javaScriptEnabled:true});

  async function versions(page,info,html,script,css) {
    const cwd=info.outputPath('native');
    mkdirSync(join(cwd,'src/pages'),{recursive:true});
    writeFileSync(join(cwd,'src/pages/index.html'),html);
    writeFileSync(join(cwd,'src/app.js'),script);
    if(css) writeFileSync(join(cwd,'src/local.css'),css);
    for (const outDir of ['before','after']) {
      const app=project({cwd,outDir,maxCompress:outDir==='after',precompress:false});
      try {await app.build();} finally {app.dispose();}
    }
    await page.route('https://netbaui.test/**',route=>route.fulfill({path:join(cwd,new URL(route.request().url()).pathname)}));
    return readFileSync(join(cwd,'after/app.js'),'utf8');
  }

  test('closed table, select and form keep native interactions',async({page},info)=>{
    const script=await versions(page,info,
      '<!doctype html><html><body><label>Fruit<select id="c"><option>Apple</option><option>Pear</option></select></label>'+
      '<form id="f"><label>Item<input name="x" value="Old"></label><button type="reset">Reset</button></form>'+
      '<table id="t"></table><script type="module" src="../app.js"></script></body></html>',
      'import {createTable as grid} from "@netba/ui/table";import {createSelect} from "@netba/ui/select";'+
      'import {createForm} from "@netba/ui/form";createSelect("#c",{searchable:true});createForm("#f",{});'+
      'grid("#t",{columns:[{field:"name",label:"Fruit"}],pagination:false,data:[{name:"Pear"}]});');
    expect(script).not.toMatch(/resolveValues|Expected cursor availability|\.conditions/);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const exercise=async mode=>{
      await page.goto('https://netbaui.test/'+mode+'/index.html');
      await expect(page.locator('tbody tr').first()).toContainText('Pear');
      await expect(page.locator('.nb-pagination')).toHaveCount(0);
      const input=page.getByRole('combobox');
      await input.click();
      await input.fill('Pear');
      await page.getByRole('option',{name:'Pear'}).click();
      await expect(page.locator('#c')).toHaveValue('Pear');
      await page.getByLabel('Item').fill('New');
      await page.getByRole('button',{name:'Reset'}).click();
      await expect(page.getByLabel('Item')).toHaveValue('Old');
      return page.locator('input,tbody td').evaluateAll(nodes=>nodes.map(n=>{
        const css=getComputedStyle(n);
        return [n.value,css.color,css.padding,css.width,css.height];
      }));
    };
    expect(await exercise('after')).toEqual(await exercise('before'));
    expect(errors).toEqual([]);
  });

  test('private styles preserve computed values, public tokens and label focus',async({page},info)=>{
    const js=await versions(page,info,
      '<!doctype html><html data-nb-private="local-"><head><link rel="stylesheet" href="../local.css"></head>'+
      '<body><label for="local-long-input">Fruit</label><input id="local-long-input" class="p0 local-long-field">'+
      '<script type="module" src="../app.js"></script></body></html>',
      'document.getElementById("local-long-input").classList.add("local-ready");',
      '.local-long-field{--local-accent-color:#235;padding:11px}#local-long-input.local-ready{color:var(--local-accent-color)}.p0{width:129px}');
    expect(js).not.toContain('local-');
    for(const mode of ['after','before']){
      await page.goto('https://netbaui.test/'+mode+'/index.html');
      await page.locator('label').click();
      const field=page.getByLabel('Fruit');
      await expect(field).toBeFocused();
      await expect(field).toHaveCSS('color','rgb(34, 51, 85)');
      await expect(field).toHaveCSS('width','129px');
      await expect(field).toHaveCSS('padding','11px');
    }
  });

  test('mode changes, sorting and filtering survive independent Table pruning',async({page},info)=>{
    const code=await versions(page,info,
      '<!doctype html><html><body><button>Remote</button><button>Local</button><table></table>'+
      '<script type="module" src="../app.js"></script></body></html>',
      'import {createTable} from "@netba/ui/table";const t=createTable("table",{'+
      'columns:[{field:"name",title:"Name",filter:"text",sortable:true}],data:[{name:"Pear"}]});'+
      'const [remote,local]=document.querySelectorAll("button");'+
      'remote.onclick=()=>t.setDataSource(()=>({total:1,rows:[{name:"Plum"}]}));'+
      'local.onclick=async()=>{await t.setData([{name:"Pear"},{name:"Apple"},{name:"Kiwi"}]);'+
      'await t.setSort("name","asc");await t.setFilter("name","p")};');
    expect(code).toContain('setDataSource');
    expect(code).not.toContain('getSelectedRows');
    for(const mode of ['after','before']){
      await page.goto('https://netbaui.test/'+mode+'/index.html');
      const cells=page.locator('tbody td');
      await expect(cells).toHaveText(['Pear']);
      await page.getByRole('button',{name:'Remote',exact:true}).press('Enter');
      await expect(cells).toHaveText(['Plum']);
      await page.getByRole('button',{name:'Local',exact:true}).press('Enter');
      await expect(cells).toHaveText(['Apple','Pear']);
      await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Name');
    }
  });

  test('shared private selectors keep cross-page targets and conditional styles',async({page},info)=>{
    const cwd=info.outputPath('private');
    mkdirSync(join(cwd,'src/pages'),{recursive:true});
    for(const name of ['a','b']) {
      writeFileSync(join(cwd,'src/pages',name+'.html'),'<!doctype html><html data-nb-private="local-"><head>'+
        '<link rel="stylesheet" href="../base.css"><link rel="stylesheet" href="../color.css"></head>'+
        '<body><a href="b.html#local-b">Next</a><label for="local-'+name+'">Item</label>'+
        '<input class="local-field" id="local-'+name+'"><script type="module" src="../app.js"></script></body></html>');
    }
    writeFileSync(join(cwd,'src/app.js'),'const input=document.querySelector(".local-field");input.classList.add("local-ready");');
    writeFileSync(join(cwd,'src/base.css'),'@layer base{.local-field{--local-value:var(--local-color);--local-color:#235}}');
    writeFileSync(join(cwd,'src/color.css'),'@media screen{@supports(display:grid){.local-ready:target{color:var(--local-value)}}}');
    const app=project({cwd,maxCompress:true});
    try {await app.build();} finally {app.dispose();}
    await page.route('https://netbaui.test/**',route=>route.fulfill({path:join(cwd,'dist',new URL(route.request().url()).pathname)}));
    await page.goto('https://netbaui.test/a.html');
    await page.getByRole('link',{name:'Next'}).click();
    await expect(page).toHaveURL(/b\.html#p\d+$/);
    await expect(page.getByLabel('Item')).toHaveCSS('color','rgb(34, 51, 85)');
    await page.locator('label').click();
    await expect(page.getByLabel('Item')).toBeFocused();
  });
});
