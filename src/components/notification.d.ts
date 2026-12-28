import type { Host } from '../types.js';
export interface NotificationOptions {
  scope?: Host;
  placement?: 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';
  max?: number;
  duration?: number;
  status?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  description?: string;
  action?: { label: string; run(): void };
}
export interface Message { dismiss(): boolean }
export const notification: { show(options: NotificationOptions): Message; clear(): void };
