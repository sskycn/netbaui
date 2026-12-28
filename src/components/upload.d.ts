import type { Host, Awaitable, RequestContext } from '../types.js';
import type { Control } from '../control.js';
export interface UploadEntry {
  id: number;
  file: File;
  state: 'selected' | 'queued' | 'uploading' | 'success' | 'error' | 'cancelled';
  progress: number | null;
}
export interface UploadOptions<R = unknown> {
  multiple?: boolean;
  accept?: string | string[];
  maxFiles?: number;
  maxSize?: number;
  validate?(file: File): boolean | string;
  upload?(file: File, context: RequestContext & { onProgress(percent: number): boolean }): Awaitable<R>;
  concurrency?: number;
  autoUpload?: boolean;
  blockPending?: boolean;
  requireSuccess?: boolean;
  context?: unknown;
}
export interface Upload<R = unknown> extends Control<HTMLInputElement, File | File[] | null, void, null> {
  add(files: Iterable<File>): boolean;
  start(): boolean;
  retry(id: number): boolean;
  cancel(id: number): boolean;
  cancelAll(): void;
  remove(id: number): boolean;
  isPending(): boolean;
  getFiles(): UploadEntry[];
  getResults(): R[];
  update(patch: Partial<UploadOptions<R>>): void;
  validate(): true | string;
}
export function createUpload<R = unknown>(host: Host<HTMLInputElement>, options?: UploadOptions<R>): Upload<R>;
