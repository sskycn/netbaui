import { dialog } from '@netba/ui/components/dialog';
import { confirm } from '@netba/ui/components/confirm';
import { data, save } from './store.js';
import { editor, nameRule } from './editor.js';
import { feedback, node, signal } from './shell.js';

const add = document.getElementById('add');
const list = document.getElementById('members');
const panel = document.getElementById('member');
const modal = dialog.init(panel);
const form = panel.querySelector('form');
let current;
const entry = editor(form, {
  rules: { name: nameRule },
  onSubmit(values, context) {
    const item = { id: current?.id || String(Date.now()), name: values.name.trim(), role: values.role };
    const members = current ? data.members.map(member => member.id === current.id ? item : member) : [...data.members, item];
    return save({ members }, context);
  }
});
signal.addEventListener('abort', modal.destroy);

function open(trigger, member) {
  current = member;
  document.getElementById('member-title').textContent = member ? '编辑成员' : '添加成员';
  entry.load(member || { name: '', role: '观察员' });
  modal.open(trigger);
}

function render() {
  list.replaceChildren();
  for (const member of data.members) {
    const li = node('li');
    const label = node('div', 'person');
    label.append(node('span', 'avatar', Array.from(member.name)[0]), node('strong', '', member.name));
    const actions = node('div', 'nb-actions');
    actions.append(node('span', 'nb-secondary nb-small', member.role));
    if (member.id === 'owner') {
      const profile = node('a', 'nb-button nb-button-sm', '个人资料');
      profile.href = 'profile.html';
      actions.append(profile);
    } else {
      for (const [action, text] of [['edit', '编辑'], ['remove', '移除']]) {
        const button = node('button', 'nb-button nb-button-sm', text);
        button.dataset.action = action;
        button.setAttribute('aria-label', text + ' ' + member.name);
        actions.append(button);
      }
    }
    li.dataset.id = member.id;
    li.append(label, actions);
    list.append(li);
  }
}

form.addEventListener('nb:submitsuccess', () => {
  modal.close();
  render();
  feedback(current ? '成员信息已更新。' : '已添加成员。');
  add.focus();
}, { signal });
add.addEventListener('click', () => open(add), { signal });
list.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const member = data.members.find(item => item.id === button.closest('li').dataset.id);
  if (!member || member.id === 'owner') return;
  if (button.dataset.action === 'edit') return open(button, member);
  const accepted = await confirm({
    title: '移除成员？', message: '将“' + member.name + '”从本地团队中移除。',
    confirmText: '移除', cancelText: '取消', variant: 'danger', trigger: button
  });
  if (accepted && save({ members: data.members.filter(item => item.id !== member.id) })) {
    render();
    feedback('已移除成员。');
    add.focus();
  }
}, { signal });
add.hidden = false;
render();
