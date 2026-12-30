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
  function write(tabs,active){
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
        const lookup=files.get(id);
        lookup.onsuccess=()=>{
          try{
            const times=lookup.result?.times || [];
            let time=null;
            if(record){
              time=Math.max(Date.now(),(times[0] || 0)+1);
              versions.put({...record,time},[...id,time]);
              times.unshift(time);
              const count=Math.max(2,Math.min(12,Math.floor(8e6/Math.max(1,record.text.length+record.base.length))));
              for(const expired of times.splice(count))versions.delete([...id,expired]);
            }
            files.put({times,active:time},id);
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
  return {saved,write,history};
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
  function update(){
    undo.disabled=!top(active(),true);
    redo.disabled=!top(active(),false);
  }
  function commit(edits,typing=false){
    if(!edits.some(e=>e.t.text!==e.text || e.create))return;
    if(edits.some(e=>e.t.managed || tabs.get(e.t.entry)!==e.t))throw new Error('目标文件只读或已经关闭');
    const now=Date.now(),t=edits[0].t,prev=top(t,true);
    const group=typing && prev?.typed && now-prev.typed<550 && !t.future.length;
    const command={edits:[],typed:typing?now:0,size:0};
    for(const {t,text,pos,create} of edits){
      const previous=group?t.past.pop().edits[0]:null;
      const before=previous?replace(t.text,previous,true):t.text;
      const diff=delta(before,text);
      command.size+=diff.old.length+diff.next.length;
      command.edits.push({...diff,t,create,before:previous?.before ?? t.pos,after:pos});
      t.past.push(command);
      t.future.length=0;
      t.text=text;
      t.pos=pos;
    }
    for(const {t} of edits){
      let total=t.past.reduce((sum,c)=>sum+c.size,0);
      while(t.past.length>1 && (t.past.length>100 || total>8e6))total-=t.past.shift().size;
    }
    update();
    render(typing);
  }
  function step(back){
    const cmd=top(active(),back);
    if(!cmd)return;
    if(cmd.edits.some(({t,create})=>(tabs.get(t.entry)!==t && !(create && !back && !tabs.has(t.entry))) || t.managed || top(t,back)!==cmd)){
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
  return {commit,update};
}

// Auto-merge independent hunks only. Intersecting edits stay in review.
export function mergeText(base,ours,theirs){
  if(base===theirs || ours===theirs)return ours;
  if(base===ours)return theirs;
  const [a,b]=[delta(base,ours),delta(base,theirs)].sort((x,y)=>x.i-y.i);
  if(a.i===b.i || a.i+a.old.length>b.i)return null;
  return replace(replace(base,b,false),a,false);
}
