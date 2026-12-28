import type { Host } from '../types.js';
import type { Upload, UploadOptions } from './upload.js';
import type { ImageItem } from './image-preview.js';
export interface ImageUploadOptions<R = unknown> extends UploadOptions<R> { images?: ImageItem[] }
export interface ImageUpload<R = unknown> extends Upload<R> {
  getBaseline(): ImageItem[];
  setValue(value: ImageItem[] | null): void;
  update(patch: Partial<ImageUploadOptions<R>>): void;
}
export function createImageUpload<R = unknown>(host: Host<HTMLInputElement>, options?: ImageUploadOptions<R>): ImageUpload<R>;
