import { createSelect, createAutoComplete } from '../../../dist/netbaui-selection.min.js';
import { farms, tags, searchFarms, resolveFarms } from '../data.js';

const group = createSelect('#group', { searchable: true, clearable: true });
const fail = document.querySelector('#fail');
const remote = createSelect('#remote', {
  value: 'farm-10', pageSize: 4, resolveValues: resolveFarms, clearable: true,
  dataSource(query, context) {
    if (fail.checked) { fail.checked = false; throw Error('Simulated error'); }
    return searchFarms(query, context);
  }
});
const multiple = createSelect('#tags', { searchable: true, clearable: true, maxSelections: 5, options: tags,
  value: ['Soil','Humidity','Temperature'] });
const place = createAutoComplete('#place', { options: farms, minLength: 1 });
document.querySelector('#restore').onclick = () => {
  for (const item of [group, remote, multiple, place]) item.reset();
};
