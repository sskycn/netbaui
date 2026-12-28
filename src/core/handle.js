import { registry } from './dom.js';

// Detached table and form methods must release setup state and return false after teardown.
export function handle(selector, setup) {
  return registry(selector, (host, config, signal) => {
    let api = setup(host, config, signal);
    const methods = {};
    for (const key of Object.keys(api)) methods[key] = (...args) => api ? api[key](...args) : false;
    methods.destroy = () => {
      const current = api;
      api = null;
      current.destroy();
    };
    return methods;
  }).init;
}
