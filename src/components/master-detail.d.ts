import type { Controller, Host, Id } from '../types.js';
export interface MasterDetailOptions { selected?: Id | null; onBack?(selected: Id | null): boolean | void }
export interface MasterDetail extends Controller {
  select(id: Id | null): void;
  back(): void;
  getSelected(): Id | null;
  setLoading(loading: boolean): void;
}
export function createMasterDetail(host: Host, options?: MasterDetailOptions): MasterDetail;
