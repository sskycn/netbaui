export const encoder = new TextEncoder();
export const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export const normalize = text => text.replace(/\r\n?/g,'\n');
export function splice(text, changes) {
  const bytes=encoder.encode(text);
  const parts=[];
  let cursor=0;
  for (const {start,end,value} of changes.sort((a,b)=>a.start-b.start || a.end-b.end)) {
    if (start<cursor || end<start || end>bytes.length) throw new Error('元素位置已改变，请重新选择');
    parts.push(decoder.decode(bytes.subarray(cursor,start)),value);
    cursor=end;
  }
  return parts.join('')+decoder.decode(bytes.subarray(cursor));
}
export function rawOffset(raw,index){
  let p=0;
  while(index-->0 && p<raw.length){
    if(raw[p]==='\r' && raw[p+1]==='\n') p++;
    p++;
  }
  return p;
}
export function typed(raw, value, newline) {
  const old=normalize(raw);
  let lo=0, tail=0;
  while (lo<old.length && old[lo]===value[lo]) lo++;
  while (tail<Math.min(old.length,value.length)-lo && old.at(-1-tail)===value.at(-1-tail)) tail++;
  const offset=i=>rawOffset(raw,i);
  return raw.slice(0,offset(lo))+value.slice(lo,value.length-tail).replaceAll('\n',newline)+raw.slice(offset(old.length-tail));
}
export function escape(value) {
  const entities={'&':'amp','<':'lt','>':'gt','"':'quot','{':'#123','}':'#125','@':'#64'};
  return value.replace(/[&<>"{}@]/g,c=>'&'+entities[c]+';');
}
