import { clear, message } from '../core/messages.js';
import { options } from '../core/dom.js';

const send = status => (text, config = {}) =>
  message('toast', { ...options(config), description: text, status });

export const toast = {
  success: send('success'), error: send('error'), warning: send('warning'), info: send('info'),
  clear: () => clear('toast')
};
