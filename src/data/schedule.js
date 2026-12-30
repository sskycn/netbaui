// Registration follows source dependency order. Each callback is scheduled
// once even if several parents change during the same turn.
export function scheduler(signal) {
  // Registration order breaks ties within a phase. A heap admits tasks
  // scheduled during a flush without rescanning the entire dirty set.
  const heap = [];
  let running = false, next = 0;
  function take() {
    const head = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1].order < heap[child].order) child++;
        if (last.order <= heap[child].order) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    head.pending = false;
    return head;
  }
  function flush() {
    if (running || !heap.length) return;
    running = true;
    try {
      let steps = 0;
      while (heap.length && !signal.aborted) {
        if (++steps > 4 * next) throw new Error('Cyclic data update');
        take().run();
      }
    } finally {
      for (const task of heap) task.pending = false;
      heap.length = 0;
      running = false;
    }
  }
  function task(run, phase = 0) {
    const item = { order:phase * 2 ** 32 + next++, run, pending:false };
    return () => {
      if (signal.aborted || item.pending) return;
      item.pending = true;
      let i = heap.length;
      if (!i && !running) queueMicrotask(flush);
      while (i) {
        const parent = (i - 1) >> 1;
        if (heap[parent].order < item.order) break;
        heap[i] = heap[parent];
        i = parent;
      }
      heap[i] = item;
    };
  }
  return { task, flush };
}

export function actionRunner(policy, run, signal, report) {
  let sequence = 0, tail = Promise.resolve();
  const active = new Set();
  signal.addEventListener('abort', () => {
    for (const item of active) item.abort();
    active.clear();
  }, { once:true });
  return (event, input) => {
    if (signal.aborted || (policy === 'ignore' && active.size)) return;
    const id = ++sequence;
    if (policy === 'latest') for (const item of active) item.abort();
    async function execute() {
      if (signal.aborted) return;
      const item = new AbortController();
      active.add(item);
      try {
        await run(event, input, item.signal, id);
      } catch (error) {
        if (!item.signal.aborted && error?.name !== 'AbortError') report(error);
      } finally {
        active.delete(item);
      }
    }
    if (policy === 'queue') tail = tail.then(execute, execute);
    else return execute();
  };
}
