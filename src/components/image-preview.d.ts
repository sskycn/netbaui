import type { Controller, Host } from '../types.js';
export interface ImageItem { src: string; alt?: string; name?: string }
export interface ImagePreviewOptions { images?: (ImageItem | Blob)[]; label?: string; bind?: boolean }
export interface ImagePreview extends Controller {
  open(index?: number, trigger?: HTMLElement): boolean;
  close(): boolean;
  next(): void;
  previous(): void;
  update(patch: Pick<ImagePreviewOptions, 'images'>): void;
}
export function createImagePreview(host: Host, options?: ImagePreviewOptions): ImagePreview;
