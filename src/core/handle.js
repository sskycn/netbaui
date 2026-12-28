import { registry } from './dom.js';

// Keep public fields intact. Detached methods release setup state on teardown.
export function handle(selector, setup) {
  return registry(selector, (host, config, signal) => {
    let api = setup(host, config, signal);
    const methods = {};
    for (const key of Object.keys(api)) {
      if (typeof api[key] !== 'function') methods[key] = api[key];
      else methods[key] = (...args) => api && !signal.aborted ? api[key](...args) : false;
    }
    methods.destroy = () => {
      const current = api;
      api = null;
      current.destroy();
    };
    return methods;
  }).init;
}
