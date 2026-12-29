// Only this demo owns these fictional records. Never store credentials here.
const key = 'netbaui.console.demo.v1';
export const types = { router: '网关', thermo: '温湿度传感器', meter: '仪表', chip: '控制器' };
export const codePattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const initial = {
  workspace: '云栖产业园', theme: 'system', density: 'normal', collapsed: false,
  members: [
    { id: 'owner', name: '林沐', role: '管理员' },
    { id: '2', name: '陈澈', role: '运维工程师' },
    { id: '3', name: '沈宁', role: '观察员' }
  ],
  devices: [
    ['17', '北区网关', 'GW-017', '北区机房', 'router', 'offline', '昨天 18:42'],
    ['42', '温湿度传感器', 'TH-042', '一号仓库', 'thermo', 'online', '刚刚'],
    ['8', '智能电表', 'EM-008', '配电室', 'meter', 'online', '1 分钟前'],
    ['23', '边缘控制器', 'EC-023', '二号车间', 'chip', 'online', '3 分钟前'],
    ['12', '南区网关', 'GW-012', '南区机房', 'router', 'online', '5 分钟前'],
    ['6', '水压监测仪', 'PT-006', '泵房', 'meter', 'offline', '昨天 14:06']
  ].map(([id, name, code, area, type, state, last]) => ({ id, name, code, area, type, state, last, acknowledged: false }))
};

function valid(data) {
  const text = (s, max) => typeof s === 'string' && s.trim() && s.length <= max;
  const records = rows => Array.isArray(rows) && rows.every(row => text(row?.id, 64)) &&
    new Set(rows.map(row => row.id)).size === rows.length;
  return text(data.workspace, 32) && ['system', 'light', 'dark'].includes(data.theme) &&
    ['normal', 'compact', 'comfortable'].includes(data.density) && typeof data.collapsed === 'boolean' &&
    records(data.members) && data.members[0]?.id === 'owner' &&
    data.members.every((m, i) => text(m.name, 20) && (i ? ['运维工程师', '观察员'].includes(m.role) : m.role === '管理员')) &&
    records(data.devices) && new Set(data.devices.map(d => d.code)).size === data.devices.length &&
    data.devices.every(d => text(d.name, 40) && text(d.area, 40) && text(d.code, 24) && codePattern.test(d.code) &&
      typeof d.type === 'string' && Object.hasOwn(types, d.type) && ['offline', 'online'].includes(d.state) &&
      text(d.last, 40) && typeof d.acknowledged === 'boolean');
}

export function problem(message) {
  const node = document.getElementById('problem');
  node.hidden = false;
  node.textContent = message;
}

let snapshot;
export let data = initial;
try {
  snapshot = localStorage.getItem(key);
  if (snapshot !== null) {
    const saved = JSON.parse(snapshot);
    if (!valid(saved)) throw new TypeError('Invalid console records');
    data = saved;
  }
} catch {
  snapshot = undefined;
  problem('本地数据不可用，正在展示初始数据。请检查浏览器存储权限，或在工作区设置中恢复示例数据。');
}

// Refuse to replace changes made in another tab while a form was open.
export function stale() {
  try { return snapshot !== undefined && localStorage.getItem(key) !== snapshot; }
  catch { return false; }
}

export function save(patch, context) {
  const next = { ...data, ...patch };
  const report = text => context ? context.setErrors({}, text) : problem(text);
  if (stale()) {
    report('数据已在其他页面更新，请刷新后重试。');
    return false;
  }
  try {
    if (snapshot === undefined || !valid(next)) throw new TypeError('Invalid storage state');
    const value = JSON.stringify(next);
    localStorage.setItem(key, value);
    snapshot = value;
    data = next;
    return true;
  } catch {
    report('未能保存，请检查浏览器存储，或在工作区设置中恢复示例数据。');
    return false;
  }
}

export function restore() {
  try {
    localStorage.removeItem(key);
    location.reload();
  } catch {
    problem('无法清除示例数据，请检查浏览器存储权限。');
  }
}

export function pending() {
  return data.devices.filter(row => row.state === 'offline' && !row.acknowledged);
}
