const token = document.querySelector('[name="studio-token"]').content;
export const kinds = { list:'列表', detail:'详情', edit:'编辑', delete:'删除', create:'新增', action:'自定义操作' };

export async function post(path, payload = {}, signal, attempt = 0) {
  const file = payload instanceof Blob;
  const response = await fetch('/' + path, {
    method:'POST', signal, headers:{ 'Content-Type':file ? 'application/octet-stream' : 'application/json', 'X-Netba-Studio':token },
    body:file ? payload : JSON.stringify(payload)
  });
  // A 429 means the bounded queue rejected the request before dispatch.
  // Never retry a write after a network failure or an ambiguous response.
  if (response.status === 429 && !signal?.aborted) {
    // Draft writes and document imports share a single bounded worker.
    // Let read-only previews wait for it without growing the server queue.
    const retries = ['work/read','work/content','work/preview'].includes(path) ? 7 : 3;
    if (attempt < retries) {
      await response.text();
      await new Promise(resolve=>setTimeout(resolve,80*(attempt+1)));
      signal?.throwIfAborted();
      return post(path,payload,signal,attempt+1);
    }
  }
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error(response.status === 413 ? (path.startsWith('source/') || path.startsWith('work/')) ? '源码请求过大，请缩小页面' : file || path.startsWith('batch/') ? '文档或批次超过 4 MiB' : '配置超过 1 MiB，请减少操作或列' : 'Studio 会话已结束，请重新打开开发地址');
  }
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value.error),{diagnostic:value.diagnostic});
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

// Each editor owns its own history. Keep snapshots in the tab, never on disk.
export function editHistory(undo, redo, snapshot, restore, limit = 60) {
  const past = [], future = [];
  function update() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
  }
  function move(from, to, button, other) {
    if (!from.length) return;
    const focused = document.activeElement === button;
    to.push(snapshot());
    restore(from.pop());
    update();
    if (focused && button.disabled) other.focus();
  }
  function connect() {
    undo.onclick = () => move(past, future, undo, redo);
    redo.onclick = () => move(future, past, redo, undo);
    update();
  }
  connect();
  return {
    connect,
    remember() {
      if (past.length >= limit) past.shift();
      past.push(snapshot());
      future.length = 0;
      update();
    },
    clear() {
      past.length = future.length = 0;
      update();
    }
  };
}
