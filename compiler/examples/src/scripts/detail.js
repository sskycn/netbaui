import { createDetailPage } from '@netba/ui/detail-page';
import { farms } from './records.js';
const id = Number(new URLSearchParams(location.search).get('id') || 1);
const farm = farms.find(row => row.id === id);
createDetailPage('#detail', { data: farm, sections: [{ title: farm?.name ?? '没有找到农场', fields: [
  { field: 'area', label: '面积 (公顷)' }, { field: 'crop', label: '主要作物' }
] }] });
