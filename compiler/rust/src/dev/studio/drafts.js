// One IndexedDB transaction commits the tab list, changed files and their
// version pointers. Failed writes leave the previous generation readable.
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
export async function draftStore(project,onError){
  const opening=indexedDB.open('netbaui-workbench',1);
  opening.onupgradeneeded=()=>{
    for(const name of ['tabs','files','versions'])opening.result.createObjectStore(name);
  };
  const db=await request(opening);
  db.onversionchange=()=>db.close();
  const read=(store,key)=>request(db.transaction(store).objectStore(store).get(key));
  const manifest=await read('tabs',project);
  const tracked=new Map();
  const key=entry=>[project,entry];
  async function history(entry){
    const file=await read('files',key(entry));
    return Promise.all((file?.times || []).map(time=>read('versions',[project,entry,time])));
  }
  const saved=manifest && {active:manifest.active,items:await Promise.all(manifest.entries.map(async entry=>{
    const file=await read('files',key(entry));
    const version=file?.active?await read('versions',[project,entry,file.active]):null;
    if(file?.active && !version)throw new Error('草稿记录不完整');
    tracked.set(entry,version);
    return {entry,...version};
  }))};
  let layout=JSON.stringify(manifest);
  let failed=false;
  function write(tabs,active,session,now=Date.now()){
    const entries=[...tabs.keys()];
    const state={entries,active};
    const signature=JSON.stringify(state);
    const updates=new Map();
    for(const [entry,t] of tabs){
      const old=tracked.get(entry);
      const record=t.digest===null || t.base!==t.text ? {text:t.text,digest:t.digest,base:t.base}:null;
      if(old===undefined || old?.text!==record?.text || old?.digest!==record?.digest)updates.set(entry,record);
    }
    for(const entry of tracked.keys())if(!tabs.has(entry)) updates.set(entry,null);
    if(!updates.size && signature===layout && !failed)return;
    let tx;
    const error=()=>{
      failed=true;
      // Retry all open drafts on the next explicit save or edit.
      for(const entry of updates.keys())tracked.set(entry,undefined);
      onError();
    };
    try{
      tx=db.transaction(['tabs','files','versions'],'readwrite');
      tx.onabort=error;
      tx.oncomplete=()=>{failed=false;};
      tx.objectStore('tabs').put(state,project);
      const files=tx.objectStore('files'), versions=tx.objectStore('versions');
      for(const [entry,record] of updates){
        const id=key(entry);
        const inherited=tracked.get(entry)?.time;
        const lookup=files.get(id);
        lookup.onsuccess=()=>{
          try{
            const previous=lookup.result;
            const times=previous?.times || [];
            // Protect each offline writer's newest edit during automatic
            // eviction as well as explicit pruning. Retire only observed heads.
            const heads=new Map(previous?.heads || (previous?.active?[['',previous.active]]:[]));
            heads.delete(session);
            for(const [owner,time] of heads)if(time===inherited)heads.delete(owner);
            if(record){
              const time=Math.max(now,(times[0] || 0)+1);
              heads.set(session,time);
              if(heads.size>12)return tx.abort();
              versions.put({...record,time,session},[...id,time]);
              times.unshift(time);
              const count=Math.max(2,heads.size,Math.min(12,Math.floor(8e6/Math.max(1,record.text.length+record.base.length))));
              const protectedTimes=new Set(heads.values());
              for(let i=times.length-1;times.length>count && i>=0;i--){
                if(!protectedTimes.has(times[i]))versions.delete([...id,...times.splice(i,1)]);
              }
            }
            files.put({times,heads:[...heads],active:heads.size?Math.max(...heads.values()):null},id);
          }catch{tx.abort();}
        };
        if(tabs.has(entry))tracked.set(entry,record);
        else tracked.delete(entry);
      }
      layout=signature;
    }catch{
      if(tx)tx.abort();
      else error();
    }
  }
  function prune(entry){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['files','versions'],'readwrite');
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(new Error('浏览器历史清理失败'));
      const files=tx.objectStore('files'),versions=tx.objectStore('versions');
      const id=key(entry),lookup=files.get(id);
      lookup.onsuccess=()=>{
        const file=lookup.result;
        if(!file)return;
        // An offline peer may have an unpublished branch in this store.
        // Preserve its newest revision even if the shared pointer moved.
        const keep=new Set((file.heads || []).map(([,time])=>time)),sessions=new Set();
        let pending=file.times.length;
        for(const time of file.times){
          const get=versions.get([...id,time]);
          get.onsuccess=()=>{
            const owner=get.result?.session;
            if(keep.has(time) || time===file.active || !file.heads && !sessions.has(owner))keep.add(time);
            else versions.delete([...id,time]);
            sessions.add(owner);
            if(!--pending)files.put({...file,times:file.times.filter(t=>keep.has(t))},id);
          };
        }
      };
    });
  }
  return {saved,write,history,prune};
}

// Store only the changed UTF-16 slice. A shared command is reversible only
// when it is the next command in each participating editor.
function delta(a,b){
  let i=0,j=0;
  while(i<a.length && a[i]===b[i])i++;
  while(j<Math.min(a.length,b.length)-i && a.at(-1-j)===b.at(-1-j))j++;
  return {i,old:a.slice(i,a.length-j),next:b.slice(i,b.length-j)};
}
function replace(text,d,back){
  const [from,to]=back?[d.next,d.old]:[d.old,d.next];
  if(text.slice(d.i,d.i+from.length)!==from)throw new Error('历史版本已改变');
  return text.slice(0,d.i)+to+text.slice(d.i+from.length);
}
export function changes(undo,redo,tabs,active,render,notice){
  function top(t,back){return (back?t?.past:t?.future)?.at(-1);}
  function ready(cmd,back){
    return !!cmd && cmd.edits.every(({t,create})=>!t.managed && top(t,back)===cmd &&
      (tabs.get(t.entry)===t || (create && !back && t.digest===null && !tabs.has(t.entry) && tabs.size<48)));
  }
  function update(){
    undo.disabled=!ready(top(active(),true),true);
    redo.disabled=!ready(top(active(),false),false);
  }
  // Removing a command cuts off everything beyond it in that direction.
  // Follow the same cut through all other per-file views of the command.
  function prune(stack,commands){
    const queue=new Set(commands);
    for(const cmd of queue){
      for(const {t} of cmd.edits){
        const index=t[stack].indexOf(cmd);
        if(index>=0)for(const removed of t[stack].splice(0,index+1))queue.add(removed);
      }
    }
  }
  function forget(t){
    prune('past',t.past);
    prune('future',t.future);
    update();
  }
  function reopened(entry){
    for(const t of tabs.values()){
      const orphan=t.future.find(cmd=>cmd.edits.some(e=>e.create && e.t.entry===entry && e.t!==tabs.get(entry)));
      if(orphan)prune('future',[orphan]);
    }
    update();
  }
  function commit(edits,typing=false){
    if(!edits.some(e=>e.t.text!==e.text || e.create))return;
    if(edits.some(e=>e.t.managed || tabs.get(e.t.entry)!==e.t))throw new Error('目标文件只读或已经关闭');
    const now=Date.now(),t=edits[0].t,prev=top(t,true);
    const group=typing && edits.length===1 && prev?.typed && now-prev.typed<550 && !t.future.length;
    prune('future',edits.flatMap(e=>e.t.future));
    const command={edits:[],typed:typing && edits.length===1?now:0,size:0};
    for(const {t,text,pos,create} of edits){
      const previous=group?t.past.pop().edits[0]:null;
      const before=previous?replace(t.text,previous,true):t.text;
      const diff=delta(before,text);
      command.size+=diff.old.length+diff.next.length;
      command.edits.push({...diff,t,create,before:previous?.before ?? t.pos,after:pos});
      t.past.push(command);
      t.text=text;
      t.pos=pos;
    }
    for(const {t} of edits){
      let total=t.past.reduce((sum,c)=>sum+c.size,0);
      while(t.past.length>1 && (t.past.length>100 || total>8e6)){
        total-=t.past[0].size;
        prune('past',[t.past[0]]);
      }
    }
    update();
    render(typing);
  }
  function step(back){
    const cmd=top(active(),back);
    if(!cmd)return;
    if(!ready(cmd,back)){
      update();
      return notice('请先撤销关联文件的后续修改，或使用草稿版本恢复','warning');
    }
    let texts;
    try{
      texts=cmd.edits.map(d=>d.create && d.t.digest!==null?d.t.text:replace(d.t.text,d,back));
    }catch(e){return notice(e.message,'warning');}
    cmd.typed=0;
    cmd.edits.forEach(({t,before,after,create},i)=>{
      if(create && t.digest===null){
        if(back)tabs.delete(t.entry);
        if(!back)tabs.set(t.entry,t);
      }
      if(!create || t.digest===null)t.text=texts[i];
      t.pos=back?before:after;
      (back?t.future:t.past).push((back?t.past:t.future).pop());
    });
    update();
    render(false,cmd.edits[0].t);
  }
  undo.onclick=()=>step(true);
  redo.onclick=()=>step(false);
  return {commit,update,forget,reopened};
}

// Keep raw slices (including line endings) throughout the merge. Trim large
// equal boundaries before allocating a bounded LCS table. Over-budget edits
// stay as a single hunk for review instead of guessing anchors.
function diff(base,text){
  const result=[];
  function block(a,b,at,lines){
    if(a===b)return;
    const parts=s=>lines?s.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g) || []:[...s];
    const left=parts(a),right=parts(b);
    let start=0,n=left.length,m=right.length;
    while(start<n && start<m && left[start]===right[start])at+=left[start++].length;
    while(n>start && m>start && left[n-1]===right[m-1]){n--;m--;}
    const width=m-start+1;
    function emit(i,j,x,y,pos){
      const old=left.slice(i,x).join(''),next=right.slice(j,y).join('');
      if(!old && !next)return;
      if(lines && old && next && old.length+next.length<8192)block(old,next,pos,false);
      else result.push({i:pos,old,next});
    }
    if(n===start || m===start || width*(n-start+1)>500000)return emit(start,start,n,m,at);
    const table=new Uint32Array(width*(n-start+1));
    const key=(i,j)=>(i-start)*width+j-start;
    for(let i=n-1;i>=start;i--)for(let j=m-1;j>=start;j--){
      table[key(i,j)]=left[i]===right[j]?1+table[key(i+1,j+1)]:Math.max(table[key(i+1,j)],table[key(i,j+1)]);
    }
    let i=start,j=start;
    while(i<n || j<m){
      if(i<n && j<m && left[i]===right[j]){at+=left[i++].length;j++;continue;}
      const x=i,y=j,pos=at;
      while((i<n || j<m) && (i===n || j===m || left[i]!==right[j])){
        if(j===m || i<n && table[key(i+1,j)]>=table[key(i,j+1)])at+=left[i++].length;
        else j++;
      }
      emit(x,y,i,j,pos);
    }
  }
  block(base,text,0,true);
  return result;
}

export function mergeBlocks(base,ours,theirs){
  const hunks=[...diff(base,ours).map(d=>({...d,side:0})),...diff(base,theirs).map(d=>({...d,side:1}))];
  hunks.sort((a,b)=>a.i-b.i || a.old.length-b.old.length);
  const parts=[];
  let cursor=0;
  for(let k=0;k<hunks.length;){
    const start=hunks[k].i,changes=[[],[]];
    let end=start;
    do{
      const h=hunks[k++];
      changes[h.side].push(h);
      end=Math.max(end,h.i+h.old.length);
    }while(k<hunks.length && (hunks[k].i<end || end===start && hunks[k].i===start && !hunks[k].old));
    parts.push(base.slice(cursor,start));
    const original=base.slice(start,end);
    const [a,b]=changes.map(list=>{
      let offset=start,value='';
      for(const h of list){
        value+=base.slice(offset,h.i)+h.next;
        offset=h.i+h.old.length;
      }
      return value+base.slice(offset,end);
    });
    if(a===b || b===original)parts.push(a);
    else if(a===original)parts.push(b);
    else parts.push({original,ours:a,theirs:b,at:start});
    cursor=end;
  }
  parts.push(base.slice(cursor));
  return parts;
}
export function mergeText(base,ours,theirs){
  const parts=mergeBlocks(base,ours,theirs);
  return parts.some(p=>typeof p!=='string')?null:parts.join('');
}
