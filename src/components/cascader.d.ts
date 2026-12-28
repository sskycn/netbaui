import type { Host, Id, Awaitable } from '../types.js';
import type { Control } from '../control.js';
import type { TreeNode, HierarchyOptions } from './tree.js';
export interface CascaderOptions<T = TreeNode> extends HierarchyOptions<T> { value?: Id[]; placeholder?: string }
export interface Cascader<T = TreeNode> extends Control<HTMLSelectElement, Id[], Awaitable<boolean>> {
  validate(): true | string;
  update(patch: Partial<CascaderOptions<T>>): Awaitable<boolean>;
}
export function createCascader<T = TreeNode>(host: Host<HTMLSelectElement>, options?: CascaderOptions<T>): Cascader<T>;
