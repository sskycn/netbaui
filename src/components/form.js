import { handle } from '../core/handle.js';
import { emit, remember } from '../core/dom.js';
import { assign, conditions, controls, discover, enabled, extract, populate, raw, same } from '../form/fields.js';
import { presentation } from '../form/errors.js';
import { nativeError, validation } from '../form/validation.js';

function setup(form, config, signal) {
  const fields = new Map();
  const baseline = new Map();
  const observed = new Map();
  const touched = new Set();
  const composing = new WeakSet();
  const parsers = new Map(Object.entries(config.parse ?? {}));
  const messages = config.messages ?? {};
  const live = () => !signal.aborted && form.isConnected;
  const adapters = new Map(Object.entries(config.controls ?? {}));
  const accepted = new Map();
  const pendingLoads = new Map();
  for (const [name, adapter] of adapters) {
    if (adapter.element?.form !== form || adapter.element.name !== name) throw new TypeError('Control name or owner mismatch');
  }
  const view = presentation(form, fields, config.summary, messages, adapters);
  const checks = validation(fields, config, view, snapshot, live);
  const conditional = conditions(fields, config.conditions, () => snapshot(true));
  let dirty = false;
  let submitted = false;
  let submission;
  let revision = 0;

  function getValue(name) {
    const adapter = adapters.get(name);
    if (adapter && !adapter.range && fields.has(name)) {
      return enabled(adapter.element) ? adapter.getValue() : undefined;
    }
    return extract(fields.get(name) ?? [], parsers.get(name));
  }
  function changed(group) {
    return group.some(node => !same(baseline.get(node), raw(node)));
  }
  function values(onlyChanged = false, tolerateInvalid = false) {
    const entries = [];
    for (const [name, group] of fields) {
      if (onlyChanged && !changed(group)) continue;
      try {
        const value = getValue(name);
        if (value !== undefined) entries.push([name, value]);
      } catch (error) {
        if (!tolerateInvalid) throw error;
        entries.push([name, null]);
      }
    }
    return Object.fromEntries(entries);
  }
  function snapshot(tolerateInvalid = false) {
    const data = values(false, tolerateInvalid);
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) data[key] = Object.freeze([...value]);
    }
    return Object.freeze(data);
  }
  function isDirty() {
    for (const group of fields.values()) if (changed(group)) return true;
    return false;
  }
  function notify(affected) {
    // A changed group proves dirtiness. Only a possible return to pristine
    // needs to inspect other controls, including unannounced native edits.
    const next = affected?.some(name => changed(fields.get(name))) || isDirty();
    if (dirty !== next) {
      dirty = next;
      emit(form, 'dirtychange', { dirty });
    }
  }
  function sync(options) {
    for (const adapter of adapters.values()) adapter.sync?.(options);
  }
  function observe(accept = false) {
    for (const [name, adapter] of adapters) {
      if (accept || !accepted.has(name)) accepted.set(name, adapter.getBaseline ? adapter.getBaseline() : adapter.getValue());
    }
    for (const group of fields.values()) {
      for (const node of group) {
        const value = raw(node);
        observed.set(node, value);
        if (accept || !baseline.has(node)) baseline.set(node, value);
      }
    }
  }
  function invalidate(names) {
    revision++;
    if (submission) {
      submission.abort();
      checks.cancel();
    } else checks.cancel(names);
  }
  function refreshFields() {
    invalidate();
    conditional.reset();
    const next = discover(form);
    for (const [name, group] of fields) {
      if (!same(group, next.get(name))) {
        pendingLoads.delete(name);
        touched.delete(name);
        view.clear([name]);
      }
    }
    fields.clear();
    observed.clear();
    for (const [name, group] of next) fields.set(name, group);
    conditional.update();
    sync();
    observe();
    for (const node of baseline.keys()) if (!observed.has(node)) baseline.delete(node);
    notify();
  }
  function edit(names, trigger) {
    for (const name of names) pendingLoads.delete(name);
    const conditionalNames = conditional.update();
    if (conditionalNames.length || trigger === 'api') sync();
    const affected = [...new Set([...names, ...conditionalNames])];
    invalidate(affected);
    view.clear(affected);
    for (const name of affected) {
      for (const node of fields.get(name)) observed.set(node, raw(node));
    }
    const current = revision;
    notify(affected);
    if (current === revision && live()) checks.interaction(affected, trigger);
  }
  // An unrelated edit must not supersede a lazy path. A newer write to the
  // same field, record replacement or teardown retires its token.
  function pendingValue(name, result, commit) {
    const token = {};
    pendingLoads.set(name, token);
    return Promise.resolve(result).then(ok => {
      if (live() && pendingLoads.get(name) === token) commit(ok);
    }).finally(() => {
      if (pendingLoads.get(name) === token) pendingLoads.delete(name);
    });
  }
  function replace(record, reset = false) {
    clearTimeout(resetTimer);
    invalidate();
    view.clear();
    touched.clear();
    submitted = false;
    pendingLoads.clear();
    const loading = [];
    for (const [name, group] of fields) {
      const adapter = adapters.get(name);
      if (adapter && !adapter.range) {
        const value = reset ? accepted.get(name) : Object.hasOwn(record, name) ? record[name] : null;
        const result = adapter.setValue(value);
        if (result === false) adapter.clear();
        if (result?.then) {
          loading.push(pendingValue(name, result, ok => {
            if (!ok) return;
            accepted.set(name, adapter.getValue());
            for (const node of group) {
              const current = raw(node);
              baseline.set(node, current);
              observed.set(node, current);
            }
            conditional.update();
            sync();
            notify();
          }));
        }
      } else if (reset) {
        for (const node of group) assign(node, baseline.get(node));
      } else populate(group, Object.hasOwn(record, name) ? record[name] : null);
    }
    conditional.update();
    sync();
    observe(true);
    notify();
    if (reset && live()) emit(form, 'formreset');
    if (loading.length) return Promise.all(loading);
  }
  function patch(record) {
    const names = [], loading = [];
    for (const name of Object.keys(record)) {
      if (!fields.has(name)) continue;
      const adapter = adapters.get(name);
      if (adapter && !adapter.range) {
        const result = adapter.setValue(record[name]);
        if (result?.then) {
          // Cancel old checks now, but evaluate dependents against the settled
          // value. A patch never changes the accepted record baseline.
          loading.push(pendingValue(name, result, () => edit([name], 'api')));
          invalidate([name]);
          view.clear([name]);
          continue;
        }
      } else populate(fields.get(name), record[name]);
      names.push(name);
    }
    if (names.length) edit(names, 'api');
    if (loading.length) return Promise.all(loading);
  }

  function interact(event) {
    const node = event.target;
    const name = node.name;
    if (node.form !== form || !fields.get(name)?.includes(node) || !live()) return;
    const type = event.type;
    // The picker replaces input.files before input/change. Upload accepts,
    // merges and writes the final list in its own target change listener.
    if (node.type === 'file' && adapters.get(name)?.element === node && (type === 'input' || type === 'change')) {
      if (event.currentTarget === document || same(observed.get(node), raw(node))) return;
      edit([name], 'file');
      return;
    }
    if (type === 'compositionstart') {
      composing.add(node);
      invalidate([name]);
      return;
    }
    if (type === 'compositionend') composing.delete(node);
    if (event.isComposing || composing.has(node)) return;
    if (type === 'blur') {
      touched.add(name);
      if (!submission) checks.interaction([name], type);
      return;
    }
    const trigger = type === 'compositionend' ? 'input' : type;
    if (fields.get(name).some(item => !same(observed.get(item), raw(item)))) edit([name], trigger);
    else if (type === 'change' && !submission) checks.interaction([name], type, false);
  }

  function setErrors(mapping = {}, message) {
    checks.cancel(Object.keys(mapping));
    view.set(mapping, message);
  }
  function validatedSnapshot() {
    try {
      return snapshot();
    } catch {
      view.set({}, messages.parse || 'Check the value format and precision.');
    }
  }
  async function validate(name) {
    const start = revision;
    const data = validatedSnapshot();
    if (!data || start !== revision || !live()) return false;
    const valid = await checks.validate(name === undefined ? [...fields.keys()] : [name], data, () => start === revision);
    // Field jobs already track their own cancellation and declared dependencies.
    return live() && valid && (name !== undefined || start === revision && view.valid());
  }

  const native = HTMLFormElement.prototype;
  const skip = form.hasAttribute('novalidate');
  const callback = config.onSubmit;
  const restore = remember(form, 'novalidate');
  let replay = false;
  let replayEvent;
  let result;
  let resetEvent;
  let resetTimer;
  function resetListener(event) {
    clearTimeout(resetTimer);
    resetEvent = event;
    // A trusted click can run microtasks before the browser resets controls.
    resetTimer = setTimeout(() => {
      if (live() && !event.defaultPrevented && resetEvent === event) replace(null, true);
      resetEvent = null;
    });
  }
  function reset() {
    native.reset.call(form);
    clearTimeout(resetTimer);
    if (!resetEvent || resetEvent.defaultPrevented) return false;
    resetEvent = null;
    replace(null, true);
    return true;
  }

  async function send(submitter, bypass) {
    const task = new AbortController();
    const undo = [remember(form, 'aria-busy')];
    submission = task;
    submitted = false;
    form.setAttribute('aria-busy', 'true');
    const current = () => submission === task && live();
    function finish() {
      if (submission !== task) return;
      submission = null;
      undo.forEach(restore => restore());
    }
    const stopped = new Promise(resolve => task.signal.addEventListener('abort', () => {
      finish();
      resolve(false);
    }, { once: true }));
    try {
      emit(form, 'submitstart');
      if (!current()) return false;
      if (bypass) { checks.cancel(); view.clear(); }
      else view.clear([]);
      const data = validatedSnapshot();
      if (!data || !current()) return false;
      // Direct DOM edits may happen without input or change events.
      const sent = Array.from(observed.keys(), node => [node, raw(node)]);
      const unchanged = () => sent.every(([node, value]) => node.form === form && same(raw(node), value));
      const formData = callback ? new FormData(form, submitter ?? undefined) : null;
      if (!current()) return false;
      const items = controls(form);
      for (const button of items) {
        if (button.type !== 'submit' || !enabled(button)) continue;
        undo.push(remember(button, 'disabled'));
        button.disabled = true;
      }
      if (!bypass) {
        const valid = await checks.validate([...fields.keys()], data, current);
        if (!current()) return false;
        const other = items.find(node => !node.name && node.willValidate && !node.validity.valid);
        if (other) {
          other.reportValidity();
          return false;
        }
        if (!valid || !view.valid()) return false;
      }
      if (!unchanged()) return false;
      if (!callback) {
        finish();
        replayEvent = null;
        replay = true;
        try {
          native.requestSubmit.call(form, submitter ?? undefined);
        } finally {
          replay = false;
        }
        return Boolean(replayEvent && !replayEvent.defaultPrevented);
      }
      const context = {
        form, submitter, formData, signal: task.signal,
        setErrors(mapping, message) { if (current() && unchanged()) setErrors(mapping, message); }
      };
      const saved = await Promise.race([callback(data, context), stopped]);
      if (!current() || !unchanged() || saved === false || !view.valid()) return false;
      observe(true);
      submitted = true;
      notify();
      return true;
    } catch {
      if (current() && view.valid()) view.set({}, messages.submit || 'Submission failed. Please retry.');
      return false;
    } finally {
      if (submission === task) {
        finish();
        if (live()) {
          if (!submitted) view.report(true);
          if (live() && !submission) emit(form, submitted ? 'submitsuccess' : 'submiterror');
        }
      }
    }
  }

  function submitListener(event) {
    if (replay) { replayEvent = event; return; }
    if (event.defaultPrevented || event.target !== form) return;
    const bypass = (callback ? skip : form.hasAttribute('novalidate')) || event.submitter?.formNoValidate;
    if (!callback && (bypass || (!adapters.size && !Object.keys(config.rules ?? {}).length))) {
      result = Promise.resolve().then(() => !event.defaultPrevented);
      return;
    }
    event.preventDefault();
    if (!callback) event.stopImmediatePropagation();
    if (submission || !emit(form, 'beforesubmit') || !live()) return;
    result = send(event.submitter, bypass);
  }
  function submit(submitter) {
    if (!live() || submission) return Promise.resolve(false);
    result = null;
    native.requestSubmit.call(form, submitter);
    return result ?? Promise.resolve(false);
  }

  try {
    refreshFields();
    for (const adapter of adapters.values()) {
      adapter.own?.();
      if (adapter.element.type === 'file') adapter.element.addEventListener('change', interact, { signal });
    }
  } catch (error) {
    conditional.reset();
    throw error;
  }
  if (callback) form.setAttribute('novalidate', '');
  for (const type of ['input', 'change', 'blur', 'compositionstart', 'compositionend']) {
    document.addEventListener(type, interact, { capture: true, signal });
  }
  form.addEventListener('reset', resetListener, { signal });
  form.addEventListener('submit', submitListener, { capture: true, signal });

  return {
    getValue, getValues: () => values(), getChangedValues: () => values(true),
    getFormData: submitter => new FormData(form, submitter),
    setValue: (name, value) => patch({ [name]: value }), setValues: patch,
    load: record => replace(record), reset, clear: () => replace({}),
    accept() {
      pendingLoads.clear();
      invalidate();
      conditional.update();
      sync({ cancelPending: true });
      observe(true);
      notify();
    },
    isDirty, isSubmitting: () => Boolean(submission), isValidating: checks.pending,
    getState() {
      const invalid = !view.valid() || controls(form).some(node => nativeError(node, messages));
      const modified = isDirty();
      return Object.freeze({
        pristine: !modified, dirty: modified, touched: touched.size > 0,
        valid: !invalid, invalid, validating: checks.pending(), submitting: Boolean(submission), submitted
      });
    },
    validate: () => validate(), validateField: name => validate(name),
    getErrors: () => Object.fromEntries(view.errors), getFormErrors: view.general,
    setErrors, clearErrors: name => view.clear(name === undefined ? undefined : [name]),
    submit, cancelSubmit() { if (submission) invalidate(); }, refreshFields,
    destroy() {
      clearTimeout(resetTimer);
      invalidate();
      conditional.reset();
      view.clear();
      if (callback) restore();
      for (const adapter of adapters.values()) adapter.destroy();
      adapters.clear();
      pendingLoads.clear();
      accepted.clear();
      baseline.clear();
      observed.clear();
      fields.clear();
      touched.clear();
    }
  };
}

export const createForm = handle('form', setup);
