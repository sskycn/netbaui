import { remember } from '../core/dom.js';
import { validLocal } from './dates.js';
import { button, notify } from './control.js';

export function time(input, config, signal) {
  const restore = remember(input, 'min','max','step');
  if (config.seconds && !config.step) config.step = 1;
  for (const key of ['min','max','step']) if (config[key] != null) input[key] = config[key];
  const getValue = () => input.value || null;
  const setValue = value => {
    if (value == null) { input.value = ''; return true; }
    if (!validLocal(value, input.type)) return false;
    const probe = input.cloneNode();
    probe.readOnly = probe.disabled = false;
    probe.value = value;
    if (!probe.value || !probe.validity.valid) return false;
    input.value = value;
    return true;
  };
  if ('value' in config && !setValue(config.value)) { restore(); throw new RangeError('Invalid initial value'); }
  const initial = getValue();
  const clear = button('Clear', () => {
    if (input.value && !input.readOnly && !input.matches(':disabled')) { setValue(null); notify(input, signal); }
  });
  clear.classList.add('nb-time-picker');
  if (config.clearable !== false) input.after(clear);
  function sync() { clear.disabled = input.readOnly || input.matches(':disabled'); }
  sync();
  return { getValue, setValue, sync, reset: () => setValue(initial), clear: () => setValue(null),
    validate: () => input.validity.valid || input.validationMessage, destroy() { clear.remove(); restore(); } };
}
