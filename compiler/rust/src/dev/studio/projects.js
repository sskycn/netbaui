const form = document.querySelector('form');
const status = document.querySelector('[role="status"]');
const list = document.querySelector('ul');
const token = document.querySelector('meta[name="studio-token"]').content;

function row([name, url]) {
  const li = document.createElement('li');
  const label = document.createElement('strong');
  label.textContent = name;
  li.append(label);
  if (url) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '进入编辑器';
    const bench = link.cloneNode();
    bench.href = url+'workbench';
    bench.textContent = '可视化工作台';
    li.append(bench,link);
  }
  const button = document.createElement('button');
  button.textContent = url ? '停止' : '启动';
  button.onclick = () => {
    if (!url || window.confirm('停止 '+name+' 的预览和编辑器？请先保存草稿。')) {
      update({action:url ? 'stop' : 'open',name});
    }
  };
  li.append(button);
  return li;
}

let busy = false;
async function update(command) {
  if (busy) return;
  busy = true;
  status.textContent = '正在处理…';
  try {
    const response = await fetch('/projects',{
      method:'POST', body:JSON.stringify(command),
      headers:{'Content-Type':'application/json','X-Netba-Studio':token}
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    const projects = Object.entries(data.projects);
    const items = projects.map(row);
    list.replaceChildren(...items);
    status.textContent = projects.length ? '共 '+projects.length+' 个项目' : '尚无项目，请先创建。';
    if (command.action === 'create') form.reset();
    const i = projects.findIndex(([name])=>name===command.name);
    items[i]?.querySelector('a,button').focus();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy = false;
  }
}
form.onsubmit = event => {
  event.preventDefault();
  update({action:'create',...Object.fromEntries(new FormData(form))});
};
document.getElementById('refresh').onclick = () => update({action:'list'});
update({action:'list'});
