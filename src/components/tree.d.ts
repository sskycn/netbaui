import type { Host, Id, Awaitable, Controller, RequestContext } from '../types.js';
export interface TreeNode {
  id?: Id;
  value?: Id;
  label?: string;
  children?: TreeNode[];
  leaf?: boolean;
  hasChildren?: boolean;
  disabled?: boolean;
}
export type TreeValue = Id | Id[] | null;
export interface PathItem { id: Id; label: string }
export interface HierarchyOptions<T> {
  options?: T[];
  getId?(node: T): Id;
  getLabel?(node: T): string;
  leafOnly?: boolean;
  context?: unknown;
  loadChildren?(node: T, context: RequestContext): Awaitable<T[]>;
}
export interface TreeOptions<T = TreeNode> extends HierarchyOptions<T> {
  nodes?: T[];
  label?: string;
  value?: TreeValue;
  selected?: TreeValue;
  multiple?: boolean;
  expanded?: Id[];
  disabled?: boolean;
  checkable?: boolean;
  strategy?: 'independent' | 'cascade';
  render?(node: T): Node | string;
  onChange?(value: TreeValue): void;
}
export interface Tree<T = TreeNode> extends Controller {
  getValue(): TreeValue;
  getValues(): Id[];
  setValue(value: TreeValue): void;
  setValues(value: TreeValue): void;
  expand(id: Id): Awaitable<boolean>;
  collapse(id: Id): void;
  clear(): void;
  reset(): void;
  search(text: string): void;
  focus(): void;
  getPath(id: Id): PathItem[];
  refresh(id: Id): Promise<boolean>;
  setDisabled(disabled: boolean): void;
  update(patch: Partial<TreeOptions<T>>): void;
}
export function createTree<T = TreeNode>(host: Host, options?: TreeOptions<T>): Tree<T>;
