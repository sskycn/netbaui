import type { Host } from '../types.js';
export interface ConfirmOptions {
  title?: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'primary' | 'danger';
  scope?: Host;
  trigger?: Element | null;
}
export function confirm(options?: ConfirmOptions): Promise<boolean>;
export namespace confirm { function destroyAll(): void }
