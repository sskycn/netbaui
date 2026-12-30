// Optional interactions for the generated resource page and the local simulator.
export function sortable(field, direction) {
  return {
    columns(columns) { return columns.map(column => ({ ...column, sortable:true })); },
    query(query, sort) {
      if (sort) {
        query[field] = sort.field;
        query[direction] = sort.direction;
      }
    },
    reserved:[field,direction]
  };
}

// Only pages with batch actions need the selection API. Keep the Table
// handle local to this adapter so ordinary pages can specialize their table.
export function bulkDelete(operation, createTable, workers = 1, path, request) {
  const views = new WeakMap();
  function create(target, options) {
    const labels = { ...options.labels, selected:'条已选', select:'选择', selectPage:'选择本页', clearSelection:'清除选择' };
    const table = createTable(target, { ...options, selection:'multiple', labels });
    views.set(target, table);
    return table;
  }
  function mount({toolbar, target, operations, can, notify, signal, rowKey}) {
    const op=operations.find(item=>item.id===operation);
    if(!op)return;
    const trigger=document.createElement('button');
    trigger.type='button';
    trigger.className='nb-button nb-button-danger';
    trigger.textContent='批量删除';
    function control(text){
      const button=document.createElement('button');
      button.type='button';
      button.className='nb-button';
      button.textContent=text;
      button.hidden=true;
      return button;
    }
    const stop=control('取消批量操作'), retry=control('重试失败项'), resume=control('继续未执行项');
    toolbar.append(trigger,stop,retry,resume);
    // Unknown writes must be reconciled on the server, never auto-replayed.
    const failed=new Map(), waiting=new Map(), unknown=new Set(), done=new Set();
    let busy=false;
    trigger.onclick=()=>remove(views.get(target())?.getSelectedRows() || [],'new');
    retry.onclick=()=>remove([...failed.values()],'retry');
    resume.onclick=()=>remove([...waiting.values()],'resume');
    async function remove(input,kind){
      if(busy || signal.aborted)return;
      const unique=new Map(input.map(row=>[row[rowKey],row]));
      const rows=[...unique.values()].filter(row=>!unknown.has(row[rowKey]) && !done.has(row[rowKey]) &&
        (kind!=='new' || !waiting.has(row[rowKey]) && !failed.has(row[rowKey])));
      if(!rows.length)return notify(input.length?'请核对已处理记录，或使用继续和重试按钮':'请先选择记录');
      if(!confirm((op.confirm || '确认删除选中的记录？')+' · '+rows.length+' 条'))return;
      const view=views.get(target()), controller=new AbortController();
      const active=AbortSignal.any([signal,controller.signal]);
      stop.onclick=()=>controller.abort();
      busy=trigger.disabled=retry.hidden=resume.hidden=true;
      stop.hidden=false;
      for(const row of rows){
        failed.delete(row[rowKey]);
        waiting.set(row[rowKey],row);
      }
      let cursor=0,completed=0,settled=0,refreshError=false,callbackError=false;
      const progress=()=>{if(!signal.aborted)notify('已处理 '+settled+' / '+rows.length);};
      const rejected=e=>e?.kind==='business' || e?.status>=400 && e.status<500 && e.status!==408;
      function finish(row,outcome){
        const id=row[rowKey];
        waiting.delete(id);
        settled++;
        if(outcome==='failed')failed.set(id,row);
        else if(outcome==='unknown')unknown.add(id);
        else{
          completed++;
          done.add(id);
          try{if(!signal.aborted)op.onSuccess?.();}catch{callbackError=true;}
        }
      }
      function permitted(row){
        const id=row[rowKey];
        try{return (typeof id==='string' || Number.isSafeInteger(id)) && !['', '.', '..'].includes(String(id)) && can(op.id,row);}
        catch{return false;}
      }
      async function worker(){
        while(cursor<rows.length && !active.aborted){
          const row=rows[cursor++];
          if(!permitted(row))finish(row,'failed');
          else{
            try{
              await op.run({id:row[rowKey],query:{},signal:active});
              finish(row,'done');
            }catch(e){finish(row,rejected(e)?'failed':'unknown');}
          }
          progress();
        }
      }
      async function batch(){
        const selected=[];
        for(const row of rows)if(permitted(row))selected.push(row);else finish(row,'failed');
        if(!selected.length || active.aborted)return;
        const ids=selected.map(row=>row[rowKey]);
        let failures;
        try{
          const result=await request({operation:operation+'Batch',method:'POST',path,query:{},body:{ids},signal:active});
          if(result!=null && (!Array.isArray(result.failed) || result.failed.some(id=>!unique.has(id) || failed.has(id))))throw new Error('Unknown response');
          failures=new Set(result?.failed);
        }catch(e){
          for(const row of selected)finish(row,rejected(e)?'failed':'unknown');
          return;
        }
        for(const row of selected)finish(row,failures.has(row[rowKey])?'failed':'done');
      }
      try{
        progress();
        if(path)await batch();
        else await Promise.all(Array.from({length:Math.min(workers,rows.length)},worker));
      }finally{
        stop.hidden=true;
        stop.onclick=null;
        try{
          if(!signal.aborted && view && view===views.get(target())){
            view.clearSelection();
            await view.refresh();
          }
        }catch{refreshError=true;}
        finally{
          busy=trigger.disabled=false;
          retry.hidden=!failed.size;
          resume.hidden=!waiting.size;
        }
        if(!signal.aborted)notify('已删除 '+completed+' 条'+(active.aborted?' · 已取消':'')+
          ' · 失败 '+failed.size+' 条 · 未执行 '+waiting.size+' 条 · '+unknown.size+' 条结果不明'+
          (unknown.size?'，请核对服务端':'')+(refreshError?' · 刷新失败，请手动刷新':'')+(callbackError?' · 成功回调失败':''));
      }
    }
  }
  return {create, mount};
}

export function imageUpload(field, name, path, result, request) {
  return (controls, signal, submit, error, read) => {
    const input=controls.find(c=>c.f.place==='body' && c.f.name===field);
    if(!input || input.f.writeOnly || input.f.dictionary || !['string','textarea'].includes(input.f.kind) || input.f.options.length)return;
    const file=document.createElement('input');
    file.type='file';
    file.accept='image/jpeg,image/png,image/webp,image/avif';
    file.setAttribute('aria-label',input.f.label+' 上传图片');
    input.wrapper.append(file);
    let uploading=false;
    file.onchange=async()=>{
      const item=file.files[0];
      if(!item || signal.aborted || uploading || submit.disabled)return;
      if(item.size>8*1024*1024 || !file.accept.split(',').includes(item.type)){
        error.textContent='请选择不超过 8 MiB 的 JPEG、PNG、WebP 或 AVIF 图片';
        file.value='';
        return;
      }
      const body=new FormData();
      body.append(name,item);
      uploading=submit.disabled=file.disabled=input.node.readOnly=true;
      error.textContent='';
      try{
        const response=await request({operation:'upload',method:'POST',path,query:{},body,signal});
        if(signal.aborted)return;
        const value=read(response,result);
        if(typeof value!=='string' || !value.trim())throw new Error('上传未返回图片地址');
        input.clear.checked=false;
        input.node.disabled=false;
        input.node.value=value;
        input.node.dispatchEvent(new Event('input',{bubbles:true}));
      }catch(e){
        if(!signal.aborted)error.textContent=e.message || '上传失败';
      }finally{
        uploading=submit.disabled=file.disabled=input.node.readOnly=false;
        file.value='';
      }
    };
  };
}

// Keep the URL usable on static hosting without a client router.
export function detailRoute(key, replace = false) {
  return ({open, operations, rowKey, dialog, signal})=>{
    const detail=operations.find(op=>op.row && op.kind==='detail');
    if(!detail)return;
    const read=()=>new URL(location.href).searchParams.get(key);
    let showing=false;
    function restore(){
      const value=read();
      if(dialog.open && !showing)return;
      if(dialog.open)dialog.close();
      if(value)open(detail,{[rowKey]:value});
    }
    window.addEventListener('popstate',restore,{signal});
    dialog.addEventListener('close',()=>{
      if(!dialog.open && showing && read()){
        const url=new URL(location.href);
        url.searchParams.delete(key);
        history.replaceState(history.state,'',url);
      }
    },{signal});
    queueMicrotask(()=>{if(!signal.aborted)restore();});
    return (op,id)=>{
      showing=op===detail;
      if(!showing || read()===String(id))return;
      const url=new URL(location.href);
      url.searchParams.set(key,id);
      if(replace)history.replaceState(history.state,'',url);
      else history.pushState(history.state,'',url);
    };
  };
}
