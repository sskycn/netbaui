import type { Host, Id, RequestContext, Awaitable } from '../types.js';
import type { Control } from '../control.js';
import type { PathItem, TreeNode, TreeOptions, TreeValue } from './tree.js';
export interface TreeSelectOptions<T = TreeNode> extends Omit<TreeOptions<T>, 'onChange'> {
  placeholder?: string;
  resolvePath?(id: Id, context: RequestContext): Awaitable<PathItem[]>;
}
export interface TreeSelect<T = TreeNode> extends Control<HTMLSelectElement, TreeValue> {
  open(): void;
  close(): void;
  update(patch: Omit<TreeSelectOptions<T>, 'multiple' | 'checkable'> & { multiple?: never; checkable?: never }): void;
}
export function createTreeSelect<T = TreeNode>(host: Host<HTMLSelectElement>, options?: TreeSelectOptions<T>): TreeSelect<T>;
