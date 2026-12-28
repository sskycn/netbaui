import type { Controller, Host, Id } from '../types.js';
import type { PageOptions } from '../page.js';
export interface Metric {
  id?: Id;
  label: string;
  value?: string | number | null;
  unit?: string;
  trend?: string;
  status?: 'success' | 'warning' | 'danger' | 'info';
  loading?: boolean;
  description?: string;
}
export interface DashboardOptions extends PageOptions {
  metrics?: Metric[];
  locale?: string;
  numberFormat?: Intl.NumberFormatOptions;
  loadingLabel?: string;
  emptyLabel?: string;
}
export interface Dashboard extends Controller { update(id: Id, patch: Partial<Omit<Metric, 'id'>>): boolean }
export function createDashboard(host: Host, options?: DashboardOptions): Dashboard;
