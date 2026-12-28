import { create } from '../core/dom.js';
import { page } from '../layouts/page.js';

export const createDashboard = page((host, config, signal, add) => {
  const grid = add(create('div', 'nb-dashboard-grid'));
  const format = new Intl.NumberFormat(config.locale, config.numberFormat);
  const entries = new Map();
  function text(node, value) {
    const next = String(value ?? '');
    if (node.textContent !== next) node.textContent = next;
  }
  function update(id, patch) {
    const row = entries.get(id);
    if (signal.aborted || !row) return false;
    const value = { ...row.metric, ...patch };
    row.metric = value;
    const { label, unit, trend, status, loading, description } = value;
    text(row.label, label);
    text(row.stat, loading ? config.loadingLabel ?? 'Loading…' :
      value.value == null ? config.emptyLabel ?? '—' :
        (typeof value.value === 'number' ? format.format(value.value) : String(value.value)) + (unit ? ' ' + unit : ''));
    const busy = String(Boolean(loading));
    if (row.card.getAttribute('aria-busy') !== busy) row.card.setAttribute('aria-busy', busy);
    text(row.trend, loading ? '' : trend);
    const classes = ['success', 'warning', 'danger', 'info'].includes(status)
      ? 'nb-trend nb-badge nb-badge-' + status : 'nb-trend';
    if (row.trend.className !== classes) row.trend.className = classes;
    text(row.description, description);
    return true;
  }
  for (const [i, metric] of (config.metrics || []).entries()) {
    const id = metric.id ?? i;
    if (entries.has(id)) throw new TypeError('Duplicate metric ID');
    const card = create('div', 'nb-card nb-card-body nb-metric');
    const label = create('div', 'nb-secondary');
    const stat = create('strong', 'nb-statistic');
    const trend = create('span', 'nb-trend');
    const description = create('div', 'nb-secondary nb-small');
    card.append(label, stat, trend, description);
    grid.append(card);
    entries.set(id, { card, label, stat, trend, description, metric: {} });
    update(id, metric);
  }
  if (!entries.size) grid.remove();
  return { update };
});
