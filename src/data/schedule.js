// Registration follows source dependency order. Each callback is scheduled
// once even if several parents change during the same turn.
export function scheduler(signal) {
  const groups = [new Set(), new Set(), new Set()];
  let running = false, next = 0, scheduled = false;
  function flush() {
    if (running || !scheduled) return;
    running = true;
    try {
      let steps = 0;
      while (!signal.aborted) {
        const group = groups.find(set => set.size);
        if (!group) break;
        if (++steps > 4 * next) throw new Error('Cyclic data update');
        let first;
        for (const task of group) if (!first || task.order < first.order) first = task;
        group.delete(first);
        first.run();
      }
    } finally {
      for (const set of groups) set.clear();
      running = scheduled = false;
    }
  }
  function task(run, phase = 0) {
    const item = { order:next++, run };
    return () => {
      if (signal.aborted) return;
      if (!scheduled) queueMicrotask(flush);
      scheduled = true;
      groups[phase].add(item);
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
