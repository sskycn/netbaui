import { create, element, remember } from '../core/dom.js';
import { button, notify } from './control.js';
import { panel } from './panel.js';
import { localToday, parseDay, permitted, shift, shortcut, validRange } from './dates.js';

export function picker(start, config, signal, range = false) {
  const end = range ? element(config.end, 'input[type=date]') : null;
  const inputs = end ? [start, end] : [start];
  if (range && (start === end || start.form !== end.form)) throw new TypeError('Expected two dates on the same form');
  config.min ??= start.min;
  config.max ??= end?.max || start.max;
  const today = () => config.today ?? localToday();
  if (!parseDay(today()) || config.min && !parseDay(config.min) || config.max && !parseDay(config.max) ||
    config.min && config.max && config.min > config.max) throw new RangeError('Invalid date bounds');
  const first = config.firstDay ?? 1;
  if (!Number.isInteger(first) || first < 0 || first > 6) throw new RangeError('Invalid first weekday');
  const format = style => new Intl.DateTimeFormat(config.locale, { ...style, timeZone: 'UTC', calendar: 'gregory' });
  const title = format({ year: 'numeric', month: 'long' });
  const weekday = format({ weekday: 'short' });
  const full = format({ dateStyle: 'full' });
  if ('value' in config && !valid(config.value)) throw new RangeError('Invalid initial date');
  const undo = inputs.map(input => remember(input, 'min','max','disabled'));
  for (const input of inputs) {
    if (config.min) input.min = config.min;
    if (config.max) input.max = config.max;
  }
  const root = create('div', range ? 'nb-date-range' : 'nb-date-picker');
  const popup = create('div','nb-popover nb-calendar');
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-label', range ? 'Choose date range' : 'Choose date');
  const trigger = button(config.label ?? 'Calendar', () => layer.active() ? layer.close() : open());
  trigger.setAttribute('aria-haspopup','dialog');
  const clear = button('Clear', () => commit(null));
  const heading = create('strong','');
  heading.setAttribute('aria-live','polite');
  const nav = create('div','nb-calendar-nav');
  const grid = create('div','nb-calendar-days');
  const foot = create('div','nb-flex');
  const status = create('p','nb-help');
  status.setAttribute('role','status');
  const confirm = button('Confirm', () => { if (validRange(draft, config)) commit(draft); });
  nav.append(button('«', () => move(0,-12), 'Previous year'), button('‹', () => move(0,-1), 'Previous month'),
    heading, button('›', () => move(0,1), 'Next month'), button('»', () => move(0,12), 'Next year'));
  const labels = { today:'Today', yesterday:'Yesterday', last7Days:'Last 7 days', last30Days:'Last 30 days',
    thisMonth:'This month', lastMonth:'Last month' };
  for (const name of range ? config.shortcuts ?? ['today','last7Days','thisMonth'] : ['today']) {
    foot.append(button(labels[name], () => {
      if (!range) { if (permitted(today(), config)) commit(today()); return; }
      draft = shortcut(name, today());
      cursor = draft.start ?? cursor;
      draw();
    }));
  }
  if (range) foot.append(button('Cancel', () => layer.close()), confirm);
  popup.append(nav, grid, status, foot);
  root.append(trigger, popup);
  if (config.clearable !== false) root.append(clear);
  (end ?? start).after(root);
  let cursor, draft, initial, writing = false;
  const errors = new Map();
  const layer = panel(trigger, popup, signal, () => { draft = null; });
  const locked = () => inputs.some(input => input.matches(':disabled') || input.readOnly);
  function getValue() {
    if (range) return start.value || end.value ? { start: start.value || null, end: end.value || null } : null;
    return start.value || null;
  }
  function valid(value) {
    return value == null || (range ? validRange(value, config) : permitted(value, config));
  }
  function validate() {
    return valid(getValue()) || config.message || (range ? 'Choose a valid date range.' : 'Choose an available date.');
  }
  function sync() {
    trigger.disabled = clear.disabled = locked();
    if (layer.active()) layer.close('tab');
    for (const input of inputs) {
      const message = config.message || (range ? 'Choose a valid date range.' : 'Choose an available date.');
      if (!input.validity.customError || input.validationMessage === errors.get(input)) {
        const error = valid(getValue()) ? '' : message;
        input.setCustomValidity(error);
        errors.set(input, error);
      }
    }
  }
  function setValue(value) {
    if (!valid(value)) return false;
    start.value = (range ? value?.start : value) ?? '';
    if (end) end.value = value?.end ?? '';
    sync();
    return true;
  }
  function commit(value) {
    if (locked() || !valid(value)) return;
    const before = inputs.map(input => input.value);
    layer.close();
    setValue(value);
    writing = true;
    try { inputs.forEach((input, i) => { if (before[i] !== input.value) notify(input, signal); }); }
    finally { writing = false; }
  }
  function choose(day) {
    if (locked() || !permitted(day, config)) return;
    if (!range) return commit(day);
    if (!draft.start || draft.end) draft = { start: day, end: null };
    else draft.end = day;
    cursor = day;
    draw(true);
  }
  function draw(focusDay = false) {
    const month = cursor.slice(0, 8) + '01';
    const date = parseDay(month);
    heading.textContent = title.format(date);
    const offset = (date.getUTCDay() - first + 7) % 7;
    const currentDay = today();
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 7; i++) {
      fragment.append(create('small','nb-secondary', weekday.format(parseDay(shift('2023-01-01', first + i)))));
    }
    for (let i = 0; i < offset; i++) fragment.append(create('span',''));
    for (let i = 0; i < 31; i++) {
      const day = shift(month, i);
      if (!day || day.slice(0,7) !== cursor.slice(0,7)) break;
      const item = button(i + 1, () => choose(day), full.format(parseDay(day)));
      item.dataset.day = day;
      item.tabIndex = day === cursor ? 0 : -1;
      item.setAttribute('aria-disabled', String(!permitted(day, config)));
      item.setAttribute('aria-pressed', String(range ? day === draft.start || day === draft.end : day === start.value));
      if (range && day > draft.start && day < draft.end) item.dataset.inside = '';
      if (day === currentDay) item.setAttribute('aria-current','date');
      fragment.append(item);
    }
    grid.replaceChildren(fragment);
    if (range) {
      confirm.disabled = !validRange(draft, config);
      status.textContent = (draft.start || 'Start') + ' – ' + (draft.end || 'End') +
        (draft.end && confirm.disabled ? ' · Invalid range' : '');
    }
    if (focusDay) grid.querySelector('[tabindex="0"]')?.focus();
  }
  function move(days, months) {
    const next = shift(cursor, days, months);
    if (next) { cursor = next; draw(true); }
  }
  grid.onkeydown = event => {
    const offset = (parseDay(cursor).getUTCDay() - first + 7) % 7;
    const steps = { ArrowRight:1, ArrowLeft:-1, ArrowDown:7, ArrowUp:-7, Home:-offset, End:6-offset };
    if (Object.hasOwn(steps, event.key)) move(steps[event.key],0);
    else if (['PageUp','PageDown'].includes(event.key)) move(0, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
    else return;
    event.preventDefault();
  };
  function open() {
    if (locked()) return;
    if (config.enhanced === false && !range) { start.showPicker?.(); return; }
    if (!layer.open()) return;
    cursor = parseDay(start.value) ? start.value : today();
    if (config.min && cursor < config.min) cursor = config.min;
    if (config.max && cursor > config.max) cursor = config.max;
    draft = range ? getValue() ?? {} : {};
    draw(true);
  }
  for (const input of inputs) {
    input.addEventListener('input', () => { if (!writing) sync(); }, { signal });
    input.addEventListener('change', () => { if (!writing) sync(); }, { signal });
  }
  function destroy() {
    for (const input of inputs) {
      if (input.validity.customError && input.validationMessage === errors.get(input)) input.setCustomValidity('');
    }
    undo.forEach(fn => fn());
    root.remove();
  }
  const before = inputs.map(input => input.value);
  try {
    if ('value' in config) setValue(config.value);
    initial = getValue();
    sync();
  } catch (error) {
    destroy();
    inputs.forEach((input, i) => { input.value = before[i]; });
    throw error;
  }
  return {
    range, inputs, getValue, setValue, open, close: layer.close, sync, validate,
    clear: () => setValue(null), reset: () => setValue(initial),
    setDisabled(value) { inputs.forEach(input => { input.disabled = Boolean(value); }); sync(); },
    destroy
  };
}
