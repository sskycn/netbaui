import type { Controller, Host } from '../types.js';
export interface BreadcrumbItem { label: string; href?: string; target?: string }
export interface BreadcrumbOptions { items?: BreadcrumbItem[]; label?: string }
export interface Breadcrumb extends Controller { setItems(items: BreadcrumbItem[]): void }
export function createBreadcrumb(host: Host, options?: BreadcrumbOptions): Breadcrumb;
