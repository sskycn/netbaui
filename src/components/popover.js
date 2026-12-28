import { registry } from '../core/dom.js';
import { popup } from '../core/floating.js';

const { init } = registry('*', popup);
export const popover = { init };
