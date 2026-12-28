import { dialog, drawer, dropdown, tabs, confirm, loading, toast } from '../../dist/netbaui.min.js';

const body = document.querySelector('tbody');
const add = document.querySelector('#add');
const edit = document.querySelector('#edit');
let current;

function totals() {
  const rows = [...body.rows];
  document.querySelector('#count').textContent = rows.length;
  document.querySelector('#area').textContent = rows.reduce((sum, row) => sum + Number(row.cells[2].textContent), 0) + ' ha';
  document.querySelector('#varieties').textContent = new Set(rows.map(row => row.cells[1].textContent)).size;
}

function update(row, name, crop, area) {
  row.cells[0].textContent = name;
  row.cells[1].textContent = crop;
  row.cells[2].textContent = area;
  row.querySelector('button').setAttribute('aria-label', 'Actions for ' + name);
  totals();
}

function insert(name, crop, area) {
  const row = document.querySelector('#farm-row').content.firstElementChild.cloneNode(true);
  body.append(row);
  update(row, name, crop, area);
  const trigger = row.querySelector('button');
  const target = row.querySelector('.nb-dropdown');
  const menu = dropdown.init(trigger, { target, placement: 'bottom-end' });
  target.addEventListener('click', async event => {
    const [name, crop, area] = [...row.cells].map(cell => cell.textContent);
    if (event.target.value === 'edit') {
      current = row;
      const fields = edit.querySelector('form').elements;
      fields.farm.value = name;
      fields.crop.value = crop;
      fields.area.value = area;
      document.querySelector('#summary').textContent = name + ' · ' + area + ' ha of ' + crop.toLowerCase();
      tabs.init('#farm-tabs').select(0);
      drawer.init(edit).open(trigger);
    } else if (event.target.value === 'delete' && await confirm({
      trigger, title: 'Delete farm?', message: name + ' will leave this local directory.', confirmText: 'Delete', variant: 'danger'
    })) {
      menu.destroy();
      row.remove();
      if (row === current) current = null;
      totals();
      document.querySelector('[data-nb-target="#add"]').focus();
      toast.success(name + ' removed');
    }
  });
}

insert('Willow Creek', 'Barley', 128);
insert('Cedar Hill', 'Apples', 76);
insert('Meadow Bend', 'Wheat', 210);
insert('Orchard Ridge', 'Pears', 92);

for (const node of [add, edit]) {
  const form = node.querySelector('form');
  const instance = dialog.init(node);
  let revision = 0;
  node.addEventListener('nb:open', () => {
    revision++;
    if (node === add) form.reset();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const version = revision;
    const fields = form.elements;
    const values = [fields.farm.value.trim(), fields.crop.value, fields.area.value];
    const state = loading.show(event.submitter, { text: 'Saving…', overlay: true });
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
      if (!node.open || version !== revision) return;
      if (node === add) insert(...values);
      else update(current, ...values);
      instance.close();
      toast.success(node === add ? 'Farm added' : 'Farm updated');
    } finally {
      state.hide();
    }
  });
}
