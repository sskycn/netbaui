// One cache per mounted page. Share pending reads between cells and controls,
// and abort a request as soon as its last consumer goes away.
function read(row, path) {
  if (!path) return row;
  for (const key of path.split('.')) {
    if (row == null || !Object.hasOwn(row,key)) throw new Error('请检查字典响应路径');
    row = row[key];
  }
  return row;
}

function options(dictionary, response) {
  const {rows,valueKey,labelKey}=dictionary.remote;
  const data=read(response,rows);
  if (!Array.isArray(data)) throw new Error('字典响应不是列表');
  const seen=new Set();
  return data.map(row=>{
    const value=read(row,valueKey);
    const label=read(row,labelKey);
    const valid=dictionary.kind==='integer' ? Number.isSafeInteger(value) :
      dictionary.kind==='number' ? Number.isFinite(value) : typeof value===dictionary.kind;
    if (!valid || value==='' || seen.has(value) || !['string','number','boolean'].includes(typeof label)) {
      throw new Error('请检查字典选项值和名称');
    }
    seen.add(value);
    return {value,label:String(label)};
  });
}

const empty=value=>value==null || value==='';
const noop=()=>{};

export function createLookups(dictionaries,base,request,can) {
  const sources=new Map(dictionaries.map(d=>[d.id,d]));
  const cache=new Map();
  function subscribe(id,parent,ready,fail) {
    const d=sources.get(id);
    if (!d) { fail(); return noop; }
    const remote=d.remote;
    if (!remote) {
      ready((d.items || []).filter(item=>item.parent==null || item.parent===String(parent)));
      return noop;
    }
    const {path,parameter}=remote;
    const operation=remote.operation || 'GET '+path;
    if (!can(operation) || (parameter || path.includes('{')) && empty(parent)) {
      fail();
      return noop;
    }
    const key=JSON.stringify([id,parent]);
    let entry=cache.get(key);
    if (entry?.items) { ready(entry.items); return noop; }
    if (!entry) {
      const controller=new AbortController();
      const {signal}=controller;
      entry={controller,listeners:new Set()};
      cache.set(key,entry);
      const load=async()=>{
        if (path.includes('{') && ['.','..'].includes(String(parent))) throw new Error('无效的上级值');
        const route=path.replace(/\{[^}]+\}/,()=>encodeURIComponent(parent));
        const query=parameter ? {[parameter]:parent} : {};
        const data=await request({operation,method:'GET',path:base+route,query,signal});
        return options(d,data);
      };
      load().then(items=>{
        if (signal.aborted) return;
        entry.items=items;
        for (const listener of entry.listeners) listener.ready(items);
        entry.listeners.clear();
        if (cache.size>64) {
          for (const [k,item] of cache) if (item.items) { cache.delete(k); break; }
        }
      },()=>{
        if (signal.aborted) return;
        cache.delete(key);
        for (const listener of entry.listeners) listener.fail();
        entry.listeners.clear();
      });
    }
    const listener={ready,fail};
    entry.listeners.add(listener);
    return ()=>{
      if (entry.listeners.delete(listener) && !entry.listeners.size && !entry.items) {
        entry.controller.abort();
        cache.delete(key);
      }
    };
  }

  function display(field,value,record,cleanup) {
    const el=document.createElement('span');
    if (field.format==='badge') el.className='nb-badge';
    el.textContent=String(value ?? '—');
    const parent=field.dependsOn ? record?.[field.dependsOn] : undefined;
    if (!empty(value) && !(field.dependsOn && empty(parent))) {
      cleanup(subscribe(field.dictionary,parent,items=>{
        const match=items.find(item=>item.value===value);
        if (match) el.textContent=match.label;
      },()=>{el.title='选项加载失败，显示原值';}));
    }
    return el;
  }

  function bind(controls,signal) {
    const children=new Map();
    const bound=controls.filter(c=>c.f.dictionary);
    for (const c of bound) {
      const {f,wrapper,node}=c;
      const status=document.createElement('span');
      status.className='nb-secondary';
      status.setAttribute('role','status');
      status.tabIndex=-1;
      const retry=document.createElement('button');
      retry.type='button';
      retry.className='nb-button nb-button-sm';
      retry.textContent='重试';
      retry.setAttribute('aria-label','重试 '+f.label);
      wrapper.append(status,retry);
      c.status=status;
      c.retry=retry;
      c.stop=noop;
      if (f.dependsOn) {
        c.parent=controls.find(p=>p.f.place===f.place && p.f.name===f.dependsOn);
        if (c.parent) {
          if (!children.has(c.parent)) children.set(c.parent,[]);
          children.get(c.parent).push(c);
        }
      }
      node.disabled=true;
      retry.hidden=true;
    }
    function reset(c,seen=new Set()) {
      if (seen.has(c)) return;
      seen.add(c);
      c.stop();
      c.stop=noop;
      c.setChoices([]);
      c.node.disabled=true;
      c.node.removeAttribute('aria-busy');
      c.retry.hidden=true;
      c.pending=false;
      c.status.hidden=false;
      c.status.textContent=c.clear.checked ? '' : '请先选择'+(c.parent?.f.label || '上级字段');
      for (const child of children.get(c) || []) reset(child,seen);
    }
    function load(c,restore) {
      reset(c);
      const {node,status,retry,f,clear}=c;
      const parent=c.parent?.value(false);
      if (clear.checked || f.dependsOn && empty(parent)) return;
      status.textContent='正在加载选项…';
      node.setAttribute('aria-busy','true');
      c.pending=true;
      c.stop=subscribe(f.dictionary,parent,items=>{
        c.pending=false;
        node.removeAttribute('aria-busy');
        if (f.options.length) {
          items=items.filter(item=>f.options.includes(item.value));
          if (!f.dependsOn && !sources.get(f.dictionary)?.remote) {
            const byValue=new Map(items.map(item=>[item.value,item]));
            items=f.options.map(value=>byValue.get(value) || {value,label:String(value)});
          }
        }
        c.setChoices(items,restore ? c.initial : undefined);
        node.disabled=false;
        status.hidden=!!items.length;
        status.textContent=items.length ? '' : '暂无可选项';
        if (restore && !empty(c.value(false))) {
          for (const child of children.get(c) || []) load(child,true);
        }
      },()=>{
        c.pending=false;
        node.removeAttribute('aria-busy');
        status.textContent='选项加载失败';
        retry.hidden=false;
        retry.onclick=()=>{ load(c,restore); (node.disabled ? status : node).focus(); };
      });
    }
    for (const c of controls) {
      const update=()=>{for (const child of children.get(c) || []) load(child,false);};
      if (children.has(c)) c.node.addEventListener('change',update,{signal});
      c.clear.addEventListener('change',()=>c.f.dictionary ? load(c,false) : update(),{signal});
    }
    for (const c of bound) {
      if (!c.parent?.f.dictionary) load(c,true);
    }
    signal.addEventListener('abort',()=>{for (const c of bound) c.stop();},{once:true});
    return ()=>{
      const blocked=bound.find(c=>!c.clear.checked && (c.pending || c.node.disabled && (c.f.required || !c.retry.hidden)));
      if (blocked) (blocked.retry.hidden ? blocked.status : blocked.retry).focus();
      return !blocked;
    };
  }

  return {bind,display,destroy() {
    for (const entry of cache.values()) entry.controller.abort();
    cache.clear();
  }};
}
