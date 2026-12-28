import { clear, message } from '../core/messages.js';

export const notification = {
  show: config => message('notification', config),
  clear: () => clear('notification')
};
