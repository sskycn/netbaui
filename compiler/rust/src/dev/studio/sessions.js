import {post} from './controls.js';

// Browser storage remains independently useful when the project is read-only.
// Only identities and revision numbers cross the notification channel.
export async function sessions(project,browser,notify,onChange){
  const session=crypto.randomUUID().replaceAll('-','');
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel(project):null;
  const parents=new Map(),last=new Map(),ack=new Map();
  let warned=false,pendingWrite;
  let index={records:[],revision:0},queue=Promise.resolve(),retry=false,failed=false;
  const heads=()=>index.records.filter(v=>v.active);
  const read=async v=>({...v,...await post('work/drafts',{version:v.version,key:v.key})});
  function failure(e){
    if(!failed)notify('项目草稿存储失败 · '+e.message+'。请保存或备份当前修改。','error');
    failed=true;
  }
  function accept(next){
    if(next.recovered && next.revision<index.revision){
      parents.clear();
      ack.clear();
    }
    if(!next.stamp || !Number.isSafeInteger(next.revision) || !Array.isArray(next.records))throw new Error('草稿同步响应不完整');
    index=next;
    const low=next.used>=next.capacity*.8 || next.records.length>=next.limit*.8;
    if(low && !warned)notify('项目草稿容量已使用 80% 以上，请导出或清理历史','warning');
    warned=low;
    failed=false;
    if(next.recovered)notify('项目草稿索引异常，已使用上次有效记录','warning');
  }
  const saved=browser?.saved || {items:[]};
  try{
    accept(await post('work/drafts'));
    const seen=new Set();
    for(const v of heads()){
      if(seen.has(v.entry))continue;
      const existing=saved.items.find(t=>t.entry===v.entry);
      if(existing?.text!=null && existing.time>v.time+1)continue;
      if(!existing && saved.items.length>=48){notify('部分项目草稿未打开，可从文件版本中恢复','warning');continue;}
      try{
        let item;
        try{item=await read(v);}catch(e){
          failure(e);
          for(const previous of index.records){
            if(previous.entry!==v.entry || previous.version>=v.version || previous.active)continue;
            try{item=await read(previous);break;}catch{}
          }
          if(!item || existing?.text!=null)continue;
          notify('已从较早的验证版本恢复 · '+v.entry,'warning');
        }
        if(existing)Object.assign(existing,item);else saved.items.push(item);
        parents.set(v.entry,v.version);
        last.set(v.entry,item);
        seen.add(v.entry);
      }catch(e){failure(e);}
    }
  }catch(e){failure(e);}
  function sync(){
    pendingWrite=null;
    queue=queue.then(async()=>{
      try{accept(await post('work/drafts'));return {ok:true,stamp:index.stamp};}
      catch(e){failure(e);return {ok:false};}
    });
    return queue;
  }
  if(channel)channel.onmessage=async({data})=>{
    if(data.session===session)return;
    if(data.saved || data.revision>index.revision){
      await sync();
      onChange(data.saved);
    }
  };
  function write(tabs,active){
    const time=Date.now();
    browser?.write(tabs,active,session,time);
    const contents=new Map();
    for(const [entry,t] of tabs){
      if(!t.managed && (t.text!==t.base || t.digest===null))contents.set(entry,{entry,base:t.base,digest:t.digest,text:t.text,time});
    }
    // One in-flight write and the newest complete snapshot. Compute the
    // delta only at dispatch, so a coalesced close/reopen or failed write
    // cannot drop an entry. Reads and pruning are ordering barriers.
    if(pendingWrite){
      pendingWrite.contents=contents;
      pendingWrite.time=time;
      return queue;
    }
    const pending=pendingWrite={contents,time};
    queue=queue.then(()=>{
      if(pendingWrite===pending)pendingWrite=null;
      return flush(pending.contents,pending.time);
    });
    return queue;
  }
  async function flush(contents,time){
    const updates=[];
    for(const [entry,t] of contents){
      const old=last.get(entry);
      if(retry || !old || old.text!==t.text || old.digest!==t.digest)updates.push(t);
    }
    for(const entry of last.keys())if(!contents.has(entry))updates.push({entry,time});
    if(retry)for(const entry of parents.keys())if(!contents.has(entry) && !last.has(entry))updates.push({entry,time});
    if(!updates.length)return {ok:!retry};
    try{
      const changes=updates.map(t=>({...t,parent:parents.get(t.entry)}));
      const next=await post('work/drafts',{session,changes});
      accept(next);
      last.clear();
      for(const [entry,t] of contents)last.set(entry,t);
      retry=false;
      for(const {entry} of changes){
        const record=heads().find(v=>v.session===session && v.entry===entry);
        if(record)parents.set(entry,record.version);
        else parents.delete(entry);
      }
      channel?.postMessage({session,revision:index.revision});
      onChange(false);
      return {ok:true,stamp:index.stamp};
    }catch(e){
      // A lost response may hide a successful write. Remember both the
      // prior and attempted entries until a complete snapshot is accepted.
      for(const [entry,t] of contents)last.set(entry,t);
      retry=true;
      failure(e);
      return {ok:false};
    }
  }
  function peer(entry){
    if(failed)return;
    return heads().find(v=>v.entry===entry && v.version!==parents.get(entry) &&
      v.session!==session && !ack.get(entry)?.has(v.version));
  }
  async function history(entry){
    const result=await sync();
    const local=await browser?.history(entry).catch(()=>[]) || [];
    const all=local.filter(Boolean);
    if(result.ok)for(const v of index.records.filter(v=>v.entry===entry)){
      try{
        const item=await read(v);
        if(!all.some(x=>x.text===item.text && x.digest===item.digest))all.push(item);
      }catch(e){failure(e);}
    }
    return all.sort((a,b)=>b.time-a.time);
  }
  function prune(entry,stamp){
    pendingWrite=null;
    queue=queue.then(async()=>{
      try{
        accept(await post('work/drafts',{session,prune:entry,stamp}));
        channel?.postMessage({session,revision:index.revision});
        await browser?.prune(entry);
        return true;
      }catch(e){failure(e);return false;}
    });
    return queue;
  }
  function usage(){
    if(failed)return null;
    const {stamp,used,capacity,records,limit}=index;
    return {stamp,used,capacity,count:records.length,limit,active:heads().length};
  }
  return {saved:saved.items.length?saved:null,write,read,peer,history,sync,usage,prune,
    acknowledge(v){
      if(!ack.has(v.entry))ack.set(v.entry,new Set());
      ack.get(v.entry).add(v.version);
    },
    published(){channel?.postMessage({session,saved:true});}
  };
}
