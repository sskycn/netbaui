import {node,choose,labelled} from './controls.js';

const btn=(title,run)=>{
  const el=node('button','',title);
  el.type='button';
  el.onclick=run;
  return el;
};
function group(label){
  const d=node('details','');
  d.append(node('summary','',label));
  return d;
}
function input(parent,label,value='',placeholder='',type='text'){
  const el=node(type==='json'?'textarea':'input','');
  if(type!=='json')el.type=type;
  el.value=value;
  el.placeholder=placeholder;
  el.autocomplete='off';
  el.setAttribute('aria-label',label);
  parent.append(labelled(label,el));
  return el;
}
function select(parent,label,items,v,callback=()=>{}){
  const el=choose(label,items,v ?? Object.keys(items)[0],callback);
  parent.append(labelled(label,el));
  return el;
}
function json(parent,label,v,hint='{}'){
  return input(parent,label,v===undefined?'':JSON.stringify(v,null,2),hint,'json');
}
const parse=el=>el.value.trim()?JSON.parse(el.value):undefined;
const clean=object=>Object.fromEntries(Object.entries(object).filter(([,v])=>v!==undefined && v!==''));

export {btn,group,input,select,json,parse,clean};
