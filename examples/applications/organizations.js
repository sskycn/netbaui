import { createMasterDetail } from '../../dist/components/master-detail.js';
import { createTree } from '../../dist/components/tree.js';
import { createDetailPage } from '../../dist/components/detail-page.js';
import { el, main, title } from './shell.js';
import { records } from './records.js';

main.classList.add('nb-page');
const split = el('div', 'nb-master-detail');
const master = el('div', 'nb-card nb-card-body');
const detail = el('div', 'nb-stack');
const content = el('div', '');
const back = el('button', 'nb-button', '← All teams');
const empty = el('p', 'nb-secondary', 'Choose a team to see its members.');
master.dataset.nbMaster = '';
back.dataset.nbBack = '';
content.dataset.nbRecord = '';
empty.dataset.nbEmpty = '';
detail.append(back, empty, content);
split.append(master, detail);
main.append(el('h1', 'nb-heading nb-heading-lg', title), split);
const teams = ['Product', 'Operations', 'Finance'];
const layout = createMasterDetail(split, { onBack: () => { tree.setValue(null); } });
const page = createDetailPage(content, { sections: [{ title: 'Directory', fields: [
  { label: 'Team', field: 'name' }, { label: 'People', field: 'count' },
  { label: 'Members', field: 'members', span: 2 }
] }] });
const tree = createTree(master, { label: 'Teams', nodes: teams.map(id => ({ id, label: id })),
  onChange(id) {
    const members = records.users.filter(row => row.group === id);
    page.setData({ name: id, count: members.length, members: members.map(row => row.name).join(' · ') });
    layout.select(id);
    if (back.getClientRects().length) back.focus();
  }
});
