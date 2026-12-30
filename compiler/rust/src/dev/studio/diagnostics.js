import {post} from './controls.js';
import {normalize,encoder,decoder} from './ranges.js';

const listRefs=new Set('for form list headers aria-labelledby aria-describedby aria-controls aria-owns aria-activedescendant aria-details aria-errormessage'.split(' '));
function local(doc,tab,report,tree){
  const files=new Set([...tree.files.map(f=>f.entry),...tree.open]);
  const ids=new Set(doc.ids),seen=new Set(),raw=encoder.encode(tab.text);
  const location=start=>{
    const text=normalize(decoder.decode(raw.subarray(0,start)));
    return {file:tab.entry,line:text.split('\n').length,column:text.length-text.lastIndexOf('\n'),start};
  };
  for(const n of doc.nodes){
    if(!n.tag)continue;
    const warn=message=>report(message,'warning',location(n.start));
    const id=n.attrs.id?.value;
    if(id && seen.has(id))warn('重复 ID · '+id);
    if(id)seen.add(id);
    if(n.tag==='img' && !n.attrs.alt)warn('图片缺少 alt 替代文本');
    const parent=doc.nodes[n.parent]?.tag;
    if(n.tag==='li' && !['ul','ol','menu'].includes(parent) ||
      n.tag==='option' && !['select','optgroup','datalist','nb-select'].includes(parent) ||
      ['ul','ol'].includes(parent) && !['li','script','template','nb-use','nb-include','nb-slot'].includes(n.tag))warn('检查元素嵌套 · '+(parent || 'body')+' / '+n.tag);
    for(const [k,a] of Object.entries(n.attrs)){
      if(['href','src','poster'].includes(k) && /^\.{1,2}\/[\w./-]+\.[a-z0-9]+(?:[?#].*)?$/i.test(a.value)){
        const target=new URL(a.value,'https://local.invalid/'+tab.entry).pathname.slice(1);
        if(!files.has(target))warn('未找到本地文件 · '+a.value);
      }
      const refs=k==='href' && a.value.startsWith('#')?[a.value.slice(1)]:listRefs.has(k)?a.value.split(/\s+/):[];
      for(const key of refs)if(key && !ids.has(key) && !/[{}$%]/.test(key))warn('本页未找到引用 · '+k+' → '+key);
    }
  }
  if(doc.blocked)report('页面含不完整或不可靠的标签范围','warning',{file:tab.entry,line:1});
  for(const sheet of doc.sheets || []){
    const seen=new Set();
    for(const r of sheet.rules)for(const f of r.fields){
      const key=JSON.stringify([r.scope,r.selector,f.name]);
      if(seen.has(key)){
        const before=normalize(decoder.decode(encoder.encode(sheet.text).subarray(0,f.start)));
        report('可能覆盖已有声明 · '+r.selector+' · '+f.name,'warning',sheet.entry?
          {file:sheet.entry,line:before.split('\n').length,column:before.length-before.lastIndexOf('\n')}:location(sheet.start+f.start));
      }
      seen.add(key);
    }
  }
  const root=doc.nodes.find(n=>n.el?.isConnected)?.el?.ownerDocument.documentElement;
  if(root && root.clientWidth && root.scrollWidth>root.clientWidth+1){
    const first=doc.nodes.find(n=>n.tag && n.el.getBoundingClientRect().right>root.clientWidth+1);
    report('画布横向溢出 '+(root.scrollWidth-root.clientWidth)+' px','warning',location(first?.start || 0));
  }
}

export async function diagnose({tab,tree,edits,report,valid}){
  if(tab){
    const doc=tab.parsed?.text===tab.text?tab.parsed.data:await post('work/scan',{entry:tab.entry,text:tab.text});
    if(!valid())return;
    if(!doc.sheets){
      doc.sheets=doc.styles;
      for(const sheet of doc.styles)sheet.rules=await post('work/css',{text:sheet.text}).catch(()=>[]);
    }
    local(doc,tab,report,{...tree,open:edits.map(e=>e.entry)});
  }
  const result=await post('work/diagnose',{revision:tree.revision,edits});
  if(!valid())return report('内容已变化，请重新诊断','warning');
  for(const w of result.warnings || [])report(w.message,'warning',w);
  if(result.error)return report(result.error.message,'error',result.error);
  const used=new Set(result.pages.flatMap(p=>[...p.dependencies,...Object.keys(p.assets)]));
  const unused=tree.files.filter(f=>f.mime && !used.has(f.entry));
  if(unused.length)report('未在页面依赖中发现 '+unused.length+' 个资源 · '+unused.slice(0,8).map(f=>f.entry).join('、')+'。请核对动态引用。','warning');
  for(const d of result.decisions){
    if(/retain|keep|skip|bail|fallback|preserve/i.test(d.action))report('保留 · '+d.subject+' · '+d.reason,'build',{file:d.subject,line:1});
  }
  const {html,css,js,other}=result.totals;
  const biggest=result.files.sort((a,b)=>b.bytes-a.bytes).slice(0,3).map(f=>f.path+' '+f.bytes+' B').join('、');
  report('诊断完成 · '+result.pages.length+' 页 · HTML '+html+' B · CSS '+css+' B · JS '+js+' B · 其他 '+other+' B\n最大产物 · '+biggest,'build');
}
