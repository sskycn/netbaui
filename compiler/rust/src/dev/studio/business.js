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
    const stop=document.createElement('button'), retry=document.createElement('button');
    stop.type=retry.type='button';
    stop.className=retry.className='nb-button';
    stop.textContent='取消批量操作';
    retry.textContent='重试失败项';
    stop.hidden=retry.hidden=true;
    toolbar.append(trigger,stop,retry);
    let failed=[];
    trigger.onclick=()=>remove(views.get(target())?.getSelectedRows() || []);
    retry.onclick=()=>remove(failed);
    async function remove(rows){
      if(trigger.disabled || signal.aborted)return;
      if(!rows.length)return notify('请先选择记录');
      if(!confirm((op.confirm || '确认删除选中的记录？')+' · '+rows.length+' 条'))return;
      const view=views.get(target());
      const controller=new AbortController();
      const active=AbortSignal.any([signal,controller.signal]);
      stop.onclick=()=>controller.abort();
      trigger.disabled=retry.hidden=true;
      stop.hidden=false;
      let completed=0,uncertain=0,cursor=0;
      failed=[];
      const permitted=row=>can(op.id,row) && ['number','string'].includes(typeof row[rowKey]) && !['', '.', '..'].includes(String(row[rowKey]));
      const progress=()=>{if(!signal.aborted)notify('已处理 '+(completed+failed.length+uncertain)+' / '+rows.length);};
      function success(){
        completed++;
        if(!signal.aborted)op.onSuccess?.();
      }
      async function worker(){
        while(cursor<rows.length && !active.aborted){
          const row=rows[cursor++];
          if(!permitted(row))failed.push(row);
          else {
            try{
              await op.run({id:row[rowKey],query:{},signal:active});
              success();
            }catch(e){
              // Never replay a write with an unknown outcome.
              if(e.status>=400 && e.status<500 || e.kind==='business')failed.push(row);
              else uncertain++;
            }
          }
          progress();
        }
      }
      try {
        progress();
        if(path){
          const batch=[];
          for(const row of rows)(permitted(row)?batch:failed).push(row);
          if(batch.length){
            const ids=batch.map(row=>row[rowKey]);
            const result=await request({operation:operation+'Batch',method:'POST',path,query:{},body:{ids},signal:active});
            const known=new Set(ids);
            if(result!=null && (!Array.isArray(result.failed) || result.failed.some(id=>!known.has(id))))throw new Error('Unknown response');
            const rejected=new Set(result?.failed);
            for(const row of batch)if(rejected.has(row[rowKey]))failed.push(row);else success();
          }
        }else await Promise.all(Array.from({length:Math.min(workers,rows.length)},worker));
      }catch{
        uncertain=rows.length-completed-failed.length;
      }finally{
        if(!signal.aborted){
          stop.hidden=true;
          if(view && view===views.get(target())){view.clearSelection();await view.refresh();}
          trigger.disabled=false;
          retry.hidden=!failed.length;
          notify('已删除 '+completed+' 条'+(active.aborted?' · 已取消':'')+(failed.length?' · 失败 '+failed.length+' 条':'')+
            (uncertain?' · '+uncertain+' 条结果不明，请核对服务端':''));
        }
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
