// The import boundary is deliberately narrower than the OpenAPI specification.
// Work from allowlisted properties. Never follow a URL or execute an extension.
const key = value => typeof value === 'string' && /^[\p{L}\p{N}_-]+$/u.test(value)
  && !['__proto__', 'prototype', 'constructor'].includes(value);
const title = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function check(ok, message) {
  if (!ok) throw new Error(message);
}

export function parseContract(doc) {
  const swagger = doc?.swagger === '2.0';
  check(swagger || /^3\.[01]\.\d+$/.test(doc?.openapi), '请选择 OpenAPI 3.0、3.1 或 Swagger 2.0 JSON');
  check(object(doc.paths), '缺少 paths 对象');
  let budget = 30000;
  function resolve(input, depth = 0) {
    check(--budget > 0 && depth < 20, '引用递归或展开量过大');
    check(object(input), '缺少对象定义');
    const ref = input.$ref;
    if (ref === undefined) return input;
    check(typeof ref === 'string' && ref.startsWith('#/'), '不支持外部引用');
    let value = doc;
    for (const part of ref.slice(2).split('/')) {
      const name = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~');
      check(object(value) && Object.hasOwn(value, name), '无法解析 ' + ref);
      value = value[name];
    }
    return resolve(value, depth + 1);
  }
  function schema(input, depth = 0) {
    const s = resolve(input);
    check(depth < 12 && !s.oneOf && !s.anyOf && !s.not, '不支持递归或联合模型');
    if (s.allOf) {
      const properties = Object.create(null);
      const required = new Set();
      for (const part of [...s.allOf.map(x => schema(x, depth + 1)), s]) {
        check(part.properties || !part.type || part.type === 'object', '只支持对象的 allOf');
        for (const [name, prop] of Object.entries(part.properties || {})) {
          check(!Object.hasOwn(properties, name), 'allOf 字段重复 · ' + name);
          properties[name] = prop;
        }
        for (const name of part.required || []) required.add(name);
      }
      return { type: 'object', properties, required: [...required] };
    }
    if (!Array.isArray(s.type)) return s;
    const types = s.type.filter(t => t !== 'null');
    check(types.length === 1, '不支持联合类型');
    return { ...s, type: types[0], nullable: s.type.includes('null') };
  }

  const warnings = [];
  function field(name, input, place, required) {
    const s = schema(input);
    check(key(name), '无法映射字段 ' + name);
    if (place === 'body' && s.readOnly) return;
    if (place === 'output' && (s.writeOnly || s.format === 'password')) return;
    const kind = s.type === 'string' && ['date', 'email', 'password'].includes(s.format) ? s.format : s.type;
    check(['string', 'date', 'email', 'password', 'integer', 'number', 'boolean'].includes(kind)
      && !['binary', 'byte'].includes(s.format), '不支持的字段类型 · ' + name);
    const options = (s.enum || []).filter(x => x !== null);
    check(options.length <= 200 && options.every(x => ['string','number','boolean'].includes(typeof x)), '无效枚举 · ' + name);
    return {
      name, label: title(s.title, name), place, kind, required, visible: true,
      nullable: !!(s.nullable || s['x-nullable']), writeOnly: !!s.writeOnly || kind === 'password', options,
      min: s.minimum ?? null, max: s.maximum ?? null, minLength: s.minLength ?? null, maxLength: s.maxLength ?? null
    };
  }
  function fields(s, place, location) {
    check(object(s.properties), '需要包含 properties 的对象模型');
    const result = [];
    for (const [name, input] of Object.entries(s.properties)) {
      const required = !!s.required?.includes(name);
      try {
        const f = field(name, input, place, required);
        if (f) result.push(f);
      } catch (error) {
        if (place === 'body') throw error;
        warnings.push(location + ' · 已跳过响应字段 ' + name + ' · ' + error.message);
      }
    }
    for (const name of s.required || []) check(Object.hasOwn(s.properties, name), '缺少必填字段定义 · ' + name);
    return result;
  }
  function jsonModel(item) {
    const value = resolve(item);
    const raw = swagger ? value.schema : value.content?.['application/json']?.schema;
    check(raw, '需要 application/json 的 schema');
    return schema(raw);
  }
  function response(op, location) {
    const entries = Object.entries(op.responses || {}).filter(([code]) => /^2(\d\d|XX)$/.test(code) && code !== '204');
    check(entries.length === 1, '需要明确且唯一的成功响应模型');
    let s = jsonModel(entries[0][1]);
    let prefix = '';
    if (s.properties?.data) {
      const inner = schema(s.properties.data);
      if (inner.type === 'array' || inner.properties) {
        s = inner;
        prefix = 'data';
      }
    }
    const path = name => [prefix, name].filter(Boolean).join('.');
    const names = Object.keys(s.properties || {});
    const arrays = names.filter(name => {
      try { return resolve(s.properties[name]).type === 'array'; } catch { return false; }
    });
    const array = arrays.find(n => ['items', 'rows', 'results', 'records', 'list'].includes(n)) ||
      (arrays.length === 1 && names.length <= 3 ? arrays[0] : undefined);
    if (s.type === 'array' || array) {
      const items = array ? schema(s.properties[array]).items : s.items;
      const columns = fields(schema(items), 'output', location);
      check(columns.length, '没有可读列');
      const count = names.find(k => ['total','totalCount','count'].includes(k));
      return { columns, rows: path(array), total: count ? path(count) : '' };
    }
    return { fields: fields(s, 'output', location), result: prefix };
  }
  function operation(path, method, item) {
    const op = resolve(item[method.toLowerCase()]);
    const location = method + ' ' + path;
    const id = title(op.operationId, location);
    const params = new Map();
    for (const p of [...item.parameters || [], ...op.parameters || []].map(v => resolve(v))) {
      params.set(p.in + ':' + p.name, p);
    }
    const param = path.match(/\/\{([^/{}]+)\}(?:\/|$)/)?.[1];
    check(/^\/(?!\/)[\p{L}\p{N}_.~:/{}-]*$/u.test(path) && !/\/\.\.?(?:\/|$)/.test(path)
      && !/[{}]/.test(param ? path.replace('{' + param + '}', '') : path), '仅支持一个完整路径参数');
    if (param) check(key(param) && params.has('path:' + param), '请声明路径参数 ' + param);
    const input = [];
    for (const p of params.values()) {
      if (p.in === 'path') {
        check(p.name === param && ['string','integer','number'].includes(schema(swagger ? p : p.schema).type), '路径参数必须为标量');
      } else if (p.in === 'query') {
        check(!p.content && !p.allowReserved && (!p.style || p.style === 'form'), '需要自定义查询序列化');
        input.push(field(p.name, swagger ? p : p.schema, 'query', !!p.required));
      } else if (swagger && p.in === 'body') {
        check((op.consumes || doc.consumes || ['application/json']).includes('application/json'), '只支持 JSON 请求');
        input.push(...fields(jsonModel(p), 'body', location));
      } else {
        check(!p.required && p.in !== 'formData', '需要适配参数 ' + p.in + ' · ' + p.name);
        warnings.push(location + ' · 可选参数由请求适配器提供 · ' + p.name);
      }
    }
    if (!swagger && op.requestBody) input.push(...fields(jsonModel(op.requestBody), 'body', location));
    let mapping;
    let kind = 'action';
    let result = '';
    if (method === 'GET') {
      check(input.every(f => f.place === 'query'), '不支持带请求体的 GET');
      const output = response(op, location);
      if (output.columns) {
        check(!param, '嵌套列表需要单独页面');
        mapping = output;
        kind = 'list';
      } else {
        check(output.fields.length, '没有可读详情字段');
        input.push(...output.fields);
        result = output.result;
        kind = 'detail';
      }
    } else if (method === 'DELETE') {
      check(param, '不自动生成批量删除');
      kind = 'delete';
    } else if (param && /\/\{[^}]+\}$/.test(path) && ['PATCH','PUT'].includes(method)) kind = 'edit';
    else if (method === 'POST' && !param && item.get) kind = 'create';
    const label = title(op.summary, ({ list:'查询', detail:'详情', edit:'编辑', delete:'删除', create:'新增' })[kind] || id);
    const route = param ? path.slice(0, path.indexOf('/{')) : path.replace(/\/$/, '');
    const action = { id, method, path, kind, label, after:'refresh', result, fields:input,
      confirm: ['delete','action'].includes(kind) ? '确认执行“' + label + '”吗？' : '' };
    return { route, action, mapping, tag: title(op.tags?.[0], '') };
  }

  const parsed = [];
  const ids = new Map();
  for (const [path, value] of Object.entries(doc.paths)) {
    try {
      const item = resolve(value);
      for (const method of ['GET','POST','PUT','PATCH','DELETE']) {
        if (!item[method.toLowerCase()]) continue;
        try {
          const record = operation(path, method, item);
          const id = record.action.id;
          ids.set(id, (ids.get(id) || 0) + 1);
          parsed.push(record);
        } catch (error) { warnings.push(method + ' ' + path + ' · ' + error.message); }
      }
    } catch (error) { warnings.push(path + ' · ' + error.message); }
  }
  check(budget > 0 && parsed.length <= 500, '文档过于复杂，请按资源拆分');
  const groups = new Map();
  for (const { route, action, mapping, tag } of parsed) {
    if (ids.get(action.id) > 1) {
      warnings.push(action.id + ' 重名，改用方法与路径');
      action.id = action.method + ' ' + action.path;
    }
    const parent = !mapping && !parsed.some(p => p.mapping && p.route === route) &&
      parsed.filter(r => r.mapping && route.startsWith(r.route + '/')).sort((a,b) => b.route.length-a.route.length)[0];
    const base = parent?.route ?? route;
    const name = base.split('/').pop();
    const slug = name.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0,48);
    if (!groups.has(base)) groups.set(base, {
      slug: /^[a-z]/.test(slug) ? slug : 'records', title: tag || name || '数据管理', base:'',
      rowKey:'', rows:'', total:'', pageKey:'', sizeKey:'', columns:[], operations:[]
    });
    const group = groups.get(base);
    if (mapping) {
      Object.assign(group, mapping);
      const match = pattern => action.fields.find(f => pattern.test(f.name))?.name || '';
      const page = match(/^(page|pageNum|pageNo|pageNumber)$/i);
      const size = match(/^(pageSize|size|limit|per_page)$/i);
      if (page && size && group.total) Object.assign(group, { pageKey:page, sizeKey:size });
      else if (page || size) warnings.push(action.path + ' · 请确认分页参数与总数路径');
      group.rowKey = group.columns.find(f => /^id$/i.test(f.name))?.name || '';
    }
    group.operations.push(action);
  }
  return { groups:[...groups.values()], warnings };
}

// Keep presentation choices only where the new contract still permits them.
export function reconcile(page, old, changes) {
  if (!old) return;
  function merge(next, previous, name) {
    const key = f => f.place + ':' + f.name;
    const order = previous.map(key);
    next.sort((a,b) => (order.indexOf(key(a)) + 1 || Infinity) - (order.indexOf(key(b)) + 1 || Infinity));
    for (const f of next) {
      const before = previous.find(v => key(f) === key(v));
      if (!before) { changes.push(name + ' · 新增 ' + f.name); continue; }
      f.label = before.label;
      if (!f.required || f.place === 'output') f.visible = before.visible;
      if (before.kind === 'textarea' && f.kind === 'string') f.kind = before.kind;
      if (before.kind !== f.kind || f.required !== before.required || f.nullable !== before.nullable)
        changes.push(name + ' · 类型或约束变化 ' + f.name);
    }
    for (const f of previous) if (!next.some(v => key(f) === key(v))) changes.push(name + ' · 移除 ' + f.name);
  }
  page.title = old.title;
  page.theme = structuredClone(old.theme);
  page.base = old.base;
  if (page.columns.some(f => f.name === old.rowKey)) page.rowKey = old.rowKey;
  merge(page.columns, old.columns, '列');
  for (const op of page.operations) {
    const prev = old.operations.find(o => o.id === op.id && o.method === op.method && o.path === op.path);
    if (prev) {
      Object.assign(op, { label:prev.label, confirm:prev.confirm, after:prev.after });
      merge(op.fields, prev.fields, prev.label);
    } else changes.push('新增或已改动 · ' + op.method + ' ' + op.path);
  }
  for (const prev of old.operations) if (!page.operations.some(o => o.id === prev.id && o.method === prev.method && o.path === prev.path))
    changes.push('移除或已改动 · ' + prev.method + ' ' + prev.path);
}
