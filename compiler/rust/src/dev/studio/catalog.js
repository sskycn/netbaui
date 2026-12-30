// A shared contract is real TypeScript. Only canonical declarations in
// the owned block are replaceable. No project code is imported by Studio.
import {secret,validate} from './data-source.js';

export const catalogFile='scripts/data-contracts.ts';
const start='// Project contracts\n',end='// End project contracts\n';
const identifier=/^[a-zA-Z_]\w{0,79}$/;
const plain=object=>Object.fromEntries(Object.entries(object).filter(([,v])=>v!=null && v!==''));
export function schema(group,operation){
  const fields=operation.fields.concat(operation.kind==='list'?group.columns:[]);
  function mapping(f){
    if(f.writeOnly || secret.test(f.name) || !identifier.test(f.name))return;
    const {name,kind,place,label,required,nullable,min,max,minLength,maxLength,options,minItems,maxItems}=f;
    const items=f.items && mapping(f.items);
    if(f.items && !items)return;
    return plain({name,kind,place,label,required:required || undefined,nullable:nullable || undefined,min,max,minLength,maxLength,
      options:options?.length?options:undefined,minItems,maxItems,items,fields:f.fields?.map(mapping).filter(Boolean)});
  }
  return fields.map(mapping).filter(Boolean);
}
function fieldType(f){
  const type=f.kind==='array' && f.items?'Array<'+fieldType(f.items)+'>':
    f.kind==='object' && f.fields?modelType(f.fields):
      ({number:'number',integer:'number',boolean:'boolean',array:'unknown[]',object:'Record<string, unknown>'})[f.kind] || 'string';
  return type+(f.nullable?' | null':'');
}
function modelType(fields) {
  const columns=new Map(fields.map(f=>[f.name,f]));
  return '{ '+Array.from(columns.values(),f=>JSON.stringify(f.name)+(f.required?'':'?')+': '+fieldType(f)).join('; ')+' }';
}
export function catalogSource({items,defaults}){
  const lines=[start.trimEnd(),'export const defaults = '+JSON.stringify(defaults)+';'];
  validate({sources:[{type:'api',name:'defaults',method:'GET',url:'/',headers:defaults.headers}],bindings:[],events:[],defaults});
  for(const [key,item] of Object.entries(items)){
    if(!identifier.test(key) || ['constructor','__proto__','prototype'].includes(key))throw new Error('请使用有效的项目接口名');
    const params=Object.fromEntries(Array.from(String(item.url).matchAll(/\{([\w-]+)\}/g),m=>[m[1],'']));
    validate({sources:[{...item,name:key,type:'api',params}],bindings:[],events:[]});
    lines.push('export const api_'+key+' = '+JSON.stringify(item)+';');
    for(const [name,places] of [['Params',['query','path']],['Body',['body']],['Row',['output','column']]]){
      const fields=(item.fields || []).filter(f=>places.includes(f.place));
      if(fields.length)lines.push('export type '+key+name+' = '+modelType(fields)+';');
    }
  }
  return lines.join('\n')+'\n'+end;
}
export function readCatalog(source){
  const items=Object.create(null);
  if(source==null)return {items,defaults:{},prefix:'',suffix:'',nl:'\n'};
  const nl=source.includes('\r\n')?'\r\n':'\n';
  const a=source.indexOf(start.trimEnd()+nl),b=source.indexOf(end.trimEnd()+nl);
  const suffix=source.slice(b+end.length+nl.length-1);
  if(a<0 || b<=a || suffix.includes(start.trimEnd()))throw new Error('项目接口文件含有手写逻辑，请从源码编辑');
  const block=source.slice(a,source.length-suffix.length).replaceAll('\r\n','\n');
  const lines=block.split('\n');
  const defaults=JSON.parse(lines[1].slice('export const defaults = '.length,-1));
  for(const line of lines){
    const m=/^export const api_(\w+) = (.+);$/.exec(line);
    if(m)items[m[1]]=JSON.parse(m[2]);
  }
  if(catalogSource({items,defaults})!==block)throw new Error('接口定义或类型被手动修改，未覆盖源码');
  return {defaults,items,prefix:source.slice(0,a),suffix,nl};
}
export function impact(current,next){
  const previous=new Map((current?.fields || []).map(f=>[f.place+'.'+f.name, f]));
  const changes=[];
  for(const k of ['method','url','path','responseType','successPath','successValue']){
    if(current && current[k]!==next[k])changes.push(k+' '+(current[k] ?? '—')+' → '+(next[k] ?? '—'));
  }
  for(const f of next.fields || []){
    const key=f.place+'.'+f.name;
    const old=previous.get(key);
    if(!old)changes.push('+ '+key);
    else if(JSON.stringify(old)!==JSON.stringify(f))changes.push('修改 '+key+' · '+old.kind+' → '+f.kind);
    previous.delete(key);
  }
  for(const key of previous.keys())changes.push('移除 '+key);
  return changes;
}
