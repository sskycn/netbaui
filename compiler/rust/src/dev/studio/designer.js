// One editor for stored pages, imported operations and in-memory batch designs.
import { action, check, choose, editHistory, kinds, labelled, node } from './controls.js';
import { dictionaryEditor } from './dictionaries.js';

const sections = { columns:'表格列', queries:'查询条件', forms:'表单字段', operations:'操作按钮' };
const variants = { '':'默认样式', primary:'主要', secondary:'次要', outline:'描边', ghost:'简洁', danger:'危险' };
const muted = text => node('span','muted',text);
const controlNames = { string:'单行文本', textarea:'多行文本', email:'邮箱', password:'密码', date:'日期', boolean:'是 / 否', integer:'整数', number:'数字' };

function input(label,value,update,limit) {
  const el=node('input','nb-input nb-input-sm');
  el.setAttribute('aria-label',label);
  el.value=value ?? '';
  if (limit) el.maxLength=limit;
  el.oninput=()=>update(el.value);
  return el;
}

// The designer reports mutations after applying them. Keep the previous
// draft for undo, and coalesce edits made in one text field until blur.
export function designHistory(undo,redo,read,restore) {
  let previous=structuredClone(read()), group, input;
  const root=undo.closest('dialog') || document.getElementById('api');
  const capture=event=>{input=event.target;};
  root.addEventListener('input',capture,true);
  const limit=Math.min(60,Math.max(2,Math.floor(4*1024*1024/JSON.stringify(previous).length)));
  const history=editHistory(undo,redo,()=>previous,value=>{
    group=null;
    previous=value;
    restore(structuredClone(value));
  },limit);
  return {
    changed() {
      // Reordering can focus a text field before notifying us. Only native
      // text input in that field belongs to the same edit.
      const editing=input===document.activeElement ? input : null;
      input=null;
      if (!group || group!==editing) {
        history.remember();
        group=null;
        if (editing?.matches('input[type="text"],input:not([type]),input[type="number"],textarea')) {
          group=editing;
          editing.addEventListener('blur',()=>{group=null;},{once:true});
        }
      }
      previous=structuredClone(read());
    },
    clear() {
      history.clear();
      group=null;
      previous=structuredClone(read());
    },
    destroy() {
      history.clear();
      root.removeEventListener('input',capture,true);
      undo.onclick=redo.onclick=null;
    }
  };
}

function itemRow(name, toggle, title, items, item, reorder, drag) {
  const box=node('div','design-item');
  const row=node('div','design-row');
  const settings=node('div','design-options');
  settings.hidden=true;
  const more=action('',()=>{
    settings.hidden=!settings.hidden;
    more.setAttribute('aria-expanded',String(!settings.hidden));
  });
  more.className='expand';
  more.setAttribute('aria-label',name+' 设置');
  more.setAttribute('aria-expanded','false');
  more.title='展开设置';
  const index=items.indexOf(item);
  if (items.length>1) {
    const handle=title.querySelector('.design-caption');
    handle.draggable=true;
    handle.title='拖放排序，也可以用上移和下移按钮';
    handle.ondragstart=event=>{
      drag.items=items;
      drag.item=item;
      event.dataTransfer.setData('application/x-netbaui-item',String(index));
      event.dataTransfer.effectAllowed='move';
    };
    handle.ondragend=()=>{drag.item=drag.items=null;};
    row.ondragenter=row.ondragover=event=>{
      if (drag.items===items) {
        event.preventDefault();
        event.dataTransfer.dropEffect='move';
      }
    };
    row.ondrop=event=>{
      if (drag.items!==items) return;
      event.preventDefault();
      if (drag.item!==item) reorder(item,drag.item);
      drag.item=drag.items=null;
    };
  }
  row.append(toggle,title);
  for (const dir of [-1,1]) {
    const neighbor=items[index+dir];
    const button=action(dir<0 ? '↑' : '↓',()=>reorder(neighbor));
    button.setAttribute('aria-label',(dir<0?'上移 ':'下移 ')+name);
    button.disabled=!neighbor;
    row.append(button);
  }
  row.append(more);
  box.append(row,settings);
  return {box,settings,more};
}

// Only move visible siblings. Hidden pagination parameters and other
// button groups keep their exact positions in the underlying model.
function move(model,items,from,to) {
  const positions=new Set(items);
  const target=items.indexOf(to);
  items.splice(items.indexOf(from),1);
  items.splice(target,0,from);
  let next=0;
  model.forEach((item,i)=>{ if (positions.has(item)) model[i]=items[next++]; });
}

export function designPage(root, page, changed, selected, endpoints=[]) {
  const drag={};
  const activePanel=root.querySelector('.design-pane:not([hidden])')?.id;
  const formId=root.querySelector('[aria-label="配置表单"]')?.value;
  const dictionaryId=root.querySelector('[aria-label="当前字典"]')?.value;
  const expanded=new Set(Array.from(root.querySelectorAll('.expand[aria-expanded="true"]'),el=>el.getAttribute('aria-label')));
  const batch=!selected;
  const id=name=>(batch?'design-':'')+name;
  function rename(model,value,key) {
    model.label=value;
    if (page.originals?.[key]===value) delete model.customLabel;
    else model.customLabel=true;
    changed();
  }
  const all=page.operations;
  const list=all.find(op=>op.kind==='list');
  const forms=()=>all.filter(op=>op!==list && op.fields.length);
  const active=op=>batch || selected.has(op);
  const heading=node('div','line');
  const count=muted('');
  count.id=id('count');
  const counter=()=>{
    count.textContent=all.filter(op=>active(op) && !op.hidden).length+' / '+all.length+' 项操作';
  };
  counter();
  heading.append(node('h2','',batch?'界面设置':'页面设计'),count);
  const nav=node('div','design-tabs');
  nav.setAttribute('role','group');
  nav.setAttribute('aria-label','页面设计分区');
  const panels={};
  function show(name) {
    if (name==='dictionaries') dictionaries.render();
    else if (!panels.dictionaries.hidden) dictionaries.showFields();
    for (const [key,panel] of Object.entries(panels)) {
      panel.hidden=name!==key;
      panel.button.setAttribute('aria-pressed',String(name===key));
    }
  }
  for (const [key,label] of Object.entries(sections)) {
    const pane=panels[key]=node('section','design-pane');
    pane.id=id(key);
    pane.setAttribute('aria-label',label);
    const button=pane.button=action(label,()=>show(key));
    button.className='';
    button.setAttribute('aria-controls',pane.id);
    button.disabled=(!list && ['columns','queries'].includes(key)) || (key==='forms' && !forms().length);
    nav.append(button);
  }
  const dict=panels.dictionaries=node('section','design-pane dict-panel');
  dict.id=id('dictionaries');
  dict.hidden=true;
  dict.button=action('数据字典'+(page.dictionaries?.length?' · '+page.dictionaries.length:''),()=>show('dictionaries'));
  dict.button.setAttribute('aria-controls',dict.id);
  heading.append(dict.button);
  const dictionaries=dictionaryEditor(root,dict,page,endpoints,show,changed,dictionaryId);
  root.replaceChildren(heading,nav,...Object.values(panels));
  const activeKey=Object.keys(panels).find(key=>id(key)===activePanel && !panels[key].button.disabled);
  show(activeKey || (list?'columns':forms().length?'forms':'operations'));

  function setting(box,model,key,caption,name,options,limit) {
    const update=value=>{
      if (!value.trim()) delete model[key];
      else model[key]=value;
      changed();
    };
    const label=name+' '+caption;
    const field=options ? choose(label,options,model[key] || '',update) : input(label,model[key],update,limit);
    box.append(labelled(caption,field));
    return field;
  }

  function fields(container, model, op) {
    const column=!op;
    const pagination=f=>op===list && (f.name===page.pageKey || f.name===page.sizeKey);
    const fields=model.filter(f=>!pagination(f));
    const redraw=(focus,expand=false)=>{
      container.replaceChildren();
      for (const f of fields) {
        const output=f.place==='output';
        const name=f.name;
        const fieldName=fields.some(other=>other!==f && other.name===name) ? f.place+' '+name : name;
        const toggle=check('显示 '+fieldName,f.visible,on=>{
          f.visible=on;
          changed();
        });
        toggle.firstChild.disabled=!output && f.required;
        const title=node('div','design-identity');
        const key=JSON.stringify([op?.id || '',column?'column':f.place,f.name]);
        const label=input(fieldName+' 显示名称',f.label,value=>rename(f,value,key));
        const caption=node('div','design-caption');
        caption.append(node('code','',name));
        if (column && f.name===page.rowKey) caption.append(node('span','key','行键'));
        if (!output && f.required) caption.append(node('span','required','必填'));
        if (!column) caption.append(muted(output?'详情':(f.place==='query' && op!==list?'查询 · ':'')+(f.options.length?'枚举':controlNames[f.kind])));
        title.append(caption,label);
        const {box,settings,more}=itemRow(fieldName,toggle,title,fields,f,(other,from=f)=>{
          move(model,fields,from,other);
          redraw(from);
          changed();
        },drag);
        if (column) {
          const row=node('div','grid');
          const width=input(name+' 列宽',f.width,value=>{
            if (!value) delete f.width;
            else f.width=Number(value);
            changed();
          });
          width.type='number';
          width.min='48';
          width.max='960';
          width.placeholder='自动';
          row.append(labelled('列宽 (px)',width));
          width.title='48 至 960 像素，留空自动调整';
          setting(row,f,'align','对齐方式',name,{'':'默认',start:'靠左',center:'居中',end:'靠右'});
          settings.append(row);
          const formats={'':'自动',text:'原始文本',badge:'徽章'};
          if (f.kind==='boolean') formats.boolean='是 / 否';
          if (['integer','number'].includes(f.kind)) formats.number='两位小数';
          setting(settings,f,'format','显示格式',name,formats);
        } else if (!output) {
          if (!f.options.length && ['string','textarea'].includes(f.kind)) {
            settings.append(labelled('控件',choose(fieldName+' 控件',{string:'单行文本',textarea:'多行文本'},f.kind,v=>{
              f.kind=v;
              caption.lastChild.textContent=controlNames[v];
              changed();
            })));
            settings.lastChild.dataset.textControl='';
          }
          if (f.kind!=='date' || f.options.length) setting(settings,f,'placeholder','占位提示',fieldName,null,120);
          setting(settings,f,'help','帮助文字',fieldName,null,240);
        }
        if (!f.writeOnly && f.kind!=='password') {
          const source=dictionaries.bind(f,fields,fieldName);
          settings.append(source);
          source.refresh();
        }
        settings.append(action('恢复字段默认值',()=>{
          for (const key of ['width','align','format','placeholder','help','customLabel','dictionary','dependsOn']) delete f[key];
          f.visible=true;
          if (f.kind==='textarea') f.kind='string';
          f.label=page.originals?.[key] ?? f.name;
          redraw(f,true);
          changed();
        }));
        container.append(box);
        if (focus===f) {
          if (expand) more.click();
          label.focus();
        }
      }
      if (!fields.length) container.append(muted('没有可配置的查询条件。'));
    };
    redraw();
  }
  if (list) {
    fields(panels.columns,page.columns);
    const more=node('details','grid-tools');
    more.append(node('summary','','数据联动 · 排序、详情、批量与图片'));
    const opts={...page.interactions};
    const set=(key,value)=>{
      if(value.trim())opts[key]=value.trim();else delete opts[key];
      if(Object.keys(opts).length)page.interactions={...opts};else delete page.interactions;
      changed();
    };
    const text=(k,name,placeholder)=>{
      const control=input(name,opts[k],v=>set(k,v),200);
      control.placeholder=placeholder;
      more.append(labelled(name,control));
    };
    text('sort','排序参数','例如 sort');
    text('direction','方向参数','例如 direction · asc / desc');
    text('detail','详情链接参数','例如 id');
    more.append(labelled('详情历史记录',choose('详情历史记录',{'':'新增记录',replace:'替换当前记录'},opts.detailHistory || '',v=>set('detailHistory',v))));
    const options=Object.fromEntries(all.filter(op=>op.kind==='delete' && !op.fields.length).map(op=>[op.id,op.label+' · '+op.id]));
    more.append(labelled('批量删除接口',choose('批量删除接口',{'':'关闭',...options},opts.bulk || '',v=>set('bulk',v))));
    text('bulkPath','后端批量路径','可选 · POST /products/batch-delete');
    more.append(labelled('回退并发数',choose('回退并发数',{'':'顺序',2:'2',3:'3',4:'4',5:'5',6:'6'},opts.workers || '',v=>set('workers',v))));
    const strings=all.filter(op=>['create','edit'].includes(op.kind)).flatMap(op=>op.fields).filter(f=>f.place==='body' && ['string','textarea'].includes(f.kind) && !f.writeOnly && !f.options.length && !f.dictionary);
    more.append(labelled('图片地址字段',choose('图片地址字段',{'':'关闭',...Object.fromEntries(strings.map(f=>[f.name,f.label+' · '+f.name]))},opts.field || '',v=>set('field',v))));
    text('upload','上传接口','/uploads · POST');
    text('name','文件参数','file');
    text('result','上传响应路径','例如 data.url');
    more.append(muted('批量接口接收 {ids}，可返回 {failed} 失败键数组。未配置时逐条提交。图片使用 FormData，已有请求适配器需支持 multipart。预览只使用模拟数据。'));
    panels.columns.prepend(more);
    const filters=node('div','design-fields');
    panels.queries.append(filters);
    fields(filters,list.fields,list);
    if (page.pageKey || page.sizeKey) panels.queries.append(muted('分页参数 '+[page.pageKey,page.sizeKey].filter(Boolean).join('、')+' 由表格自动传入。'));
    const queryButton=action('配置查询按钮',()=>{show('operations'); openButton(list);});
    panels.queries.append(queryButton);
  }

  let form=forms().find(op=>op.id===formId) || forms()[0];
  const renderForm=()=>{
    if (!form) return;
    const select=choose('配置表单',{},'',()=>{ form=forms()[select.selectedIndex]; renderForm(); panels.forms.querySelector('select').focus(); });
    for (const op of forms()) select.add(new Option(op.label+' · '+op.id,op.id, false,op===form));
    const target=node('div','design-fields');
    panels.forms.replaceChildren(labelled('配置表单',select));
    if (!active(form) || form.hidden) panels.forms.append(muted('此操作未启用或已隐藏。请在「操作按钮」中显示。'));
    panels.forms.append(target);
    fields(target,form.fields,form);
  };
  renderForm();

  const triggers=new Map();
  function openButton(op) {
    const btn=triggers.get(op);
    if (btn.getAttribute('aria-expanded')==='false') btn.click();
    btn.focus();
  }
  function buttons(focus) {
    const panel=panels.operations;
    panel.replaceChildren();
    panel.append(muted(batch?'取消勾选会隐藏按钮。接口选择由批次清单管理。':'勾选要生成的操作。展开设置可单独隐藏按钮并保留映射。'));
    for (const [title,items] of [
      ['查询',list?[list]:[]],
      ['工具栏',all.filter(op=>op!==list && !op.path.includes('{'))],
      ['行操作',all.filter(op=>op.path.includes('{'))]
    ]) {
      if (!items.length) continue;
      const group=node('div','design-fields');
      group.append(node('strong','',title));
      panel.append(group);
      for (const op of items) {
        const name=op.id;
        const toggle=check((batch?'显示按钮 ':'启用 ')+name,batch?!op.hidden:active(op),value=>{
          if (batch) {
            if (value) delete op.hidden;
            else op.hidden=true;
          } else if (value) selected.add(op);
          else selected.delete(op);
          counter(); renderForm(); changed();
        });
        toggle.firstChild.disabled=batch && op===list;
        const info=node('div','design-identity');
        const caption=node('div','design-caption');
        caption.append(node('b','method '+op.method,op.method),node('code','',op.path));
        const label=input(name+' 按钮文字',op.label,value=>{
          rename(op,value,JSON.stringify([op.id,'label']));
          if (form) panels.forms.querySelector('select').options[forms().indexOf(op)]?.replaceChildren(value+' · '+name);
        });
        info.append(caption,label);
        const {box,settings,more}=itemRow(name,toggle,info,items,op,(other,from=op)=>{
          move(all,items,from,other);
          renderForm(); buttons(from); changed();
        },drag);
        triggers.set(op,more);
        const location=op.path.includes('{') ? ' · 行键 '+page.rowKey : '';
        const type=node('strong','',kinds[op.kind]+location);
        settings.append(type,node('code','route',name));
        if (!batch && op!==list) {
          const hidden=muted('已隐藏');
          hidden.hidden=!op.hidden;
          caption.append(hidden);
          const visible=check(name+' 显示按钮',!op.hidden,value=>{
            hidden.hidden=value;
            if (value) delete op.hidden;
            else op.hidden=true;
            counter(); renderForm(); changed();
          });
          visible.append('显示按钮');
          settings.append(visible);
        }
        setting(settings,op,'variant','按钮样式',name,variants);
        if (op!==list) {
          settings.append(labelled('确认提示',input(name+' 确认提示',op.confirm,v=>{op.confirm=v; changed();})));
          if (op.kind!=='detail' || op.fields.some(f=>f.place!=='output')) setting(settings,op,'submitLabel','提交按钮文字',name,null,80);
          if (op.kind==='detail') settings.append(labelled('详情路径',input(name+' 详情路径',op.result,v=>{op.result=v; changed();})));
          if (op.method!=='GET') {
            settings.append(labelled('成功后',choose(name+' 成功后',{refresh:'刷新当前列表',none:'保留当前内容'},op.after,v=>{op.after=v;changed();})));
            const event=setting(settings,op,'successEvent','成功事件',name,null,80);
            event.placeholder='members:created';
            event.title='可选，格式为 members:created，小写字母开头，可用数字和短横线';
            event.pattern='[a-z][a-z0-9\\-]*:[a-z][a-z0-9\\-]*';
            const types={action:'自定义操作'};
            if (!location && op.method==='POST') types.create='新增';
            if (location && ['PUT','PATCH'].includes(op.method)) types.edit='编辑';
            if (Object.keys(types).length>1) settings.append(labelled('操作类型',choose(name+' 类型',types,op.kind,v=>{
              op.kind=v; type.textContent=kinds[v]+location; changed();
            })));
          }
          if (op.fields.length) settings.append(action('配置表单字段',()=>{
            form=op; renderForm(); show('forms'); panels.forms.querySelector('select').focus();
          }));
        }
        group.append(box);
        if (focus===op) label.focus();
      }
    }
  }
  buttons();
  for (const button of root.querySelectorAll('.expand')) {
    if (expanded.has(button.getAttribute('aria-label'))) button.click();
  }
  if (!batch) return;
  const error=node('div','warning');
  error.setAttribute('role','alert');
  error.hidden=true;
  root.oninput=()=>{error.hidden=true;};
  root.append(error);
  return function validDesign(message) {
    const invalid=root.querySelector('.design-item input:invalid,.dict-panel:not([hidden]) :invalid');
    if (invalid) {
      const pane=invalid.closest('.design-pane');
      if (pane.hidden) show(Object.keys(panels).find(key=>panels[key]===pane));
      if (invalid.closest('.design-options')?.hidden) invalid.closest('.design-item').querySelector('.expand').click();
      invalid.reportValidity();
      return false;
    }
    const missing=all.find(op=>!op.label.trim())?.id || [...page.columns,...all.flatMap(op=>op.fields)].find(f=>!f.label.trim())?.name;
    const problem=all.every(op=>op.hidden) ? '请至少保留一项可用操作' :
      list && !page.columns.some(f=>f.visible) ? '请至少显示一列表格字段' :
      missing ? '请填写显示名称 · '+missing : message;
    if (problem) {
      error.textContent=problem;
      error.hidden=false;
      error.scrollIntoView({block:'nearest'});
      return false;
    }
    return true;
  };
}
