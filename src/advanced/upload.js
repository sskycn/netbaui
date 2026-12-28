import { create, emit } from '../core/dom.js';
import { button, constraints, notify } from './control.js';

export function uploader(input, config, signal, gallery) {
  let concurrency = config.concurrency ?? 3;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new RangeError('Invalid concurrency');
  function configure() {
    return constraints(input, {
      multiple: config.multiple, accept: config.accept == null ? null : [config.accept].flat().join(',')
    });
  }
  let restore = configure();
  const root = create('div','nb-upload');
  const drop = create('div','nb-drop', 'Drop files here or use the file picker');
  const list = create('ul','nb-file-list');
  const status = create('p','nb-help');
  status.setAttribute('role','status');
  const actions = create('div','nb-flex');
  const startButton = button('Start upload', start);
  const cancelButton = button('Cancel all', cancelAll);
  if (config.upload) actions.append(startButton, cancelButton);
  root.append(drop, list, actions, status);
  input.after(root);
  const entries = new Map();
  const queue = [];
  const active = new Set();
  let serial = 0, writing = false;
  const disabled = () => input.matches(':disabled');
  const pending = () => [...entries.values()].some(item => ['queued','uploading'].includes(item.state));
  function state() {
    startButton.disabled = disabled() || ![...entries.values()].some(item => item.state === 'selected');
    const busy = pending();
    cancelButton.disabled = !busy;
    root.setAttribute('aria-busy', String(busy));
  }
  function paint(item) {
    item.label.textContent = item.state;
    item.progress.hidden = item.state !== 'uploading';
    if (item.percent == null) item.progress.removeAttribute('value');
    else item.progress.value = item.percent;
    item.cancel.hidden = !['queued','uploading'].includes(item.state);
    item.retry.hidden = !['cancelled','error'].includes(item.state);
    item.retry.disabled = disabled() || active.has(item);
    item.remove.disabled = disabled();
  }
  function transition(item, value) {
    item.state = value;
    if (['success','error','cancelled'].includes(value)) status.textContent = item.file.name + ' · ' + value;
    paint(item);
    state();
    if (!signal.aborted) emit(input, 'uploadstate', { id: item.id, state: value });
  }
  async function run(item) {
    active.add(item);
    const task = item.task = new AbortController();
    const current = () => item.task === task && !signal.aborted;
    item.percent = null;
    transition(item, 'uploading');
    try {
      if (!current()) return;
      const result = await config.upload(item.file, {
        signal: task.signal,
        onProgress(value) {
          if (!current()) return false;
          if (!Number.isFinite(value) || value < 0 || value > 100) return false;
          item.percent = value;
          item.progress.value = value;
          return true;
        }
      });
      if (!current()) return;
      item.task = null;
      item.result = result;
      transition(item, 'success');
    } catch {
      if (current()) { item.task = null; transition(item, 'error'); }
    } finally {
      active.delete(item);
      if (!signal.aborted) {
        if (entries.has(item.id)) paint(item);
        pump();
      }
    }
  }
  function pump() {
    while (!disabled() && active.size < concurrency && queue.length && !signal.aborted) {
      const item = queue.shift();
      if (item.state === 'queued' && entries.has(item.id)) run(item);
    }
  }
  function enqueue(item) {
    queue.push(item);
    transition(item, 'queued');
  }
  function start() {
    if (signal.aborted || !config.upload || disabled()) return false;
    for (const item of entries.values()) if (item.state === 'selected') enqueue(item);
    pump();
    return true;
  }
  function retry(id) {
    const item = entries.get(id);
    if (!item || disabled() || active.has(item) || !['cancelled','error'].includes(item.state)) return false;
    enqueue(item);
    pump();
    return true;
  }
  function cancel(id) {
    const item = entries.get(id);
    if (!item || !['queued','uploading'].includes(item.state)) return false;
    const task = item.task;
    item.task = null;
    const index = queue.indexOf(item);
    if (index >= 0) queue.splice(index,1);
    task?.abort();
    if (entries.has(id) && item.state !== 'cancelled') transition(item, 'cancelled');
    return true;
  }
  function cancelAll() { for (const id of entries.keys()) cancel(id); }
  function append(file) {
    const id = ++serial;
    const row = create('li','nb-file');
    const info = create('div','nb-stack');
    const label = create('span','nb-secondary');
    const size = file.size < 1024 ? file.size + ' B' :
      file.size < 1048576 ? (file.size / 1024).toFixed(1) + ' KiB' : (file.size / 1048576).toFixed(1) + ' MiB';
    const progress = create('progress','');
    progress.max = 100;
    progress.setAttribute('aria-label', file.name);
    info.append(create('strong','',file.name), create('small','',size), label, progress);
    const stop = button('Cancel', () => cancel(id), 'Cancel ' + file.name);
    const again = button('Retry', () => retry(id), 'Retry ' + file.name);
    const discard = button('Remove', () => remove(id), 'Remove ' + file.name);
    const item = { id, file, row, state:'selected', label, progress, cancel:stop, retry:again, remove:discard };
    entries.set(id, item);
    gallery?.add(item);
    row.append(info, stop, again, discard);
    list.append(row);
    paint(item);
  }
  function write(change) {
    const transfer = new DataTransfer();
    for (const item of entries.values()) transfer.items.add(item.file);
    input.files = transfer.files;
    state();
    if (change) {
      writing = true;
      try { notify(input, signal); } finally { writing = false; }
    }
  }
  function discard(item) {
    cancel(item.id);
    if (!entries.delete(item.id)) return;
    gallery?.remove(item);
    item.row.remove();
    item.file = item.result = null;
  }
  function remove(id) {
    const item = entries.get(id);
    if (!item || disabled()) return false;
    discard(item);
    if (!signal.aborted) write(true);
    return true;
  }
  function clear() {
    for (const item of entries.values()) discard(item);
    if (signal.aborted) return;
    input.value = '';
    status.textContent = '';
    state();
  }
  function check(file) {
    if (!(file instanceof File)) return 'Expected a file';
    if (file.size > config.maxSize) return 'File too large';
    const hints = input.accept.toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
    const type = file.type.toLowerCase();
    if (hints.length && !hints.some(hint => hint.startsWith('.') ? file.name.toLowerCase().endsWith(hint) :
      hint.endsWith('/*') ? type.startsWith(hint.slice(0, -1)) : type === hint)) return 'Unsupported file type';
    if (config.validate) {
      let result;
      try { result = config.validate(file); } catch { return 'Invalid file'; }
      if (result !== true) return typeof result === 'string' ? result : 'Invalid file';
    }
  }
  function add(files, change = true, auto = config.autoUpload) {
    if (disabled() || signal.aborted) return false;
    const errors = [];
    let count = 0;
    for (const file of files) {
      const issue = check(file);
      if (signal.aborted) return false;
      if (issue) { errors.push(file.name + ' · ' + issue); continue; }
      if ((input.multiple ? entries.size : count) >= (input.multiple ? config.maxFiles ?? Infinity : 1)) {
        errors.push('File count limit reached');
        break;
      }
      if (!input.multiple) clear();
      append(file);
      count++;
    }
    status.textContent = errors.join(' · ');
    write(change && count > 0);
    if (auto && count) start();
    return count > 0;
  }
  input.addEventListener('change', () => { if (!writing) add(Array.from(input.files), false); }, { signal });
  root.addEventListener('dragover', event => event.preventDefault(), { signal });
  root.addEventListener('drop', event => {
    event.preventDefault();
    if (!disabled()) add(event.dataTransfer.files);
  }, { signal });
  function sync() {
    if (disabled()) cancelAll();
    for (const item of entries.values()) paint(item);
    state();
  }
  if (input.files.length) add(Array.from(input.files), false, false);
  sync();
  return {
    add, start, retry, cancel, cancelAll, remove, clear, sync, reset: clear, isPending: pending,
    getValue: () => input.multiple ? Array.from(input.files) : input.files[0] ?? null,
    setValue() { clear(); },
    getFiles: () => Array.from(entries.values(), ({ id, file, state, percent }) => ({ id, file, state, progress: percent ?? null })),
    getResults: () => [...entries.values()].filter(item => item.state === 'success').map(item => item.result),
    validate() {
      if (config.blockPending && pending()) return 'Wait for uploads to finish.';
      if (config.requireSuccess && [...entries.values()].some(item => item.state !== 'success')) return 'Complete all uploads.';
      return true;
    },
    update(patch) {
      const next = 'concurrency' in patch ? patch.concurrency ?? 3 : concurrency;
      if (!Number.isSafeInteger(next) || next < 1) throw new RangeError('Invalid concurrency');
      clear();
      restore();
      Object.assign(config, patch);
      concurrency = next;
      restore = configure();
      actions.replaceChildren(...(config.upload ? [startButton, cancelButton] : []));
      gallery?.update(patch.images ?? []);
      sync();
    },
    destroy() {
      for (const item of entries.values()) discard(item);
      gallery?.destroy();
      root.remove();
      restore();
    }
  };
}
