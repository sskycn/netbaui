import { create, identify, remember } from '../core/dom.js';

// The named select remains the only successful control. A proxy presents its values.
export function selectShell(select, target, multiple, signal) {
  const restoreMultiple = remember(select, 'multiple');
  const restoreTab = remember(select, 'tabindex');
  const restoreHidden = remember(select, 'aria-hidden');
  const added = !select.classList.contains('nb-input-source');
  const hadClass = select.hasAttribute('class');
  const original = Array.from(select.childNodes);
  const label = Array.from(select.labels, node => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('select').forEach(child => child.remove());
    return copy.textContent.trim();
  }).join(' ');
  target.setAttribute('aria-label', select.getAttribute('aria-label') || label || select.name || 'Choose');
  for (const key of ['aria-labelledby','aria-describedby','aria-invalid']) {
    if (select.hasAttribute(key)) target.setAttribute(key, select.getAttribute(key));
  }
  target.setAttribute('aria-required', String(select.required));
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.classList.add('nb-input-source');
  select.multiple = multiple;
  let error, restoreFeedback;
  function clearFeedback() {
    if (!error) return;
    error.remove();
    restoreFeedback();
    error = null;
  }
  select.addEventListener('invalid', event => {
    event.preventDefault();
    if (!error) {
      error = create('span', 'nb-error');
      restoreFeedback = remember(target, 'aria-invalid', 'aria-describedby');
      target.setAttribute('aria-invalid', 'true');
      target.setAttribute('aria-describedby', [target.getAttribute('aria-describedby'), identify(error)].filter(Boolean).join(' '));
      select.after(error);
    }
    error.textContent = select.validationMessage;
    target.focus();
  }, { signal });
  select.addEventListener('focus', () => target.focus(), { signal });
  function write(items) {
    select.replaceChildren(...items.map(item => {
      const option = new Option(item.label, item.value, true, true);
      option.disabled = Boolean(item.disabled);
      return option;
    }));
    if (!items.length) select.selectedIndex = -1;
    if (select.validity.valid || select.matches(':disabled')) clearFeedback();
  }
  function destroy() {
    clearFeedback();
    const selected = new Set(Array.from(select.selectedOptions, item => item.value));
    if (select.multiple === multiple) restoreMultiple();
    if (select.tabIndex === -1) restoreTab();
    if (select.getAttribute('aria-hidden') === 'true') restoreHidden();
    if (added) select.classList.remove('nb-input-source');
    if (!hadClass && !select.classList.length) select.removeAttribute('class');
    select.replaceChildren(...original);
    select.selectedIndex = -1;
    for (const option of select.options) option.selected = selected.has(option.value);
  }
  return { write, destroy };
}
