import {createScope} from '@netba/ui/dist/data/scope.js';
import {createExtensions} from '@netba/ui/dist/data/extensions.js';
import {request} from './authorized.js';
import {start, user} from './session.js';

start(async () => {
  const app = createScope('erp');
  const inventory = app.child('inventory');
  const overview = app.child('home');
  const extensions = createExtensions({signal:app.signal});
  extensions.install([
    {kind:'source', name:'stock', api:1, setup() {
      return {value:(_, {signal}) => request({operation:'stock', method:'GET',
        path:'/api/stock', query:{view:'summary'}, signal})};
    }},
    {kind:'component', name:'stock-value', api:1, needs:['source/stock'], setup({get}) {
      const data = inventory.resource('summary',get('source','stock'),{maxAge:30000});
      return {value:(element, owner) => {
        const refresh = () => data.read(user.get().id).catch(() => {});
        data.subscribe(state => {
          if (state.status==='ready') element.textContent = state.data.items[0].value;
          else if (state.status==='error') element.textContent = '读取失败';
          else element.textContent = '…';
        }, {signal:owner.signal});
        app.on('inventory:posted', () => {inventory.invalidate('summary');return refresh();}, owner.signal);
        return refresh();
      }};
    }}
  ]);
  window.addEventListener('pagehide',event => {
    if (!event.persisted) app.destroy();
  }, {signal:app.signal});
  if ('BroadcastChannel' in window) {
    const channel = new BroadcastChannel('inventory-change');
    channel.onmessage = e => { if (e.data==='posted') app.emit('inventory:posted'); };
    app.signal.addEventListener('abort', () => channel.close(), {once:true});
  }
  return extensions.get('component','stock-value')(document.getElementById('stock-value'),overview);
});
