# Native forms

[简体中文](forms.zh-CN.md)

A pending field check survives edits to unrelated fields. Declare dependencies for rules that read other fields. Record replacement, reset and teardown invalidate old checks. Use `repeat.load(records)` for a complete set of repeated rows. It discovers fields once after preparing all rows.

The browser owns the controls, focus, autocomplete and submission format. Start with the [CSS controls](components.md). Enhance individual connected forms only when the application needs typed data, validation, baselines or callbacks.

```html
<link rel="stylesheet" href="./dist/netbaui.min.css">
<form id="farm" class="nb-form">
  <label class="nb-field">Name<input class="nb-input" name="name" required></label>
  <label class="nb-field">Area<input class="nb-input" name="area" type="number" min="0" step="0.01"></label>
  <button class="nb-button nb-button-primary">Save</button>
  <button type="reset" class="nb-button">Reset</button>
  <output></output>
</form>
<script type="module">
  import { createForm } from './dist/components/form.js';
  const farm = createForm('#farm', {
    summary: true,
    onSubmit(values) {
      document.querySelector('#farm output').textContent = 'Saved ' + values.name;
    }
  });
  farm.load({ name: 'Orchard', area: 0 });
</script>
```

Use `@netba/ui/form` with package resolution or copy `netbaui-form.min.js` alone alongside the stylesheet. Keep relative imports intact for modular builds. The generator and repeated groups have [separate entries](form-performance.md). Avoid mixing independent bundles on the same control. No automatic scanning or network client runs.

## Values and ownership

`getFormData(submitter?)` creates native `FormData`. It includes successful controls, repeated entries, actual files and the optional named submitter. Unchecked boxes disappear, numbers remain strings and an empty file control may contribute an empty file. Use `getAll` for repeated names. The browser can fire `formdata` during construction.

`getValues()` returns a fresh object with literal, own field names. `getValue(name)` returns one value or `undefined` for an unknown or entirely disabled group. Brackets, dots, `constructor` and `__proto__` are ordinary keys. Use `Object.hasOwn` when checking presence. Never merge untrusted keys into application prototypes.

| Native control | Typed value | Empty | Disabled |
| --- | --- | --- | --- |
| text, search, tel, password, email, url, textarea, hidden | string | `''` | omitted |
| number | finite JS number, including zero | `null` | omitted |
| date, time, datetime-local | browser string such as `2026-04-18`, `09:30` or `2026-04-18T09:30` | `''` | omitted |
| single checkbox or switch | boolean | `false` | omitted |
| multiple checkboxes with one name | checked string values in control order | `[]` | disabled members omitted |
| radio group | selected string | `null` | disabled members omitted |
| select | selected string | `''` | disabled control or option excluded |
| multiple select | strings in option order | `[]` | disabled control or options excluded |
| file | `File` | `null` | omitted |
| multiple file | `File[]` | `[]` | omitted |
| other repeated names | array in enabled DOM order | element-specific | disabled members omitted |
| buttons, unnamed controls | absent | absent | omitted |

Discovery follows `form.elements`, including external controls with `form="farm"`. Native `:disabled` respects the first legend of a disabled fieldset. Read-only controls remain in both outputs. Use homogeneous repeated groups. Membership includes disabled controls when deciding between a single checkbox and a group. Full positional arrays still address every slot, including disabled controls. When a nonempty shorter array has exactly one value per enabled control, `setValues` and `load` apply it to the enabled slots in document order. Other lengths keep positional behavior. This lets an unchanged form consume `getValues()` without moving values into disabled controls.

```html
<form id="plots">
  <input name="plot" value="archived" disabled>
  <input name="plot" value="north">
  <input name="plot" value="south">
</form>
<script type="module">
  import { createForm } from './dist/components/form.js';
  const form = createForm('#plots');
  form.setValues(form.getValues()); // Keeps archived, north and south in place.
  form.setValue('plot', ['east', 'west']); // Updates the two active fields.
  form.setValue('plot', ['history', 'north', 'south']); // Addresses all three.
  form.destroy();
</script>
```

If the checked radio is disabled while another radio in the group is enabled, the typed value is `null`. An entirely disabled group is omitted. Passing the exact record returned by this form back to `setValues` or `load` preserves the excluded selection while the original node still belongs to that group and remains disabled. This association is private to the form and record. A copied or serialized record loses it. Use `setValue('choice', null)`, a fresh `{ choice: null }` or `clear()` for an explicit clear.

Checkbox groups and multiple selects consume each supplied value once, preferring already selected, enabled matches when values repeat. A patch preserves unmentioned disabled choices. A replacement or explicit `null` can clear them. A single select with an excluded placeholder keeps it on an empty-string patch so it stays out of native `FormData`. Use a full record for replacement and refresh the form after changing its field structure.

Identifiers stay strings. No time zone conversion occurs. Numbers use browser conversion with ordinary floating point rounding. Magnitudes above `Number.MAX_SAFE_INTEGER` raise `RangeError` during extraction. Keep long identifiers and exact decimals in text inputs, ideally with `inputmode="decimal"` for decimals. For a number input whose sanitized value must remain a string, use `parse: { area: (raw, control) => raw }`. The synchronous parser receives the raw input before numeric conversion. It also works for text, textarea and single boolean controls. Choice groups, selects and files keep native mappings. A conversion failure blocks validation and callback submission with a form message. Conditions see `null` for a failed conversion.

## Population and state

| Method | Effect |
| --- | --- |
| `setValue(name, value)` | Patch one known name. Keep the baseline. |
| `setValues(patch)` | Patch supplied own keys, preserving other values and the baseline. |
| `load(record)` | Replace all fields, including disabled and read-only fields. Clear missing names and file selections, errors and touched state. Cancel obsolete work and start clean. |
| `reset()` | Run the cancelable native reset and restore the current baseline synchronously. Return false on cancellation. |
| `clear()` | Equivalent to `load({})`. Start an empty clean record. |
| `accept()` | Cancel pending work, including lazy cascader paths, and accept the current committed values. Await a pending write first to include its result. |
| `isDirty()`, `getChangedValues()` | Compare controls with their baseline and return a boolean or just changed names using typed extraction. |
| `getState()` | Frozen snapshot of `pristine`, `dirty`, `touched`, `valid`, `invalid`, `validating`, `submitting` and `submitted` flags. |
| `isSubmitting()`, `isValidating()` | Report active submission and pending field checks independently. |

For a lazy cascader, use `await form.setValue('path', ['site', 'plot'])` or `await form.setValues({ path, note })`. Synchronous fields update immediately. If a setter starts asynchronous work, it returns a promise that settles after the field updates, conditions and dirty tracking. Dependent checks run against the resolved value. Await `form.validate()` separately for a validation result. A newer edit to the same field, record replacement, reset or destruction supersedes pending updates. Use `await form.load(record)` to establish a clean baseline.

Pass booleans for single boxes, a string for radios, arrays of strings for checkbox groups and multiple selects, positional arrays for repeated text controls. Null clears choices. Inputs follow browser sanitization. File paths cannot populate a picker. A reset cannot reconstruct an earlier file selection, so reselect files when needed. Native reset buttons and `HTMLFormElement.prototype.reset.call(element)` restore the enhanced baseline on the next task after the browser default action. Listen for `nb:formreset` when sequencing work.

The initial baseline uses live values at initialization. Dirty comparisons include disabled values, exact raw text, checked states, selected values in DOM order and file identity. Returning to the original value clears dirty state. A disabled changed field can affect dirty state while being omitted from typed output. Blur marks a field touched. Validity reflects current native constraints and known errors. Use `await form.validate()` to run custom checks. Submitted records the last successful callback, until another attempt, reset or load. Later edits can be dirty and previously submitted.

## Validation

`validate()` and `validateField(name)` return promises of booleans. Supply a single rule or ordered array per exact name. For example, enhance a form containing named date inputs and a code field.

```js
import { createForm } from '@netba/ui/form';

const booking = createForm('#booking', {
  messages: { valueMissing: 'Choose a date.', validation: 'Check unavailable. Retry.' },
  rules: {
    end: {
      dependencies: ['start'],
      validate: (end, values) => !end || !values.start || end >= values.start || 'End precedes start.'
    },
    code: [
      { required: true, minLength: 2, maxLength: 8, pattern: /^[A-Z]+$/, message: 'Use 2–8 capital letters.' },
      { trigger: 'input', debounce: 200, async validate(value, values, { signal }) {
        const reserved = await Promise.resolve(['TEST']);
        return signal.aborted || !reserved.includes(value) || 'Code reserved.';
      } }
    ]
  }
});
```

- Native `ValidityState` takes precedence, including application `setCustomValidity` messages. Length limits also run for programmatic values. Use `messages` keys `valueMissing`, `typeMismatch`, `patternMismatch`, `tooShort`, `tooLong`, `rangeUnderflow`, `rangeOverflow`, `stepMismatch` and `badInput`. Additional keys are `invalid`, `validation`, `parse`, `summary` and `submit`.
- Named controls eligible for browser validation participate. Hidden inputs, disabled controls and read-only fields skip rules. Unnamed controls still participate in native submission constraints. Put names on controls that need field errors.
- The first failing rule wins. `required` rejects empty strings, empty arrays, null and false. Zero is present. Optional empty values skip built-in bounds and patterns. Use `min` and `max` for numeric bounds. Custom functions run even on optional blanks. Return `true` or a non-empty message, directly or in a promise. Unexpected results, throws and rejections fail with `messages.validation`.
- Interaction rules default to `blur`. Use `trigger` with `input`, `change`, `blur`, `submit` or an array. Explicit validation and validated submissions run every rule. Patches emit no synthetic native events. They recheck direct dependents, as do user edits. A single pass shares a frozen typed snapshot, visits each direct dependent once and never recursively follows cycles.
- Set `debounce` in milliseconds on the form or rule for input and dependency checks. IME composition defers input checks. A newer check supersedes the previous one for the same field. Pass the supplied `signal` to application requests. Obsolete promises lose permission to write errors even if the provider ignores cancellation. Submissions recheck current data without debounce.

## Errors and submission

`setErrors({ name: 'Already used' }, 'Review this record')` maps field errors and an optional form message. Unknown names go into the summary. Read copies with `getErrors()` and `getFormErrors()`. `clearErrors()` clears all feedback. `clearErrors(name)` removes a field error and dismisses the summary. Editing clears the relevant field and general messages while other server errors continue to block validated submissions. Set `summary: true` to include field messages at the top on failure. A failed enhanced submit focuses the first available invalid control or the summary.

Without `onSubmit`, native navigation, validation and submitter overrides apply. If custom rules require asynchronous checks, the controller intercepts the initial valid event and replays `requestSubmit` with the original submitter after success. Native `novalidate` or `formnovalidate` skips validation. Use `submit(button?)` for programmatic submission. The returned promise indicates an accepted native submit event or successful callback. It cannot establish that a navigation or server mutation completed. Direct native `form.submit()` bypasses submit events.

With `onSubmit(values, context)` the controller temporarily sets `novalidate` on that form to present a single validation UI. The submission lock starts before validation, including when pressing Enter. The controller takes typed and native snapshots before disabling enabled submit buttons. `context` contains `form`, `submitter`, `formData`, `signal` and `setErrors`. Use the guarded setter after awaiting a remote response.

```js
async function onSubmit(values, { setErrors, signal }) {
  const taken = await Promise.resolve(values.name === 'Reserved');
  if (signal.aborted) return false;
  if (taken) setErrors({ name: 'Choose another name.' });
}
```

A clean resolution accepts unchanged submitted values as the baseline. Before accepting an asynchronous result the form rechecks field membership, order, names, types, disabled states, selected option eligibility and values. This catches direct DOM changes that emitted no event. A stale result cannot accept the new record or apply callback errors to it. An obsolete validation, rejection or callback failure releases busy state and button locks silently, without focusing fields or emitting a terminal submit event. Returning false, mapped errors or rejection preserves input. Rejection shows a generic retry message. Edits, record changes, destruction or `cancelSubmit()` invalidate pending work and release busy state and button locks. Aborting a client request cannot guarantee server rollback. Applications own notifications, dialog closure, retries and authoritative server validation, authorization and business constraints. Treat snapshots as sensitive. The library performs no persistence, logging or request transport.

### Events

All events below target the form, bubble and have empty detail except `nb:dirtychange` with `{ dirty }`. Only `nb:beforesubmit` is cancelable. No values travel in these events.

1. Edits and API changes emit `nb:dirtychange` only on transition. A successful reset then emits `nb:formreset`.
2. Intercepted submits emit `nb:beforesubmit` and, unless prevented, `nb:submitstart` before checks.
3. A successful callback accepts the baseline, emits any dirty transition and finally `nb:submitsuccess`. Validation or callback failure emits `nb:submiterror` after restoration. Cancellation invalidates callbacks silently. Native delivery uses the browser submit event.

## Conditions and dynamic fields

Use `conditions: { interval: { visible: v => v.auto, required: v => v.auto } }`. Predicates for `visible`, `disabled`, `readOnly` and `required` run once against pre-change typed values at initialization, on changes, refresh, reset and load. Drive them with independent fields. A hidden field retains its value, becomes disabled and leaves validation and both outputs. Use a dedicated `.nb-field` wrapper per conditional field. A real `input[type=hidden]` remains serializable. Destruction restores original states.

After adding, renaming or removing controls, call `refreshFields()`. Removed controls lose errors, pending checks and baseline entries. New controls start clean. Structural changes alone do not mark the form dirty. Track added or removed rows separately if required. Use native events or setters to notify the controller of value changes.

```js
import { createForm } from '@netba/ui/form';
import { createRepeat } from '@netba/ui/repeat';

// Start with <form id="team"><div id="contacts"></div></form>.
const team = createForm('#team');
const contacts = createRepeat('#contacts', {
  form: team, legend: 'Contact',
  fields: [{ name: 'email', type: 'email', label: 'Email', required: true }]
});
const ids = contacts.load([{ email: 'one@example.invalid' }, {}]);
contacts.remove(ids[0]);
const id = contacts.add({ email: 'two@example.invalid' });
const records = contacts.getValues();
```

`add(record?)` returns a stable fieldset ID. `remove(id)` preserves sibling identities. `clear()` removes every group and `load(records)` replaces them, returning new IDs. Each name combines a unique ID, a dot and a local key. `getValues()` returns records in DOM insertion order. Repeated groups use native constraints and flat field definitions. Load groups separately from parent records. Destroy the repeated controller before the parent.

Use boolean `required`, `disabled` and `readOnly`. Repeat does not install DataForm parsers, custom rules or condition callbacks. Use `type: 'number'` for numeric values, or convert text after reading the rows. See [RepeatField](typescript.md#repeated-fields) for compile-time checking.

## Optional generation

```js
import { createDataForm } from '@netba/ui/data-form';

const editor = createDataForm('#editor', {
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'area', label: 'Area', type: 'number', min: 0, step: 0.01 },
    { name: 'status', label: 'Status', type: 'select', options: [{ label: 'Active', value: 'active' }] }
  ],
  submitLabel: 'Save',
  onSubmit() { document.querySelector('output').textContent = 'Saved'; }
});
```

Use a connected `<div id="editor"></div><output></output>` or an unenhanced form. The generator appends real controls, returns the same form methods and removes its own nodes on destruction. Each field accepts `name`, `label`, input `type`, `textarea` or `select`, `placeholder`, `help`, `defaultValue`, `required`, `disabled`, `readOnly`, `min`, `max`, `step`, `minLength`, `maxLength`, `pattern`, `multiple`, `autocomplete`, `options`, `rules`, `parse` and the condition callbacks. Supply a detached native input, textarea or select through `render` or a function `render({ name })` returning one. Provide fresh nodes with unique IDs. Text uses safe DOM methods. The [generator example](../examples/form-system/generator/index.html) shows a color picker and inspectable markup.

## Integration and cleanup

The [station directory](../examples/form-system/crud/demo.js) loads a selected row into a drawer, opens a clean dialog for creation and maps duplicate names to fields. After success it calls `table.refresh()` for updates or `setData(rows)` for insertion. It uses Confirm before discarding edits and deleting records. The [farm editor](../examples/form-system/agri/demo.js) demonstrates conditional irrigation, record switching and asynchronous checks.

Repeated initialization returns the original handle with its initial configuration. Call `destroy()` even when detaching the form. It aborts delegated listeners and pending work, removes generated feedback and releases baseline references. Repeated destruction is safe. Initialize again for new configuration. Application listeners, application requests that ignore signals and the lifetime of detached markup remain application responsibilities.

## Optional advanced controls

Register already initialized adapters through `controls`, keyed by native field name. For example, pass `controls: { site: createSelect('#site', { searchable: true }) }` to `createForm`. The form owns the registered lifetime, validation target and record baseline. Await `form.load(record)` for lazy cascader paths. Keep start and end date names separate. Files stay local in the typed record. Apply the upload blocking policy and read successful adapter results explicitly. See [advanced input integration](advanced-inputs.md#form-ownership-events-and-cleanup).
