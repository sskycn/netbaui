// Application-only, fictional data. The real HTTP adapter never imports this file.
function initial() {
  const names = [
    '一号循环泵','二号循环泵','北侧增压泵','备用发电机','一号变频器','二号变频器',
    '进水流量计','反冲洗泵','澄清池搅拌机','出水浊度仪','滤池液位计','清水池液位计',
    '南线调压阀','西线流量计','东线压力表','配水总阀','管网监测仪','北线调压阀'
  ];
  const zones = ['动力站','净化区','输配区'];
  const devices = names.map((name,i)=>({
    id:'D-'+(101+i),name,zone:zones[Math.floor(i/6)],
    state:i===4 || i===12 ? '待检修' : i===9 ? '已停机' : '运行中',
    inspection:new Date(Date.now()+(i+1)*86400000).toISOString().slice(0,10)
  }));
  const orders = [
    ['检查南线调压阀异常振动',12,'林乔','紧急','待处理'],
    ['更换一号变频器散热风扇',4,'周行','紧急','处理中'],
    ['校准出水浊度仪',9,'许言','常规','处理中'],
    ['复核北侧增压泵运行记录',2,'陈溪','常规','待处理'],
    ['清理进水流量计滤网',6,'周行','常规','已完成']
  ].map(([task,i,owner,priority,state],n)=>({
    id:'WO-'+(305-n),task,device:devices[i].id,owner,priority,state,
    resolution:state==='已完成'?'已完成清理和复核':''
  }));
  return {devices,orders,sequence:305};
}

function summary({devices,orders}) {
  const running = rows=>rows.filter(d=>d.state==='运行中').length;
  const active = orders.filter(o=>o.state!=='已完成');
  const zones = Array.from(new Set(devices.map(d=>d.zone)),name=>{
    const rows=devices.filter(d=>d.zone===name);
    return {name,count:rows.length,running:running(rows)};
  });
  return {
    count:devices.length,running:running(devices),attention:devices.filter(d=>d.state==='待检修').length,
    pending:active.length,zones,
    queue:active.sort((a,b)=>Number(b.priority==='紧急')-Number(a.priority==='紧急')).slice(0,4),
    inspections:devices.filter(d=>d.inspection).sort((a,b)=>a.inspection.localeCompare(b.inspection)).slice(0,3)
  };
}

function invalid(field,message) {
  throw Object.assign(new Error(message),{fields:{[field]:message}});
}

// The same fixture can run behind a disposable HTTP server in the integration test.
export function simulate(db,{method,path,query={},body}) {
  if (method==='GET' && path==='/api/summary') return summary(db);
  const [,api,name,id,action]=path.split('/');
  if (api!=='api' || !['devices','orders'].includes(name)) throw new Error('未知资源');
  const rows=db[name];
  const item=rows.find(row=>row.id===id);
  if (id && !item) throw new Error('记录已变更，请刷新列表');
  if (method==='GET') {
    if (item) return item;
    const {page=1,limit=10,q='',state}=query;
    const needle=q.trim().toLowerCase();
    const matches=rows.filter(row=>(!state || row.state===state) &&
      Object.values(row).some(v=>String(v??'').toLowerCase().includes(needle)));
    const start=(page-1)*limit;
    return {items:matches.slice(start,start+Number(limit)),total:matches.length};
  }
  if (method==='DELETE' && item) {
    if (name==='devices' && db.orders.some(order=>order.device===id)) throw new Error('设备仍有关联工单，无法删除');
    rows.splice(rows.indexOf(item),1);
    return null;
  }
  if (method==='POST' && name==='orders' && item && action==='finish') {
    if (item.state==='已完成') throw new Error('该工单已完成');
    if (body.resolution.trim().length<2) invalid('resolution','请填写处理记录');
    item.state='已完成';
    item.resolution=body.resolution;
    return null;
  }
  if (item ? method!=='PATCH' : method!=='POST') throw new Error('不支持此操作');
  if (name==='devices') {
    const label=body.name.trim();
    if (label.length<2) invalid('name','请输入至少两个字符');
    if (rows.some(d=>d!==item && d.name===label)) invalid('name','设备名称已存在');
    body={...body,name:label};
  } else {
    if (!db.devices.some(d=>d.id===body.device)) invalid('device','请填写台账中已有的设备编号');
    if (!body.task.trim()) invalid('task','请填写维护事项');
    if (!body.owner.trim()) invalid('owner','请填写负责人');
  }
  if (item) {
    Object.assign(item,body);
    return null;
  }
  const next={...body,id:(name==='devices'?'D-':'WO-')+(++db.sequence)};
  if (name==='orders') Object.assign(next,{state:'待处理',resolution:''});
  rows.unshift(next);
  return next;
}

export function createSample() {
  const db=initial();
  return input=>simulate(db,input);
}

export async function request(input) {
  input.signal?.throwIfAborted();
  const key='fleetdesk:sample:v1:'+document.querySelector('.nb-brand').pathname;
  const db=JSON.parse(localStorage.getItem(key)) || initial();
  const response=simulate(db,input);
  if (input.method!=='GET' || !localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(db));
  return response;
}
