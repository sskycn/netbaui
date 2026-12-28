import type { Controller, Host } from '../types.js';
export interface SplitPaneOptions {
  min?: number;
  max?: number;
  minEnd?: number;
  maxEnd?: number;
  ratio?: number;
  direction?: 'horizontal' | 'vertical';
  breakpoint?: number;
  label?: string;
}
export interface SplitPane extends Controller {
  getSizes(): Readonly<{ start: number; end: number; stacked: boolean }>;
  setSize(pixels: number): void;
  reset(): void;
}
export function createSplitPane(host: Host, options?: SplitPaneOptions): SplitPane;
