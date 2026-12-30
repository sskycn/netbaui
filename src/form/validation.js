import { remember } from '../core/dom.js';
import { enabled } from './fields.js';

export function nativeError(node, messages) {
  if (!node.willValidate) return '';
  const state = node.validity;
  if (state.customError) return node.validationMessage;
  if (!state.valid) {
    for (const key of ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooShort', 'tooLong',
      'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput']) {
      if (state[key]) return messages[key] || node.validationMessage;
    }
    return node.validationMessage;
  }
  // Browsers may skip length constraints for programmatically populated strings.
  if (node.value && node.minLength > node.value.length) return messages.tooShort || 'Value is too short.';
  if (node.maxLength >= 0 && node.value.length > node.maxLength) return messages.tooLong || 'Value is too long.';
  return '';
}

function failed(rule, value) {
  const empty = value == null || value === '' || (Array.isArray(value) && !value.length);
  if (rule.required && (empty || value === false)) return true;
  if (empty) return false;
  if (value.length < rule.minLength || value.length > rule.maxLength) return true;
  if (rule.min != null && !(Number(value) >= rule.min)) return true;
  if (rule.max != null && !(Number(value) <= rule.max)) return true;
  return rule.pattern != null && !new RegExp(rule.pattern).test(value);
}

export function validation(fields, config, view, snapshot, live) {
  const input = config.rules;
  const rules = new Map(Object.entries(input ?? {}).map(([name, list]) => [name, [list].flat()]));
  const messages = config.messages ?? {};
  const jobs = new Map();
  const dependents = new Map();
  for (const [name, list] of rules) {
    for (const rule of list) {
      for (const source of rule.dependencies ?? []) {
        if (!dependents.has(source)) dependents.set(source, new Set());
        dependents.get(source).add(name);
      }
    }
  }

  function cancel(names = [...jobs.keys()]) {
    for (const name of names) jobs.get(name)?.abort();
  }

  function matches(rule, trigger) {
    // An upload commits both native events together, including rules listening to both.
    const types = [rule.trigger ?? 'blur'].flat();
    return [trigger].flat().some(type => types.includes(type));
  }
  async function check(name, trigger, values, fresh = live) {
    const selected = (rules.get(name) ?? []).filter(rule =>
      trigger === 'submit' || trigger === 'dependency' || matches(rule, trigger));
    if (!selected.length && trigger === 'blur' && jobs.has(name)) return false;
    cancel([name]);
    const group = fields.get(name)?.filter(node => enabled(node) && node.willValidate);
    if (!group?.length || view.server.has(name)) return !view.errors.has(name);
    for (const node of group) {
      const error = nativeError(node, messages);
      if (error) {
        view.show(name, error);
        return false;
      }
    }
    const adapter = config.controls && Object.hasOwn(config.controls, name) && config.controls[name];
    if (adapter?.validate) {
      const result = adapter.validate();
      if (!fresh()) return false;
      if (result !== true) {
        view.show(name, result);
        return false;
      }
    }
    if (input == null || !selected.length) {
      if (trigger === 'submit' || !rules.has(name)) view.show(name, '');
      return !view.errors.has(name);
    }

    const task = new AbortController();
    const { signal } = task;
    jobs.set(name, task);
    let timer;
    let restored = false;
    const undo = group.map(node => remember(node, 'aria-busy'));
    function finish() {
      if (restored) return;
      restored = true;
      clearTimeout(timer);
      jobs.delete(name);
      undo.forEach(restore => restore());
    }
    const stopped = new Promise(resolve => signal.addEventListener('abort', () => {
      finish();
      resolve(false);
    }, { once: true }));
    function busy() {
      group.forEach(node => node.setAttribute('aria-busy', 'true'));
    }
    const current = () => !signal.aborted && fresh() && group.every(node => node.isConnected);
    let error = '';
    try {
      const data = values();
      const value = data[name];
      for (const rule of selected) {
        if (failed(rule, value)) {
          error = rule.message || messages.invalid || 'Invalid value.';
          break;
        }
        if (!rule.validate) continue;
        const wait = rule.debounce ?? config.debounce;
        if (wait && (trigger === 'input' || trigger === 'dependency')) {
          busy();
          await Promise.race([new Promise(resolve => { timer = setTimeout(resolve, wait); }), stopped]);
          if (!current()) return false;
        }
        let result = rule.validate(value, data, { signal, name });
        if (result?.then) {
          if (!signal.aborted) busy();
          result = await Promise.race([result, stopped]);
        }
        if (!current()) return false;
        if (result !== true) {
          error = typeof result === 'string' && result.trim() ? result : messages.validation || 'Validation failed.';
          break;
        }
      }
    } catch {
      error = messages.validation || 'Validation failed.';
    } finally {
      finish();
    }
    if (!current()) return false;
    view.show(name, error);
    return !error;
  }

  function interaction(names, trigger, dependencies = true) {
    const targets = new Map();
    for (const name of names) {
      if (trigger !== 'api' && (trigger === 'blur' || rules.get(name)?.some(rule => matches(rule, trigger)))) {
        targets.set(name, trigger);
      }
      if (dependencies && trigger !== 'blur') {
        for (const target of dependents.get(name) ?? []) targets.set(target, 'dependency');
      }
    }
    let data;
    for (const [name, reason] of targets) check(name, reason, () => data ??= snapshot());
  }

  async function validate(names, values, current = live, fresh = live) {
    const data = () => values;
    const result = await Promise.all(names.map(name => current() && check(name, 'submit', data, fresh)));
    return result.every(Boolean);
  }
  return { cancel, validate, interaction, pending: () => jobs.size > 0 };
}
