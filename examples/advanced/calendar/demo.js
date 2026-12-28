import { createDatePicker, createDateRangePicker, createTimePicker, createDateTimePicker } from '../../../dist/netbaui-calendar.min.js';
import { parseDay } from '../../../dist/advanced/dates.js';

const bounds = { min: '2026-01-01', max: '2026-12-31', today: '2026-06-18' };
createDatePicker('#date', { ...bounds, locale: 'fr-FR', value: '2026-06-18', disabledDate: day => [0,6].includes(parseDay(day).getUTCDay()) });
const range = createDateRangePicker('#start', { ...bounds, end: '#end', maxDays: 31, label: 'Choose range',
  shortcuts: ['today','yesterday','last7Days','last30Days','thisMonth','lastMonth'] });
createTimePicker('#time', { min: '08:00', max: '18:00', step: 900, value: '09:15' });
createDateTimePicker('#local', { seconds: true, value: '2026-06-18T09:15:30' });
document.querySelector('form').onchange = () => {
  const value = range.getValue();
  document.querySelector('output').textContent = value ? [value.start,value.end].join(' – ') : '';
};
