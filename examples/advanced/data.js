export const farms = ['Blue Ridge', 'Silver Creek', 'Hilltop', 'Orchard', 'Green Valley', 'Maple Bend', 'Cedar Hill',
  'West Meadow', 'North Grove', 'Pine River', 'Amber Plains', 'Windfall'].map((label, i) => ({ value: 'farm-' + i, label }));

export const tags = ['Soil', 'Temperature', 'Humidity', 'Irrigation', 'Wind speed', 'Solar radiation', 'Rain gauge',
  'Long-term environmental monitoring and water quality diagnostics'].map(label => ({ value: label, label }));

export const nodes = [
  { id: 'east', label: 'East office', children: [
    { id: 'field', label: 'Field team', children: [{ id: 'pump', label: 'Pump control' }, { id: 'soil', label: 'Soil sensors' }] },
    { id: 'backup', label: 'Backup site', disabled: true }
  ] },
  { id: 'west', label: 'West office', hasChildren: true }
];

export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function searchFarms({ search, page, pageSize }, { signal }) {
  await wait(350);
  signal.throwIfAborted();
  const rows = farms.filter(row => row.label.toLowerCase().includes(search.toLowerCase()));
  return { options: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
}

export async function resolveFarms(ids) {
  return farms.filter(row => ids.includes(row.value));
}

export async function loadChildren(node, { signal }) {
  await wait(400);
  signal.throwIfAborted();
  return node.id === 'west' ? [{ id: 'service', label: 'Service team', leaf: true }] : [];
}

export async function simulate(file, { signal, onProgress }) {
  for (let i = 1; i <= 10; i++) {
    await wait(140);
    signal.throwIfAborted();
    onProgress(i * 10);
  }
  return { reference: 'demo-' + file.name };
}
