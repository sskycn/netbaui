import { Parser, defaultTreeAdapter as tree, html, serialize } from 'parse5';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, dirname, isAbsolute, sep } from 'node:path';

export function diagnostic(node, code, message, severity = 'error') {
  const { file = 'project', source = '', chain = [] } = node?.origin ?? {};
  const { startLine = 1, startCol = 1 } = node?.sourceCodeLocation ?? {};
  const excerpt = source.split(/\r?\n/)[startLine - 1]?.trim().slice(0, 200);
  const result = [file + ':' + startLine + ':' + startCol + ' ' + severity + ' ' + code + ' ' + message,
    excerpt && '  ' + excerpt, chain.length > 1 && '  via ' + chain.join(' → ')].filter(Boolean).join('\n');
  return Object.assign(new Error(result), { code, file, line: startLine, column: startCol, severity });
}
export function fail(node, code, message) { throw diagnostic(node, code, message); }
export function inside(root, path) {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep);
}
export function local(root, path, at) {
  if (!inside(root, path)) fail(at, 'NB2003', 'Path must stay inside src');
  let real;
  try { real = realpathSync(path); } catch { fail(at, 'NB2001', 'Missing local file ' + relative(root, path)); }
  if (real !== path || !statSync(real).isFile()) fail(at, 'NB2003', 'Use a regular file inside src without symlinks');
  return real;
}

export const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
export function set(node, name, value) {
  const existing = node.attrs.find(a => a.name === name);
  if (existing) existing.value = value;
  else node.attrs.push({ name, value });
}
export const text = value => tree.createTextNode(value);
export function children(node, items) {
  node.childNodes = items;
  for (const item of items) item.parentNode = node;
  return node;
}
export function element(from, tag, props = {}, items = []) {
  const node = tree.createElement(tag, html.NS.HTML, []);
  node.origin = from.origin;
  node.sourceCodeLocation = from.sourceCodeLocation;
  for (const [name, value] of Object.entries(props)) if (value != null) set(node, name, value);
  return children(node, items);
}
export function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes ?? []) walk(child, visit);
}
export const meaningful = n => n.nodeName !== '#text' || Boolean(n.value.trim());
export function required(node, name) {
  const value = attr(node, name);
  if (!value?.trim()) fail(node, 'NB1003', 'Provide ' + name + ' on <' + node.tagName + '>');
  return value;
}
export function only(node, allowed) {
  for (const { name } of node.attrs) {
    if (!allowed.includes(name)) fail(node, 'NB1002', 'Unsupported ' + name + ' on <' + node.tagName + '>');
  }
}

// Observe the original tokens before HTML5 tree recovery can discard a directive.
class SourceParser extends Parser {
  tags = [];
  onStartTag(token) {
    if (token.tagName.startsWith('nb-') && ['table','thead','tbody','tfoot','tr','colgroup','select','option'].includes(this.openElements.current?.tagName)) {
      token.misplaced = true;
    }
    this.tags.push(token);
    super.onStartTag(token);
  }
  onDoctype(token) {
    this.doctype = token;
    super.onDoctype(token);
  }
}
function parse(origin) {
  const errors = [], wrappers = ['html','head','body'];
  const options = { sourceCodeLocationInfo: true, onParseError: e => errors.push(e) };
  let parser = SourceParser.getFragmentParser(null, options);
  parser.tokenizer.write(origin.source, true);
  const full = parser.doctype || parser.tags.some(t => wrappers.includes(t.tagName));
  if (full) {
    errors.length = 0;
    parser = new SourceParser(options);
    parser.tokenizer.write(origin.source, true);
  }
  const root = full ? parser.document : parser.getFragment();
  const at = sourceCodeLocation => ({ origin, sourceCodeLocation });
  for (const t of parser.tags) {
    if (t.misplaced) fail(at(t.location), 'NB1004', 'Use a native table cell or option in this context');
    if (t.tagName.startsWith('nb-') && t.selfClosing) {
      fail(at(t.location), 'NB1004', 'Use an explicit closing tag </' + t.tagName + '>');
    }
  }
  const error = errors.find(e => e.code !== 'missing-doctype');
  if (error) fail(at(error), 'NB1004', 'Invalid HTML: ' + error.code);
  const seen = new Set(), starts = new Set();
  function check(node, depth, inert) {
    if (depth > 200) fail(at(node.sourceCodeLocation), 'NB2004', 'HTML nesting exceeds 200 levels');
    if (node.tagName && node.sourceCodeLocation) starts.add(node.sourceCodeLocation.startOffset);
    if (node.tagName?.startsWith('nb-') && (inert || node.namespaceURI !== html.NS.HTML || !node.sourceCodeLocation?.endTag)) {
      fail(at(node.sourceCodeLocation), 'NB1004', 'Close components explicitly in HTML. Escape examples in templates or SVG.');
    }
    for (const item of node.childNodes ?? []) check(item, depth + 1, inert);
    if (node.content) check(node.content, depth + 1, true);
  }
  check(root, 0, false);
  for (const t of parser.tags) {
    if (wrappers.includes(t.tagName)) {
      if (seen.has(t.tagName)) fail(at(t.location), 'NB1004', 'Duplicate ' + t.tagName);
      seen.add(t.tagName);
    }
    if ((t.tagName.startsWith('nb-') || t.tagName === 'form') && !starts.has(t.location.startOffset)) {
      fail(at(t.location), 'NB1004', 'Misplaced or nested <' + t.tagName + '>');
    }
  }
  // Literal examples are text, even when authored with unescaped component tags.
  walk(root, node => {
    if (!['code','pre'].includes(node.tagName) && !node.parentNode?.literal) return;
    if (!node.childNodes) return;
    node.literal = true;
    children(node,node.childNodes.map(child => {
      const loc = child.sourceCodeLocation;
      return child.tagName?.startsWith('nb-') ? text(origin.source.slice(loc.startOffset,loc.endOffset)) : child;
    }));
  });
  return root;
}

function substitute(node, params, reserve) {
  if (node.literal || node.parentNode?.literal) return;
  const replace = value => {
    if (!value.includes('{{nb:')) return value;
    if (value.replace(/\{\{nb:[^{}]*\}\}/g,'').includes('{{nb:')) fail(node,'NB4001','Use {{nb:name}} for a static parameter');
    return value.replace(/\{\{nb:([^{}]*)\}\}/g, (_, key) => {
      if (!/^[a-z][a-z0-9_-]*$/.test(key) || !Object.hasOwn(params, key)) {
        fail(node, 'NB4001', 'Supply a static parameter named ' + key);
      }
      reserve(params[key]);
      return params[key];
    });
  };
  if (node.nodeName === '#text' && !['script','style','noscript','iframe','code','pre'].includes(node.parentNode?.tagName)) {
    node.value = replace(node.value);
  }
  for (const a of node.attrs ?? []) {
    if (!a.value.includes('{{nb:')) continue;
    if (/^on|^(style|srcdoc)$/i.test(a.name) || ['style','script'].includes(node.tagName) ||
        (a.name === 'src' && ['nb-use','nb-include','nb-layout'].includes(node.tagName))) {
      fail(node, 'NB4003', 'Parameters are not allowed in executable contexts or directive paths');
    }
    a.value = replace(a.value);
    if (/^(href|src|action|formaction|data|srcset|poster)$/i.test(a.name) &&
        /^(javascript|vbscript|data):/i.test(a.value.replace(/[\x00-\x20]/g, ''))) {
      fail(node, 'NB4003', 'Use a non-executable URL');
    }
  }
}
export function slots(node) {
  const result = new Map(), body = [];
  for (const child of node.childNodes) {
    if (child.tagName !== 'nb-slot') { body.push(child); continue; }
    only(child, ['name']);
    const key = attr(child, 'name') || '';
    if (result.has(key)) fail(child, 'NB4002', 'Duplicate slot ' + (key || 'default'));
    result.set(key, child.childNodes);
  }
  if (body.some(meaningful)) {
    if (result.has('')) fail(node, 'NB4002', 'Use either direct children or an explicit default slot');
    result.set('', body);
  }
  return result;
}

export function compose(ctx, file, source) {
  let bytes = 0, count = 0, expansion = 0;
  function load(path, chain, at, params, outlets, literal) {
    const name = relative(ctx.src, path), route = [...chain, name];
    if (chain.includes(name)) fail(at, 'NB2002', 'Circular include: ' + route.join(' → '));
    if (chain.length >= ctx.depth || ++count > 10000) fail(at, 'NB2004', 'Too many nested or repeated fragments');
    if (literal == null) {
      local(ctx.src, path, at);
      ctx.deps.add(name);
    }
    let cached = literal == null && ctx.cache.get(name);
    if (!cached) {
      if (literal == null && statSync(path).size > ctx.maxBytes) fail(at, 'NB2004', 'Source exceeds byte limit');
      const input = literal ?? readFileSync(path, 'utf8');
      cached = { input, ast: parse({ file: name, source: input, chain: route }) };
      if (literal == null) ctx.cache.set(name, cached);
    }
    bytes += Buffer.byteLength(cached.input);
    if (bytes > ctx.maxBytes) fail(at, 'NB2004', 'Expanded sources exceed byte limit');
    const origin = { file: name, source: cached.input, chain: route };
    const root = structuredClone(cached.ast);
    function reserve(value) {
      expansion += Buffer.byteLength(value);
      if (expansion > ctx.maxBytes) fail(at,'NB2004','Parameter expansion exceeds byte limit');
    }
    walk(root, node => { node.origin = origin; substitute(node, params, reserve); });
    if (at && at.tagName !== 'nb-layout' && root.nodeName === '#document') {
      fail(at, 'NB1004', 'Includes and custom components must be fragments');
    }
    function include(node, data, content) {
      const src = required(node, 'src');
      if (!/\.html?$/i.test(src) || /^(\/|[a-z]+:)|[\\?#\0]/i.test(src)) fail(node, 'NB2003', 'Use a relative HTML file');
      return load(resolve(dirname(path), src), route, node, data, content);
    }
    function instantiate(node) {
      children(node, node.childNodes.flatMap(expand));
      const data = Object.fromEntries(node.attrs.filter(a => a.name !== 'src').map(a => [a.name, a.value]));
      const content = slots(node);
      const result = include(node, data, { content, consumed: new Set() });
      if (content.size) fail(node, 'NB4002', 'Unused slot ' + (content.keys().next().value || 'default'));
      return result;
    }
    function expand(node) {
      if (!node.childNodes) return [node];
      if (node.tagName === 'nb-layout') fail(node, 'NB1004', 'Layout must be the only page root');
      if (node.tagName === 'nb-include') {
        only(node, ['src']);
        if (node.childNodes.some(meaningful)) fail(node, 'NB1004', 'An include must be empty');
        return include(node, params, outlets).childNodes;
      }
      if (node.tagName === 'nb-use') return instantiate(node).childNodes;
      if (node.tagName === 'nb-slot' && outlets && node.parentNode?.tagName !== 'nb-use') {
        only(node, ['name']);
        const key = attr(node, 'name') || '';
        if (outlets.consumed.has(key)) fail(node, 'NB4002', 'Duplicate slot outlet ' + key);
        outlets.consumed.add(key);
        if (outlets.content.has(key)) {
          const content = outlets.content.get(key);
          outlets.content.delete(key);
          if (key && ['nb-card','nb-dialog','nb-drawer','nb-page-header'].includes(node.parentNode?.tagName)) {
            return [children(node, content)];
          }
          return content;
        }
        if (key && ['nb-card','nb-dialog','nb-drawer','nb-page-header'].includes(node.parentNode?.tagName)) {
          return [children(node, node.childNodes.flatMap(expand))];
        }
        return node.childNodes.flatMap(expand);
      }
      return [children(node, node.childNodes.flatMap(expand))];
    }
    const roots = root.childNodes.filter(n => meaningful(n) && n.nodeName !== '#comment');
    if (!at && roots.length === 1 && roots[0].tagName === 'nb-layout') {
      const result = instantiate(roots[0]);
      if (result.nodeName !== '#document') fail(roots[0], 'NB1004', 'Layout must be an HTML document');
      const comments = root.childNodes.filter(n => n.nodeName === '#comment');
      if (comments.length) children(result, [...comments, ...result.childNodes]);
      return result;
    }
    expand(root);
    return root;
  }
  return load(file, [], null, {}, null, source);
}

export function output(root, ctx) {
  walk(root, node => {
    const first = node.childNodes?.[0];
    if (['pre','textarea','listing'].includes(node.tagName) && first?.value?.startsWith('\n')) first.value = '\n' + first.value;
  });
  const value = serialize(root);
  if (Buffer.byteLength(value) > ctx.maxBytes) fail(root, 'NB2004', 'Generated HTML exceeds byte limit');
  return value;
}
