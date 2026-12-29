import { createResource } from '@netba/ui/resource';
import { request } from './api.js';

type Summary = {
  count: number; running: number; attention: number; pending: number;
  queue: {task:string; device:string; owner:string; priority:string}[];
  zones: {name:string; count:number; running:number}[];
  inspections: {id:string; name:string; zone:string; inspection:string}[];
};

const byId = (id:string) => document.getElementById(id)!;
const status = byId('status');
const refresh = byId('refresh') as HTMLButtonElement;
const overview = byId('overview');
const summary = createResource(async (_key:string, {signal}):Promise<Summary> =>
  request({operation:'summary',method:'GET',path:'/api/summary',query:{},signal}));

function part(tag:string, text:string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function row(...children:HTMLElement[]) {
  const item = document.createElement('li');
  item.append(...children);
  return item;
}
function list(id:string, items:HTMLElement[], empty:string) {
  byId(id).replaceChildren(...(items.length ? items : [part('li',empty)]));
}
function render(data:Summary) {
  for (const key of ['count','running','attention','pending'] as const) {
    if (!Number.isSafeInteger(data[key]) || data[key]<0) throw new Error('请检查统计数据');
    byId(key).textContent = String(data[key]);
  }
  list('queue',data.queue.map(item=>{
    const priority=part('span',item.priority);
    priority.className = item.priority === '紧急' ? 'urgent' : 'normal';
    const title=part('strong',item.task);
    title.append(part('small',item.device+' · '+item.owner));
    return row(priority,title);
  }),'当前没有待办工单');
  list('zones',data.zones.map(zone=>{
    const meter=document.createElement('progress');
    meter.setAttribute('aria-label',zone.name+'运行率');
    meter.max=zone.count;
    meter.value=zone.running;
    return row(part('strong',zone.name),part('span',zone.running+' / '+zone.count+' 台'),meter);
  }),'暂无分区');
  list('inspections',data.inspections.map(item=>
    row(part('time',item.inspection),part('strong',item.name),part('span',item.zone+' · '+item.id))
  ),'暂无巡检安排');
}
async function load() {
  refresh.disabled=true;
  status.textContent='正在读取运行数据…';
  try {
    const data=await summary.read('overview');
    render(data);
    overview.hidden=false;
    status.textContent='更新于 '+new Date().toLocaleTimeString('zh-CN',{hour12:false});
  } catch (error) {
    if (error instanceof Error && error.name==='AbortError') return;
    overview.hidden=true;
    status.textContent='数据加载失败，请刷新重试。';
  } finally {
    refresh.disabled=false;
  }
}
refresh.onclick=load;
window.addEventListener('pageshow',event=>{ if (event.persisted) load(); });
window.addEventListener('pagehide',event=>{
  if (event.persisted) summary.clear();
  else { refresh.onclick=null; summary.destroy(); }
});
load();
