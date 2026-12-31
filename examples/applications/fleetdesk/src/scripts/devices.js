import { request } from './api.js';
import { start } from './generated/devices.js';

// Supply application-specific visibility rules here. Authorize requests on the server.
const can = (operation, row) => true;
const view = start(document.getElementById('nb-devices-resource'), request, can);
function leave(event) {
  if (event.persisted) return;
  window.removeEventListener('pagehide', leave);
  view.destroy();
}
window.addEventListener('pagehide', leave);
