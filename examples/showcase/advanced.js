import { createSelect } from '../../dist/components/select.js';
import { createDatePicker } from '../../dist/components/date-picker.js';
import { createTree } from '../../dist/components/tree.js';

createSelect('#advanced-select', { searchable: true, clearable: true });
createDatePicker('#advanced-date');
createTree('#advanced-tree', { label: 'Example resources', checkable: true, expanded: ['stations'],
  nodes: [{ id: 'stations', label: 'Stations', children: [{ id: 'East' }, { id: 'West' }] }] });
