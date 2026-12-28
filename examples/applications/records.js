import { text, el } from './shell.js';

const seed = (names, groups, count = names.length) => Array.from({ length: count }, (_, i) => ({
  id: i + 1, name: names[i % names.length] + (i >= names.length ? ' ' + (1 + Math.floor(i / names.length)) : ''),
  group: groups[i % groups.length], active: i % 7 !== 2
}));
export const records = {
  farms: JSON.parse(sessionStorage.getItem('example.farms') || 'null') ??
    seed(['云溪农场', '松岭果园', '桥南合作社', '白鹭水稻基地', '青田茶园', '石桥农场', '清河试验田', '东湖农场', '竹溪农场', '南山果园', '绿谷基地', '林间苗圃'],
      ['安吉县', '德清县', '余杭区', '临安区']).map((row, i) => ({ ...row, area: 18 + i * 7 })),
  plots: seed(['东区温室', '南坡茶田', '水稻试验区', '沿河梯田'], ['草莓', '白茶', '水稻', '油菜'], 32),
  devices: seed(['土壤探针', '气象站', '灌溉阀', '流量计', '水位计'], ['东区温室', '南坡茶田', '水稻试验区', '沿河梯田'], 48),
  members: seed(['林清', '刘洋', '方越', '许文', '程雨', '陈晓'], ['田间巡检', '农技管理', '设备维护']),
  users: seed(['Jamie Reed', 'Evan Stone', 'Sara Miller', 'Morgan Lin', 'Sam Park', 'Sofia Costa', 'Luis Mason', 'Maya Chen', 'Elena Stone', 'Alex King', 'Drew Lane', 'Amir Hall'], ['Product', 'Operations', 'Finance']),
  roles: seed(['Analyst', 'Publisher', 'Viewer', 'Editor'], ['Reports', 'Content', 'Directory', 'Records']),
  apps: seed(['Field notes', 'Inventory', 'Reports', 'Site monitor', 'Studio', 'Projects'], ['Product', 'Operations', 'Finance'])
};
export const state = active => text(active ? '正常' : '暂停', active ? 'Active' : 'Paused');
export function badge(active) {
  return el('span', 'nb-badge nb-badge-dot nb-badge-' + (active ? 'success' : 'warning'), state(active));
}
