export interface PageAction {
  label: string;
  href?: string;
  target?: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  disabled?: boolean;
  onClick?(event: MouseEvent): void;
}
export interface PageOptions {
  title?: string;
  description?: string;
  heading?: 1 | 2;
  actions?: PageAction[];
  before?: Node | string;
  after?: Node | string;
}
