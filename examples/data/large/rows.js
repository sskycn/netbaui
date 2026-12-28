export function generate(size) {
  return Array.from({ length: size }, (_, id) => ({
    id, name: 'Sensor ' + ((id * 7919) % 100003), value: (id * 193) % 10007, active: id % 3 !== 0
  }));
}

export const columns = [
  { field: 'name', title: 'Device', sortable: true, searchable: true },
  { field: 'value', title: 'Reading', sortable: true, align: 'end' },
  { field: 'active', title: 'Online', filter: { type: 'boolean' }, format: v => v ? 'Yes' : 'No' }
];
