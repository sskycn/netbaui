import { attr, children, diagnostic, element, fail, meaningful, only, required, set, slots, text, walk } from './html.mjs';

const global = 'id class title style lang dir hidden inert tabindex role accesskey autofocus draggable translate spellcheck contenteditable';
const field = 'label help error name disabled required form autocomplete';
const input = field + ' type value size placeholder readonly min max step minlength maxlength checked multiple accept pattern list inputmode capture';
const status = 'success warning danger info';
const placement = 'top bottom left right bottom-start bottom-end top-start top-end';

// Native destination and consumed or forwarded attributes. Only these tags expand.
export const definitions = {
  button: ['button', 'type variant size open close block disabled name value form formmethod formaction formnovalidate formtarget formenctype'],
  input: ['input', input], textarea: ['textarea', field + ' size placeholder readonly minlength maxlength rows cols wrap'],
  select: ['select', field + ' size multiple searchable'], checkbox: ['input', field + ' value checked'],
  radio: ['input', field + ' value checked'], switch: ['input', field + ' value checked'],
  card: ['section'], tag: ['span','variant'], badge: ['span','variant dot'], alert: ['div','variant'],
  divider: ['hr','vertical'], container: ['div','fluid'], grid: ['div','columns gap'], flex: ['div','gap'], stack: ['div','gap'],
  dialog: ['dialog','size backdrop open'], drawer: ['dialog','placement backdrop open'],
  dropdown: ['div','label placement'], popover: ['div','label placement'], tooltip: ['button','text placement disabled'],
  tabs: ['div','label activation orientation'], collapse: ['details','open name'], accordion: ['div','multiple'],
  app: ['div','enhance'], header: ['header','sticky'], sidebar: ['aside'], menu: ['nav','label enhance'],
  breadcrumb: ['nav','label'], 'page-header': ['header'],
  form: ['form','action name method enctype novalidate autocomplete target'],
  table: ['table','row-key pagination caption'], link: ['a','href target rel download'],
  main: ['main'], footer: ['footer']
};
const boolean = new Set('disabled hidden required readonly checked multiple autofocus inert open close vertical block dot fluid backdrop sticky enhance formnovalidate novalidate pagination sortable searchable selected'.split(' '));
function flag(n, key) {
  const value = attr(n, key);
  if (value == null) return false;
  if (value.toLowerCase() === 'false') fail(n, 'NB1002', 'Remove ' + key + ' to disable a boolean attribute');
  return true;
}
function choice(n, key, allowed, fallback) {
  const value = attr(n, key);
  if (value == null) return fallback;
  if (!allowed.split(' ').includes(value)) fail(n, 'NB1002', 'Use ' + key + ' from ' + allowed);
  return value;
}
const words = (...values) => [...new Set(values.filter(Boolean).join(' ').split(/\s+/).filter(Boolean))].join(' ');
function empty(n) {
  if (n.childNodes.some(meaningful)) fail(n, 'NB1004', 'Expected empty <' + n.tagName + '>');
}
function entries(n, name, allowed) {
  const list = n.childNodes.filter(meaningful);
  if (!list.length) fail(n, 'NB1003', 'Provide at least one ' + name);
  for (const child of list) {
    if (child.tagName !== name) fail(child, 'NB1004', 'Expected ' + name + ' in ' + n.tagName);
    only(child, allowed.split(' '));
  }
  return list;
}

export function expandComponents(root, ctx) {
  const ids = new Map(), targets = new Map(), owners = new Set(), triggers = [];
  let serial = 0;
  walk(root, n => {
    const id = attr(n, 'id');
    if (id == null) return;
    if (!id || /\s/.test(id) || ids.has(id)) fail(n, 'NB3001', 'Use a unique non-empty ID without whitespace: ' + id);
    ids.set(id, n);
  });
  function idFor(n) {
    let id = attr(n, 'id');
    if (id) return id;
    do { id = 'nb-' + ++serial; } while (ids.has(id));
    ids.set(id, n);
    set(n, 'id', id);
    return id;
  }
  function configuration(n, control, options) {
    const symbol = idFor(control).replace(/[^a-zA-Z0-9_$]/g,'_').replace(/^(?=\d)/,'_') + 'Options';
    if (ctx.options.has(symbol)) fail(n,'NB3001','Configuration export collision ' + symbol);
    ctx.options.set(symbol, options);
  }
  function render(n) {
    if (!n.childNodes) return [n];
    if (!n.tagName?.startsWith('nb-')) return [children(n, n.childNodes.flatMap(render))];
    const name = n.tagName.slice(3);
    if (['slot','column','tab'].includes(name)) fail(n, 'NB1004', 'Misplaced ' + n.tagName);
    if (!Object.hasOwn(definitions, name)) {
      if (ctx.strict) fail(n, 'NB1001', 'Unknown component ' + n.tagName);
      ctx.warnings.push(diagnostic(n, 'NB1001', 'Preserved unknown ' + n.tagName, 'warning'));
      return [children(n, n.childNodes.flatMap(render))];
    }
    ctx.components.push(n.tagName);
    const [tag, specific = ''] = definitions[name];
    const allowed = (global + ' ' + specific).split(' ');
    const get = key => attr(n, key);
    const take = new Set(['class']);
    const consume = (...keys) => keys.forEach(k => take.add(k));
    const el = (tag, props, items) => element(n, tag, props, items);
    const part = (tag, cls, items) => el(tag, { class: cls }, items);
    const body = () => n.childNodes.flatMap(render);
    const classes = [{ header: 'nb-app-header', main: 'nb-app-content', footer: 'nb-app-footer',
      tooltip: 'nb-button' }[name] ?? n.tagName];
    const props = {};
    const add = (key, value) => {
      if (value == null) return;
      if (get(key) != null && get(key) !== value) fail(n, 'NB1002', 'Conflicting ' + key);
      props[key] = value;
    };
    for (const { name: key } of n.attrs) {
      if (!allowed.includes(key) && !/^(aria|data)-.+/.test(key)) fail(n, 'NB1002', 'Unsupported ' + key + ' on ' + n.tagName);
      if (boolean.has(key) && !(key === 'open' && name === 'button')) flag(n, key);
    }
    if (get('size') != null) {
      consume('size');
      const size = choice(n, 'size', 'sm md lg');
      if (size !== 'md') classes.push(n.tagName + '-' + size);
    }
    if (get('variant') != null) {
      consume('variant');
      const variants = name === 'button' ? 'primary secondary outline ghost danger' : name === 'alert' ? status : 'primary ' + status;
      classes.push(n.tagName + '-' + choice(n, 'variant', variants));
    }
    for (const mod of ['dot','block','fluid']) {
      if (flag(n, mod)) { consume(mod); classes.push(n.tagName + '-' + mod); }
    }
    function native(items = [], dest = tag) {
      const out = el(dest, { ...props, class: words(...classes, get('class')) }, items);
      for (const { name: key, value } of n.attrs) if (!take.has(key)) set(out, key, value);
      return out;
    }
    if (name === 'button') {
      props.type = choice(n, 'type', 'button submit reset', 'button');
      consume('open','close');
      if (get('open') != null && get('close') != null) fail(n, 'NB1002', 'Choose open or close');
      if (flag(n, 'close')) add('data-nb-close','');
      const out = native(body());
      if (get('open') != null) triggers.push([out, required(n, 'open').replace(/^#/, '')]);
      return [out];
    }
    if (name === 'link') required(n, 'href');
    if (['input','textarea','select','checkbox','radio','switch'].includes(name)) {
      consume('label','help','error','searchable');
      const check = ['checkbox','radio','switch'].includes(name);
      if (check) props.type = name === 'radio' ? 'radio' : 'checkbox';
      if (name === 'switch') add('role', 'switch');
      if (tag === 'input') empty(n);
      if (tag === 'textarea' && n.childNodes.some(c => c.nodeName !== '#text')) fail(n,'NB1004','Use escaped text inside nb-textarea');
      const control = native(tag === 'input' ? [] : body());
      if (flag(n,'searchable')) configuration(n,control,{searchable:true});
      const wrapper = [];
      if (get('label')) {
        const label = el('label', { class: 'nb-label', for: idFor(control) }, [text(get('label'))]);
        if (check) children(label, [control, text(' ' + get('label'))]);
        wrapper.push(label);
      }
      if (!check || !get('label')) wrapper.push(control);
      for (const key of ['help','error']) {
        if (!get(key)) continue;
        const message = part('span', 'nb-' + key, [text(get(key))]);
        wrapper.push(message);
        set(control, 'aria-describedby', words(attr(control, 'aria-describedby'), idFor(message)));
        if (key === 'error') {
          if (get('aria-invalid') != null && get('aria-invalid') !== 'true') fail(n,'NB1002','error requires aria-invalid=true');
          set(control, 'aria-invalid', 'true');
        }
      }
      return wrapper.length > 1 ? [part('div','nb-field',wrapper)] : wrapper;
    }
    if (name === 'divider') {
      empty(n);
      consume('vertical');
      if (flag(n,'vertical')) {
        classes.push('nb-divider-vertical');
        add('aria-hidden','true');
        return [native([], 'span')];
      }
      return [native()];
    }
    if (get('columns') != null || get('gap') != null) {
      consume('columns','gap','style');
      const style = [];
      if (get('columns') === 'auto') classes.push('nb-grid-auto');
      else if (get('columns') != null) {
        if (!/^[1-9]\d*$/.test(get('columns'))) fail(n, 'NB1002', 'Use a positive column count or auto');
        style.push('--nb-grid-columns:' + get('columns'));
      }
      if (get('gap') != null) style.push('--nb-gap:var(--nb-space-' + choice(n, 'gap','1 2 3 4 5 6') + ')');
      props.style = [...style, get('style')].filter(Boolean).join(';') || undefined;
    }
    if (['card','dialog','drawer','page-header'].includes(name)) {
      consume('title','backdrop','placement');
      const modal = tag === 'dialog', drawer = name === 'drawer', page = name === 'page-header';
      const parts = slots(n);
      for (const key of parts.keys()) {
        if (!['','header',page ? 'actions' : 'footer'].includes(key)) fail(n,'NB4002','Unsupported slot ' + key);
      }
      if (get('title') && parts.has('header')) fail(n, 'NB4002', 'Use title or header slot');
      const section = key => (parts.get(key) ?? []).flatMap(render);
      const title = get('title') ? [text(get('title'))] : section('header');
      const out = native(), items = [];
      if (title.some(c => meaningful(c) && c.nodeName !== '#comment')) {
        const head = part(modal ? 'h2' : page ? 'h1' : 'header',
          drawer ? 'nb-heading nb-drawer-header' : modal || page ? 'nb-heading' : 'nb-card-header', title);
        if (modal && !get('aria-labelledby') && !get('aria-label')) set(out, 'aria-labelledby', idFor(head));
        items.push(head);
      } else items.push(...title.filter(c => c.nodeName === '#comment'));
      const main = section('');
      if (main.some(c => meaningful(c) && c.nodeName !== '#comment')) {
        if (drawer || name === 'card') items.push(part('div', n.tagName + '-body', main));
        else items.push(...main);
      } else items.push(...main.filter(c => c.nodeName === '#comment'));
      const end = section(page ? 'actions' : 'footer');
      if (end.some(c => meaningful(c) && c.nodeName !== '#comment')) items.push(part(page ? 'div' : 'footer', page ? 'nb-actions' :
        name === 'dialog' ? 'nb-flex' : n.tagName + '-footer', end));
      else items.push(...end.filter(c => c.nodeName === '#comment'));
      if (modal) {
        if (!attr(out,'aria-label') && !attr(out,'aria-labelledby')) fail(n,'NB1003','Provide title or an accessible dialog name');
        if (drawer && get('placement')) set(out,'data-nb-placement',choice(n,'placement','start end top bottom'));
        if (flag(n,'backdrop')) set(out,'data-nb-backdrop','true');
        targets.set(idFor(out), name);
      }
      return [children(out, items)];
    }
    if (name === 'dropdown' || name === 'popover') {
      consume('label','placement');
      add('hidden', '');
      if (get('label')) add('aria-label', get('label'));
      const out = native(body());
      targets.set(idFor(out), name);
      out.placement = choice(n,'placement',placement);
      return [out];
    }
    if (name === 'tooltip') {
      consume('text','placement');
      props.type = 'button';
      add('data-nb-tooltip', required(n,'text'));
      add('data-nb-placement', choice(n,'placement',placement));
    }
    if (name === 'collapse') {
      consume('title');
      const summary = el('summary', {}, [text(required(n,'title'))]);
      const out = native([summary, ...body()]);
      if (get('id')) targets.set(get('id'), 'collapse');
      return [out];
    }
    if (name === 'accordion') {
      consume('multiple');
      add('data-nb-accordion','');
      if (flag(n,'multiple')) add('data-nb-multiple','');
      const items = body();
      const sections = items.filter(c => meaningful(c) && c.nodeName !== '#comment');
      if (!sections.length || sections.some(c => c.tagName !== 'details')) fail(n,'NB1004','Accordion expects details or nb-collapse');
      return [native(items)];
    }
    if (name === 'tabs') {
      consume('label','activation','orientation');
      add('data-nb-tabs','');
      add('data-nb-activation', choice(n,'activation','auto manual'));
      add('data-nb-orientation', choice(n,'orientation','horizontal vertical'));
      const tabs = entries(n,'nb-tab','id title disabled selected');
      const selected = tabs.filter(c => flag(c,'selected'));
      const current = selected[0] ?? tabs.find(c => !flag(c,'disabled'));
      if (!current || selected.length > 1 || flag(current,'disabled')) fail(n,'NB1004','Choose one enabled tab');
      const buttons = [], panels = [];
      for (const tab of tabs) {
        const panel = element(tab,'div',{ id: attr(tab,'id'), role:'tabpanel' },tab.childNodes.flatMap(render));
        const active = current === tab, id = idFor(panel);
        const button = element(tab,'button',{ type:'button','data-nb-tab': id, role:'tab','aria-controls': id,
          'aria-selected': String(active), disabled: flag(tab,'disabled') ? '' : null },[text(required(tab,'title'))]);
        set(panel,'aria-labelledby',idFor(button));
        if (!active) set(panel,'hidden','');
        buttons.push(button);
        panels.push(panel);
      }
      return [native([el('div', {'data-nb-tablist':'', role:'tablist','aria-label': get('label') ?? 'Tabs'}, buttons), ...panels])];
    }
    if (name === 'table') {
      consume('row-key','pagination','caption');
      const table = native();
      const keys = new Set();
      const columns = entries(n,'nb-column','field title sortable searchable').map(col => {
        empty(col);
        const field = required(col,'field');
        if (keys.has(field)) fail(col,'NB1004','Duplicate column ' + field);
        keys.add(field);
        const item = { field, title: attr(col,'title') ?? field };
        for (const key of ['sortable','searchable']) if (flag(col,key)) item[key] = true;
        return item;
      });
      const options = {};
      if (get('row-key') != null) options.rowKey = required(n,'row-key');
      if (flag(n,'pagination')) options.pagination = true;
      options.columns = columns;
      configuration(n,table,options);
      const caption = get('caption') ? [el('caption',{},[text(get('caption'))])] : [];
      const heads = columns.map(c => el('th',{scope:'col'},[text(c.title)]));
      return [children(table,[...caption, el('thead',{},[el('tr',{},heads)]), el('tbody')])];
    }
    if (['menu','breadcrumb'].includes(name)) {
      consume('label');
      if (!get('aria-labelledby') && !get('aria-label')) add('aria-label', get('label') ?? (name === 'menu' ? 'Navigation' : 'Breadcrumb'));
    }
    if (flag(n,'sticky')) { consume('sticky'); add('data-nb-sticky',''); }
    consume('enhance');
    const out = native(body());
    if (flag(n,'enhance')) out.enhance = name;
    return [out];
  }

  render(root);
  const byId = new Map();
  walk(root, node => {
    if (!node.tagName) return;
    if (attr(node,'id')) byId.set(attr(node,'id'),node);
    const parent = node.parentNode?.tagName;
    if (parent === 'select' && node.tagName && !['option','optgroup','hr','template','script'].includes(node.tagName)) {
      fail(node,'NB1004','Use native options inside select');
    }
    for (let p = node.parentNode; p; p = p.parentNode) {
      if ((['form','button','a','label'].includes(node.tagName) && node.tagName === p.tagName) ||
          (p.tagName === 'p' && ['div','section','header','footer','main','aside','nav','form','table','details','hr'].includes(node.tagName)) ||
          (['button','a'].includes(p.tagName) && ['button','input','select','textarea','a'].includes(node.tagName))) {
        fail(node, 'NB1004', 'Invalid ' + node.tagName + ' inside ' + p.tagName);
      }
    }
  });
  for (const [trigger, id] of triggers) {
    const target = byId.get(id);
    const kind = targets.get(id) ?? (target?.tagName === 'dialog' ? 'dialog' : null);
    if (!kind || !/^[a-zA-Z_][\w-]*$/.test(id)) fail(trigger,'NB3002','Provide a simple dialog, drawer, panel or collapse ID: ' + id);
    if (attr(trigger,'data-nb-toggle') != null || attr(trigger,'data-nb-target') != null) fail(trigger,'NB1002','Use open or native toggle attributes');
    set(trigger,'data-nb-toggle',kind);
    set(trigger,'data-nb-target','#' + id);
    if (attr(trigger,'aria-controls') != null && attr(trigger,'aria-controls') !== id) fail(trigger,'NB1002','aria-controls must match open');
    set(trigger,'aria-controls',id);
    if (target.placement) set(trigger,'data-nb-placement',target.placement);
  }
  walk(root, n => {
    if (!n.attrs?.length) return;
    for (const key of ['aria-controls','aria-labelledby','aria-describedby','for']) {
      if (key === 'for' && n.tagName !== 'label') continue;
      for (const id of attr(n,key)?.trim().split(/\s+/) ?? []) {
        if (!byId.has(id)) {
          if (ctx.strict && root.nodeName === '#document') fail(n,'NB3002','Unresolved ' + key + ' reference ' + id);
          ctx.warnings.push(diagnostic(n,'NB3002','External reference ' + id,'warning'));
        }
      }
    }
    const toggle = attr(n,'data-nb-toggle');
    if (!ctx.manual && ['dialog','drawer','collapse','dropdown','popover'].includes(toggle)) {
      const selector = attr(n,'data-nb-target');
      if (!/^#[a-zA-Z_][\w-]*$/.test(selector) || !byId.has(selector.slice(1))) {
        fail(n,'NB3002','Use data-nb-target with a local #id or choose manual initialization');
      }
      const target = byId.get(selector.slice(1));
      const tag = {dialog:'dialog',drawer:'dialog',collapse:'details'}[toggle];
      if (tag && target.tagName !== tag) fail(n,'NB3002','Expected a ' + tag + ' target');
      if (toggle === 'dropdown' || toggle === 'popover') {
        if (owners.has(target)) fail(n,'NB3002','Only one trigger may own a panel');
        owners.add(target);
      }
    }
    if (!toggle && !n.enhance && !n.attrs.some(a => a.name.startsWith('data-nb-'))) return;
    const kinds = ['tabs','tooltip','accordion'].filter(k => attr(n,'data-nb-' + k) != null);
    if (['dialog','drawer','collapse','dropdown','popover'].includes(toggle)) kinds.unshift(toggle);
    if (n.enhance) kinds.push(n.enhance);
    for (const kind of kinds) {
      const action = { kind, id: idFor(n) };
      if (toggle === kind) action.target = attr(n,'data-nb-target');
      ctx.actions.push(action);
    }
  });
}
