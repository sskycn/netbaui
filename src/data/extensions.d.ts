export type ExtensionKind = 'component' | 'source' | 'editor' | 'validator' | 'expression' | 'step' | 'template';
export type ExtensionFunction = (...args: never[]) => unknown;
export interface ExtensionContext {
  readonly signal: AbortSignal;
  get<F extends ExtensionFunction>(kind: ExtensionKind, name: string): F;
}
export interface Extension<F extends ExtensionFunction = ExtensionFunction> {
  api: 1;
  name: string;
  kind: ExtensionKind;
  needs?: string[];
  setup(context: ExtensionContext): {value: F; dispose?(): void};
}
export interface Extensions extends Omit<ExtensionContext,'signal'> {
  install(descriptors: Extension[]): void;
  destroy(): void;
}
export function createExtensions(options?: {signal?: AbortSignal; report?: (error: unknown) => void}): Extensions;
