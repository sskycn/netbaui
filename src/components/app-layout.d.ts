import type { Controller, Host } from '../types.js';
export interface AppLayoutOptions {
  collapsible?: boolean;
  collapsed?: boolean;
  mobileDrawer?: boolean;
  label?: string;
  closeLabel?: string;
  backdrop?: boolean;
}
export interface AppLayout extends Controller {
  collapse(): boolean;
  expand(): boolean;
  toggle(): boolean;
  openMobileMenu(trigger?: HTMLElement): boolean;
  closeMobileMenu(): boolean;
  getState(): Readonly<{ collapsed: boolean; mobile: boolean; open: boolean }>;
}
export function createAppLayout(host: Host, options?: AppLayoutOptions): AppLayout;
