import { createSelect } from '../../../dist/components/select.js';
import { createTree } from '../../../dist/components/tree.js';
import { createDateRangePicker } from '../../../dist/components/date-range-picker.js';
import { nodes } from '../data.js';

const options = names => names.map(label => ({ label, value: label }));
const member = createSelect('#member', { options: options(['River Chen','Mira Lee','Jo Hill']), value: 'River Chen', searchable: true });
const roles = createSelect('#roles', { options: options(['Viewer','Editor','Reviewer']), value: ['Viewer'] });
const org = createTree('#org', { nodes, label: 'Organization', expanded: ['east'], value: 'field' });
const permissions = createTree('#permissions', { label: 'Permissions', checkable: true, expanded: ['Reports'],
  nodes: [{ id: 'Reports', children: [{ id: 'Read' }, { id: 'Export' }, { id: 'Delete', disabled: true }] }] });
const range = createDateRangePicker('#start', { end: '#end', value: { start: '2026-01-01', end: '2026-12-31' } });
function summarize() {
  const dates = range.getValue();
  document.querySelector('output').textContent = [member.getValue(), roles.getValue().join(', ') || 'No roles',
    org.getValue(), permissions.getValues().join(', ') || 'No permissions', dates?.start, dates?.end].filter(Boolean).join(' · ');
}
document.addEventListener('change', summarize);
document.addEventListener('nb:selectionchange', summarize);
summarize();
