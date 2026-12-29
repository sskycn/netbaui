const token = document.querySelector('[name="studio-token"]').content;
export const kinds = { list:'列表', detail:'详情', edit:'编辑', delete:'删除', create:'新增', action:'自定义操作' };

export async function post(path, payload = {}, signal) {
  const file = payload instanceof Blob;
  const response = await fetch('/' + path, {
    method:'POST', signal, headers:{ 'Content-Type':file ? 'application/octet-stream' : 'application/json', 'X-Netba-Studio':token },
    body:file ? payload : JSON.stringify(payload)
  });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(response.status === 413 ? file || path.startsWith('batch/') ? '文档或批次超过 4 MiB' : '配置超过 1 MiB，请减少操作或列' : 'Studio 会话已结束，请重新打开开发地址');
  }
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

export function node(tag, classes, text) {
  const el = document.createElement(tag);
  el.className = classes;
  if (text != null) el.textContent = text;
  return el;
}
export function action(label, run) {
  const el = node('button','text',label);
  el.onclick = run;
  return el;
}
export function choose(label, options, value, update) {
  const el = node('select','nb-select nb-select-sm');
  el.setAttribute('aria-label',label);
  for (const [v, text] of Object.entries(options)) el.add(new Option(text,v));
  el.value = value;
  el.onchange = () => update(el.value);
  return el;
}

export function check(label, value, change) {
  const el = node('label','check');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = value;
  input.setAttribute('aria-label',label);
  input.onchange = () => change(input.checked);
  el.append(input);
  return el;
}
export function labelled(name, input) {
  const el = node('label','',name);
  el.append(input);
  return el;
}
