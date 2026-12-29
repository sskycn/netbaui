import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '@netba/ui/state';
import { createResource } from '@netba/ui/resource';

test('shared values are isolated, synchronous and removable during a notification',()=>{
  const a = createState(0), b = createState(1);
  const received = [];
  const owner = new AbortController();
  const stop = a.subscribe(value=>{ received.push(value); owner.abort(); });
  a.subscribe(()=>assert.fail(),{signal:owner.signal});
  assert.equal(a.set(0),false);
  assert.equal(a.set(1),true);
  a.subscribe(()=>assert.fail(),{signal:owner.signal});
  stop();
  a.set(2);
  assert.deepEqual(received,[1]);
  assert.equal(b.get(),1);
  a.destroy(); a.destroy(); stop();
  assert.throws(()=>a.get(),/destroyed/);
  assert.throws(()=>a.set(3),/destroyed/);
  assert.throws(()=>a.subscribe(()=>{}),/destroyed/);
  assert.throws(()=>b.subscribe(null),TypeError);
  b.destroy();
});

test('resources cancel stale work, share pending reads and cache one success only on request',async()=>{
  const requests=[];
  const resource=createResource((key,{signal})=>new Promise((resolve,reject)=>{
    requests.push({key,signal,resolve,reject});
  }),{maxAge:60000});
  const states=[];
  resource.subscribe(value=>states.push(value.status));
  const first=resource.read('a');
  assert.equal(resource.read('a'),first);
  await Promise.resolve();
  const second=resource.read('b');
  await Promise.resolve();
  assert(requests[0].signal.aborted);
  requests[1].resolve(0);
  assert.equal(await second,0);
  requests[0].resolve(42);
  await assert.rejects(first,{name:'AbortError'});
  assert.equal(await resource.read('b'),0);
  assert.equal(requests.length,2);
  assert.deepEqual(resource.get(),{status:'ready',key:'b',data:0});
  resource.clear();
  const fail=resource.read('b');
  await Promise.resolve();
  requests[2].reject(new Error('retry'));
  await assert.rejects(fail,/retry/);
  assert.deepEqual(states,['loading','loading','ready','idle','loading','error']);
  const retry=resource.read('b');
  resource.destroy(); resource.destroy();
  await assert.rejects(retry,{name:'AbortError'});
  assert.equal(requests.length,3);
  assert.throws(()=>resource.read('a'),/destroyed/);
  let calls=0;
  const fresh=createResource(()=>++calls);
  assert.equal(await fresh.read('a'),1);
  assert.equal(await fresh.read('a'),2);
  fresh.destroy();
  assert.throws(()=>createResource(()=>null,{maxAge:-1}),TypeError);
});

test('nested updates cannot revive a stale notification even if the original value returns',()=>{
  const state=createState(0);
  const seen=[];
  let nested=false;
  state.subscribe(value=>{
    if (!nested) {
      nested=true;
      state.set(2);
      state.set(value);
    }
  });
  state.subscribe(value=>seen.push(value));
  state.set(1);
  assert.deepEqual(seen,[2,1]);
  assert.equal(state.get(),1);
  state.destroy();
});
