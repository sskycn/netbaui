import { bundleAsync } from 'lightningcss';
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attr, fail } from './html.mjs';

// Class stems select whole source modules, including media and state rules.
// Keep foundation and application root properties for every selection.
const groups = {
  foundation:'body heading secondary muted small code number',
  layout:'container grid flex stack', button:'button', link:'link', divider:'divider',
  controls:'input textarea select checkbox radio switch', field:'field label required help error',
  card:'card', status:'badge tag alert', table:'table', modal:'dialog drawer confirm',
  floating:'tooltip dropdown popover', disclosure:'tabs collapse accordion',
  feedback:'loading messages message notification toast', data:'data datatable pagination sticky page-buttons',
  form:'form', advanced:'calendar cascader choice combobox date drop file image input-source multiselect option options preview time tree upload',
  application:'app sidebar menu brand breadcrumb skip', pages:'page actions auth dashboard descriptions master metric panel result separator settings split statistic status toolbar trend form-footer'
};
const owners = new Map();
for (const [group,names] of Object.entries(groups)) for (const name of names.split(' ')) owners.set('nb-'+name,group);
const dependencies = {
  field:'form', modal:'layout', data:'table button controls field floating layout status feedback',
  advanced:'button controls field floating layout modal status', pages:'application',
  feedback:'button', form:'field controls', application:'pages'
};
export function validateStyles(list) {
  for (const name of list) if (!Object.hasOwn(groups,name)) fail(null,'NB5002','Unknown CSS module ' + name);
}
export function selection(ctx) {
  const used = new Set(['foundation',...ctx.styles]);
  for (const {kind} of ctx.actions) {
    if (kind === 'app') { used.add('modal'); used.add('button'); }
    if (['tooltip','popover','dropdown'].includes(kind)) used.add('floating');
    if (['accordion','tabs','collapse'].includes(kind)) used.add('disclosure');
    if (['dialog','drawer'].includes(kind)) used.add('modal');
  }
  let uncertain = Boolean(ctx.modules.length || ctx.extra.some(p => /\.[cm]?js$/.test(p)));
  return {
    visit(node) {
      if (!node.tagName) return;
      if (node.tagName === 'template' || node.tagName === 'script' ||
          node.attrs.some(a => /^on/i.test(a.name))) uncertain = true;
      if (attr(node,'data-nb-sidebar-toggle') != null) used.add('pages');
      if (attr(node,'data-nb-loading') != null) used.add('feedback');
      const cls = attr(node,'class') ?? '';
      if (cls.includes('{{') || cls.includes('{%')) uncertain = true;
      for (let name of cls.split(/\s+/)) {
        if (!name.startsWith('nb-')) continue;
        while (name.includes('-') && !owners.has(name)) name = name.slice(0,name.lastIndexOf('-'));
        used.add(owners.get(name) ?? '*');
      }
    },
    finish() {
      if (uncertain && !ctx.styles.length) used.add('*');
      for (const name of used) for (const dep of dependencies[name]?.split(' ') ?? []) used.add(dep);
      used.add('application');
      return used.has('*') ? ['*'] : [...used].sort();
    }
  };
}
export function stylePath(ctx, names) {
  const mask = Object.keys(groups).reduce((bits,key,i) => names.includes(key) ? bits | (1 << i) : bits,0);
  const id = ctx.cssMode === 'shared' && !ctx.single ? 'shared' : names.includes('*') ? 'all' : mask.toString(36);
  return '_netba/styles-' + id + (ctx.minify ? '.min.css' : '.css');
}
const entry = fileURLToPath(new URL('../../src/netbaui.css',import.meta.url));
export async function selectedCSS(ctx,names) {
  const owner = 'css:' + names.join(',');
  if (ctx.resources.has(owner)) return ctx.resources.get(owner);
  let data;
  if (names.includes('*')) {
    data = readFileSync(new URL('../../dist/netbaui' + (ctx.minify ? '.min.css' : '.css'), import.meta.url));
  } else {
    // Lightning CSS follows the canonical import order. Skip only known optional files.
    const result = await bundleAsync({filename:entry,minify:ctx.minify,resolver:{
      read(file) {
        const group = basename(file,'.css');
        if (['components','layouts'].includes(basename(dirname(file))) &&
            Object.hasOwn(groups,group) && !names.includes(group)) return '';
        return readFileSync(file,'utf8');
      }
    }});
    if (result.warnings.length) fail(null,'NB2005',result.warnings[0].message);
    data = result.code;
  }
  const result = {data,owner};
  ctx.resources.set(owner,result);
  return result;
}
