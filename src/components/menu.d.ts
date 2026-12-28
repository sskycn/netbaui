import type { Controller, Host, Id } from '../types.js';
import type { BreadcrumbItem } from './breadcrumb.js';

export interface MenuLink extends BreadcrumbItem { id: Id }
export type MenuItem = { type: 'separator' | 'heading'; label?: string } | (MenuLink & {
  children?: MenuItem[];
  disabled?: boolean;
  icon?: string | Node;
  badge?: Id;
});
export interface MenuOptions {
  items?: MenuItem[];
  active?: Id | null;
  expanded?: Id[];
  accordion?: boolean;
  onNavigate?(item: Readonly<MenuLink>, event: MouseEvent): void;
}
export interface Menu extends Controller {
  setItems(items: MenuItem[]): void;
  setActive(id: Id | null): boolean;
  clearActive(): boolean;
  getActive(): Id | null;
  getPath(id: Id): Readonly<MenuLink>[];
  expand(id: Id): boolean;
  collapse(id: Id): boolean;
}
export function createMenu(host: Host, options?: MenuOptions): Menu;
