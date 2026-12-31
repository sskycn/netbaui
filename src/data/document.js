// The host supplies the storage scope and receipt contract. Always persist
// the exact payload before sending. A transport failure is not a rejection.
export function submission({read, write, id}) {
  let pending, active = false;
  function restore() {
    const data = read();
    if (!data) return;
    const {draft, requestId} = data;
    if (!draft || typeof draft !== 'object' || (requestId != null && (typeof requestId !== 'string' || !requestId))) {
      throw new Error('Invalid saved document');
    }
    if (requestId) pending = data;
    return structuredClone(draft);
  }
  function edit(draft) {
    if (active || pending) throw new Error('Document locked');
    write(draft == null ? null : {draft});
  }
  function start(draft) {
    if (active) throw new Error('Already submitting');
    if (pending?.conflict) throw new Error('Document conflict');
    const record = pending || {draft:structuredClone(draft), requestId:id()};
    write(record);
    pending = record;
    active = true;
    return structuredClone(record);
  }
  function finish(requestId, result) {
    if (!pending || pending.requestId !== requestId) return false;
    active = false;
    if (result === 'unknown') return false;
    if (result === 'conflict') {
      write({...pending, conflict:true});
      pending = {...pending, conflict:true};
      return false;
    }
    if (result !== 'confirmed' && result !== 'rejected') throw new Error('Invalid receipt');
    write(result === 'confirmed' ? null : {draft:pending.draft});
    pending = undefined;
    return true;
  }
  return {restore, edit, start, finish, get busy() {return active;}, get conflicted() {return !!pending?.conflict;}, get pendingId() {return pending?.requestId;}};
}
