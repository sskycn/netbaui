export function statusColumn() {
  return {
    field: 'active', title: 'Status',
    filter: { type: 'select', options: [{ label: 'Active', value: true }, { label: 'Inactive', value: false }] },
    render(active) {
      const badge = document.createElement('span');
      badge.className = 'nb-badge nb-badge-dot' + (active ? ' nb-badge-success' : '');
      badge.textContent = active ? 'Active' : 'Inactive';
      return badge;
    }
  };
}

export function nameCell(name) {
  const strong = document.createElement('strong');
  strong.textContent = name;
  return strong;
}
