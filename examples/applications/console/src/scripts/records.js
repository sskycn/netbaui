import { data } from './store.js';
import { node, pageTitle } from './shell.js';
import { id, url } from './query.js';

export function deviceLink(row, page) {
  const link = node('a', 'device-link');
  link.href = page ? url('device', { id: row.id, page }) : 'device.html?id=' + encodeURIComponent(row.id);
  const glyph = node('span', 'glyph');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + row.type);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  glyph.append(svg);
  const label = node('span');
  label.append(node('strong', '', row.name), node('small', '', row.code));
  link.append(glyph, label);
  return link;
}

export function status(state) {
  return node('span', 'state ' + state, state === 'online' ? '在线' : '离线');
}

export const list = { label: '设备列表', href: url('devices') };

export function findDevice() {
  const row = data.devices.find(item => item.id === id);
  if (!row) {
    pageTitle('找不到这台设备', [list]);
    const result = node('div', 'nb-result');
    result.append(node('p', 'nb-secondary', '设备可能已被删除，或链接中的编号无效。'));
    const back = node('a', 'nb-button nb-button-primary', '返回列表');
    back.href = list.href;
    result.append(back);
    document.querySelector('.nb-page-header .nb-actions')?.remove();
    document.getElementById('main').append(result);
  }
  return row;
}
