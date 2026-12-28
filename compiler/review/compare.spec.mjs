import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const site = 'http://127.0.0.1:4188/';
test.use({javaScriptEnabled:true});

async function capture(page,mode,width,info) {
  await page.goto(site+mode+'/agri/');
  await expect(page.locator('.nb-metric')).toHaveCount(4);
  if (width === 390) {
    await page.locator('[data-nb-sidebar-toggle]').click();
    await expect(page.getByRole('dialog')).toBeVisible();
  }
  const screenshot = await page.screenshot({animations:'disabled'});
  if ([390,1280].includes(width)) writeFileSync(info.outputPath(mode+'-'+width+'.png'),screenshot);
  const layout = await page.locator('body *').evaluateAll(nodes => nodes.filter(n=>!n.matches('script,link')).map(n => {
    const {x,y,width,height} = n.getBoundingClientRect();
    const style = getComputedStyle(n);
    return [n.tagName,x,y,width,height,style.color,style.backgroundColor,style.fontSize];
  }));
  return {screenshot,layout};
}
for (const width of [360,390,768,1024,1280,1440,1920]) {
  test('Agri layout and brand match at '+width,async ({page},info) => {
    const errors = [];
    page.on('pageerror',e => errors.push(e.message));
    page.on('response',r => { if (r.status()>=400) errors.push(r.url()); });
    await page.setViewportSize({width,height:900});
    const old = await capture(page,'baseline',width,info);
    const current = await capture(page,'guide',width,info);
    expect(current.layout).toEqual(old.layout);
    if (!old.screenshot.equals(current.screenshot)) {
      writeFileSync(info.outputPath('old.png'),old.screenshot);
      writeFileSync(info.outputPath('new.png'),current.screenshot);
      info.annotations.push({type:'visual',description:'Check differing screenshot bytes at '+width});
      console.log('Screenshot differs',info.project.name,width);
    }
    expect(errors).toEqual([]);
  });
}

test('selected styles preserve scoped and runtime states', async ({page}) => {
  const snapshot = async () => page.locator('body *').evaluateAll(async nodes => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(document.getAnimations().filter(a =>
      a.effect.getTiming().iterations !== Infinity).map(a => a.finished));
    return nodes.filter(n => !n.matches('script,link')).map(n => {
    const s = getComputedStyle(n);
    return [n.tagName,s.color,s.backgroundColor,s.outlineStyle,s.padding,s.borderColor,s.font,s.display,n.offsetWidth,n.offsetHeight];
    });
  });
  const samples = [];
  for (const mode of ['baseline','guide']) {
    const states = [];
    await page.mouse.move(0,0);
    for (const [theme,density] of [['light','normal'],['dark','compact'],['system','normal']]) {
      await page.goto(site+mode+'/index.html');
      await page.locator('body').evaluate((body,[theme,density]) => {
        body.dataset.nbTheme = theme;
        body.dataset.nbDensity = density;
        body.querySelector('h1').textContent = '很长的名称 mixed text '.repeat(6);
        body.querySelector('input').setAttribute('aria-invalid','true');
        body.querySelector('button').disabled = true;
        body.querySelector('.nb-card-body').insertAdjacentHTML('beforeend','<span class="nb-error">请填写</span><div class="nb-field" hidden></div>');
      },[theme,density]);
      await page.keyboard.press('Tab');
      states.push(await snapshot());
    }
    await page.goto(site+mode+'/interactive.html');
    await page.getByText('Add site',{exact:true}).first().hover();
    await page.getByRole('button',{name:'Time zone'}).hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
    states.push(await snapshot());
    await page.getByText('Add site',{exact:true}).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByText('Save',{exact:true}).click();
    states.push(await snapshot());
    await page.goto(site+mode+'/agri/devices.html');
    await page.getByRole('searchbox').fill('missing-device');
    await page.getByRole('searchbox').press('Enter');
    await expect(page.locator('tbody tr')).toHaveText('No matching records');
    states.push(await snapshot());
    samples.push(states);
  }
  expect(samples[1]).toEqual(samples[0]);
});

test('shared chunks keep a single app factory registry', async ({page}) => {
  for (const mode of ['baseline','guide']) {
    await page.goto(site+mode+'/agri/index.html');
    await expect(page.locator('.nb-metric')).toHaveCount(4);
    await expect(page.locator('dialog.nb-drawer')).toHaveCount(1);
    await page.evaluate(async () => {
      const init = document.querySelector('script[src$=".init.js"]');
      await import(init.src);
      await import(init.src+'?repeat');
    });
    await expect(page.locator('dialog.nb-drawer')).toHaveCount(1);
  }
});
