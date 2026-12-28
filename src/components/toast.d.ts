import type { NotificationOptions, Message } from './notification.js';
export type ToastOptions = Omit<NotificationOptions, 'status' | 'description'>;
type Send = (text: string, options?: ToastOptions) => Message;
export const toast: { success: Send; error: Send; warning: Send; info: Send; clear(): void };
