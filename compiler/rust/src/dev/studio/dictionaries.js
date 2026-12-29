// The dictionary panel and individual field controls edit the same page draft.
import { action, check, choose, labelled, node } from './controls.js';

const types={string:'文本',integer:'整数',number:'数字',boolean:'布尔值'};
const typeOf=f=>['integer','number','boolean'].includes(f.kind) ? f.kind : 'string';
const accepts=(d,f)=>typeOf(f)===d.kind || typeOf(f)==='number' && d.kind==='integer';
const linked=d=>d.remote ? !!d.remote.parameter || d.remote.path.includes('{') : d.items?.some(item=>item.parent!=null);
const hint=s=>node('span','muted',s);
function input(label,value,update,placeholder='',limit=160) {
  const el=node('input','nb-input nb-input-sm');
  el.setAttribute('aria-label',label);
  el.value=value ?? '';
  el.placeholder=placeholder;
  el.maxLength=limit;
  el.oninput=()=>update(el.value);
  return el;
}
function assign(field,d) {
  delete field.dependsOn;
  if (d) field.dictionary=d.id;
  else delete field.dictionary;
}

export function dictionaryEditor(root,panel,page,endpoints,show,changed,dictionaryId) {
  let current=page.dictionaries?.find(d=>d.id===dictionaryId),refreshLinks;
  const sources=()=>page.dictionaries || [];
  const find=id=>sources().find(d=>d.id===id);
  const groups=()=>[
    ['表格列',page.columns],
    ...page.operations.map(op=>[op.kind==='list'?'查询条件':op.label+' · '+op.id,
      op.fields.filter(f=>op.kind!=='list' || (f.name!==page.pageKey && f.name!==page.sizeKey))])
  ];
  const bindings=()=>groups().flatMap(([title,fields])=>fields.map(f=>({f,title,fields})))
    .filter(({f})=>!f.writeOnly && f.kind!=='password');
  const users=d=>bindings().filter(({f})=>f.dictionary===d.id);
  const update=()=>{
    panel.button.textContent='数据字典'+(sources().length?' · '+sources().length:'');
    changed();
  };
  function parentField(f,fields,caption) {
    const available=fields.filter(other=>other!==f && other.place===f.place && !other.writeOnly &&
      other.kind!=='password' && (f.place==='output' || other.visible));
    const items=Object.fromEntries(available.map(p=>[p.name,p.label+' · '+p.name]));
    const select=choose(caption+' 上级字段',{'':'请选择上级字段',...items},f.dependsOn || '',value=>{
      if (value) f.dependsOn=value;
      else delete f.dependsOn;
      update();
    });
    select.required=true;
    return labelled('上级字段',select);
  }
  function bind(field,fields,name) {
    const container=node('div','dictionary-binding');
    container.refresh=()=>{
      const d=find(field.dictionary);
      const items=Object.fromEntries(sources().filter(d=>accepts(d,field)).map(d=>[d.id,d.name]));
      const select=choose(name+' 数据字典',{'':'按接口定义',...items},field.dictionary || '',value=>{
        assign(field,find(value));
        container.refresh();
        container.querySelector('select').focus();
        update();
      });
      const row=node('div','line');
      const fromEnum=field.options.length || field.kind==='boolean';
      const open=action(d?'编辑字典':fromEnum?'从枚举创建':'新建字典',()=>{
        if (d) current=d;
        else add(field);
        show('dictionaries');
        panel.querySelector('input')?.focus();
      });
      open.setAttribute('aria-label',name+' '+open.textContent);
      row.append(node('strong','','数据字典'),open);
      container.replaceChildren(row,select);
      if (d && linked(d)) container.append(parentField(field,fields,name));
      const caption=container.closest('.design-item')?.querySelector('.design-caption');
      if (caption) {
        caption.querySelector('.dict-tag')?.remove();
        if (d) caption.append(node('span','dict-tag',d.name));
      }
      const control=container.closest('.design-options')?.querySelector('[data-text-control]');
      if (control) control.hidden=!!d;
    };
    return container;
  }
  function add(field) {
    let index=1;
    while (find('dict'+index) || sources().some(d=>d.name==='字典 '+index)) index++;
    const kind=field ? typeOf(field) : 'string';
    const values=field?.options.length ? field.options : kind==='boolean' ? [true,false] : [];
    const name=field?.label && !sources().some(d=>d.name===field.label) ? field.label : '字典 '+index;
    current={id:'dict'+index,name,kind,items:values.map(value=>({value,label:typeof value==='boolean' ? value?'是':'否' : String(value)}))};
    (page.dictionaries ??=[]).push(current);
    if (field) assign(field,current);
    update();
    render();
  }
  function render() {
    const focused=panel.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    const create=action('＋ 新建字典',()=>{add(); panel.querySelector('input')?.focus();});
    const title=node('div','line');
    title.append(node('strong','','字典与关联接口'),create);
    panel.replaceChildren(title);
    if (!sources().includes(current)) current=sources()[0];
    if (!current) {
      panel.append(hint('新建固定选项或关联 GET 接口，供本页多处复用。也可展开字段，从接口枚举创建字典。'));
      return;
    }
    const d=current;
    const picker=choose('当前字典',Object.fromEntries(sources().map(s=>[s.id,s.name])),d.id,id=>{
      current=find(id);render();panel.querySelector('select').focus();
    });
    const name=input('字典名称',d.name,value=>{d.name=value;picker.selectedOptions[0].text=value;update();},'字典名称',80);
    name.required=true;
    const grid=node('div','grid');
    const mode=choose('选项来源',{local:'固定选项',remote:'关联接口'},d.remote?'remote':'local',value=>{
      if ((d.remote || d.items?.length) && !window.confirm('切换来源会清空当前选项配置。继续吗？')) {
        mode.value=d.remote?'remote':'local'; return;
      }
      if (value==='remote') {
        delete d.items;
        d.remote={path:'',rows:'',valueKey:'id',labelKey:'name'};
      } else {
        delete d.remote;
        d.items=[];
      }
      for (const {f} of users(d)) delete f.dependsOn;
      update();render();
    });
    const type=choose('值类型',types,d.kind,value=>{
      d.kind=value;
      update();render();
    });
    type.disabled=!!(users(d).length || d.items?.length || d.remote?.operation);
    grid.append(labelled('选项来源',mode),labelled('值类型',type));
    panel.append(picker,labelled('字典名称',name),grid);
    if (d.remote) remote(d);
    else local(d);
    const links=node('div','dict-links');
    panel.append(links);
    function drawLinks() {
      links.replaceChildren(node('strong','','绑定字段 · '+users(d).length));
      const choices=bindings().filter(({f})=>accepts(d,f) && (!f.dictionary || f.dictionary===d.id));
      if (!choices.length) links.append(hint('没有同类型的可用字段。'));
      for (const {f,fields,title} of choices) {
        const caption=title+' · '+f.name+(fields.some(p=>p!==f && p.name===f.name)?' · '+f.place:'');
        const row=check('绑定 '+caption,!!f.dictionary,on=>{
          assign(f,on?d:null);
          update();
          const index=choices.findIndex(item=>item.f===f);
          render();
          panel.querySelectorAll('.dict-links input')[index]?.focus();
        });
        row.append(caption);
        links.append(row);
        if (f.dictionary && linked(d)) links.append(parentField(f,fields,caption));
      }
      type.disabled=!!(users(d).length || d.items?.length || d.remote?.operation);
    }
    refreshLinks=drawLinks;
    drawLinks();
    const remove=action('删除字典',()=>{
      const linked=users(d);
      if (linked.length && !window.confirm('删除字典将解除 '+linked.length+' 个字段的绑定。继续吗？')) return;
      for (const {f} of linked) assign(f,null);
      page.dictionaries.splice(page.dictionaries.indexOf(d),1);
      if (!page.dictionaries.length) delete page.dictionaries;
      update();render();panel.querySelector('button').focus();
    });
    remove.classList.add('dict-delete');
    panel.append(remove);
    if (focused) {
      const controls=panel.querySelectorAll('[aria-label]');
      Array.from(controls).find(el=>el.getAttribute('aria-label')===focused)?.focus({preventScroll:true});
    }
  }

  function dependency(d,before) {
    if (!!linked(d)===before) return;
    if (!linked(d)) for (const {f} of users(d)) delete f.dependsOn;
    refreshLinks();
  }

  function local(d) {
    const items=d.items ??= [];
    const cascade=check('按上级值筛选',!!linked(d),on=>{
      for (const item of items) {
        if (on) item.parent='';
        else delete item.parent;
      }
      if (!on) for (const {f} of users(d)) delete f.dependsOn;
      update();render();
    });
    cascade.append('按上级值筛选');
    cascade.firstChild.disabled=!items.length;
    const add=action('＋ 添加选项',()=>{
      const item={value:d.kind==='boolean'?false:'',label:''};
      if (linked(d)) item.parent='';
      items.push(item);
      update();render();
      panel.querySelectorAll('.dict-item').item(items.length-1).querySelector('input,select').focus();
    });
    add.disabled=items.length>=500;
    const line=node('div','line');
    line.append(cascade,add);
    panel.append(line);
    if (!items.length) panel.append(hint('添加选项，填写接口值和显示名称。'));
    else {
      const titles=node('div','dict-labels');
      if (linked(d)) panel.append(hint('上级值填写接口原值，例如 0 或 false。'));
      if (linked(d)) titles.append(hint('上级值'));
      titles.append(hint('接口值'),hint('显示名称'),node('span',''));
      panel.append(titles);
    }
    for (const [i,item] of items.entries()) {
      const row=node('div','dict-item');
      const field=(key,caption)=>{
        const label='选项 '+(i+1)+' '+caption;
        if (key==='value' && d.kind==='boolean') return choose(label,{true:'true',false:'false'},String(item.value),v=>{item.value=v==='true';update();});
        const numeric=key==='value' && ['number','integer'].includes(d.kind);
        const el=input(label,item[key],v=>{item[key]=numeric && v!==''?Number(v):v;update();},caption,key==='label'?160:256);
        el.required=true;
        if (numeric) {el.type='number';el.step=d.kind==='integer'?'1':'any';}
        return el;
      };
      if (linked(d)) row.append(field('parent','上级值'));
      const remove=action('×',()=>{
        items.splice(i,1);
        if (!items.length) for (const {f} of users(d)) delete f.dependsOn;
        update();render();
      });
      remove.setAttribute('aria-label','移除选项 '+(i+1));
      row.append(field('value','接口值'),field('label','显示名称'),remove);
      panel.append(row);
    }
  }

  function remote(d) {
    const r=d.remote;
    const available=endpoints.find(ep=>ep.id===r.operation);
    const sources=Object.fromEntries(endpoints.map(ep=>[ep.id,'GET '+ep.path+' · '+ep.id]));
    if (r.operation && !available) sources[r.operation]='已保存 · '+r.operation;
    const select=choose('关联 GET 接口',{'':'自定义 GET 路径',...sources},r.operation || '',value=>{
      const ep=endpoints.find(ep=>ep.id===value);
      if (!ep) delete r.operation;
      else {
        const bound=users(d).length>0;
        const values=ep.columns.filter(([,type])=>!bound || type===d.kind || (d.kind==='number' && type==='integer'));
        if (!values.length) {
          select.value=r.operation || '';
          hintBox.textContent='接口没有匹配的值类型，请先解除当前字段绑定。';
          return;
        }
        const [valueKey,kind]=values.find(([key])=>key==='id') || values[0];
        if (!bound) d.kind=kind;
        const label=ep.columns.find(([n])=>['name','title','label'].includes(n)) || ep.columns.find(([n])=>n!==valueKey) || ep.columns[0];
        Object.assign(r,{operation:ep.id,path:ep.path,rows:ep.rows,valueKey,labelKey:label[0]});
        const required=ep.query.find(([,required])=>required);
        if (required) r.parameter=required[0];
        else delete r.parameter;
      }
      if (!linked(d)) for (const {f} of users(d)) delete f.dependsOn;
      update();render();
    });
    const hintBox=hint(endpoints.length ? '预览只用模拟选项。生成后通过项目请求适配器读取 GET 接口。' :
      '预览只用模拟选项。重新导入或同步文档，可从文档中选择 GET 列表接口。');
    if (r.operation && endpoints.length && !available) hintBox.textContent='原关联接口已不可用。请重新选择接口或切换到自定义路径。';
    panel.append(labelled('关联 GET 接口',select),hintBox);
    const text=(key,caption,placeholder)=>{
      const field=input(caption,r[key],value=>{
        const was=!!linked(d);
        if (key==='parameter' && !value) delete r[key];
        else r[key]=value;
        update();
        dependency(d,was);
      },placeholder,key==='path'?2048:256);
      field.required=!['rows','parameter'].includes(key);
      field.readOnly=!!r.operation;
      return field;
    };
    panel.append(labelled('GET 路径',text('path','GET 路径','/departments')),
      labelled('列表路径',text('rows','选项列表路径','根数组留空，如 data.items')));
    const keys=node('div','grid');
    for (const [key,label] of [['valueKey','值字段'],['labelKey','名称字段']]) {
      const choices=available?.columns.filter(([,kind])=>key==='labelKey' || !users(d).length || kind===d.kind || d.kind==='number' && kind==='integer');
      const control=choices ? choose(label,Object.fromEntries(choices.map(([name])=>[name,name])),r[key],v=>{
        r[key]=v;
        if (key==='valueKey' && !users(d).length) d.kind=choices.find(([n])=>n===v)[1];
        update();render();
      }) :
        text(key,label,key==='valueKey'?'id':'name');
      control.required=true;
      if (choices && !control.value) hintBox.textContent='接口字段已变化，请重新选择值字段和名称字段。';
      keys.append(labelled(label,control));
    }
    panel.append(keys);
    if (available) {
      const required=available.query.filter(([,required])=>required);
      if (required.length>1) panel.append(hint('此接口需要多个必填参数。请选择只需一个上级值的接口。'));
      const params=Object.fromEntries(available.query.map(([name])=>[name,name]));
      const param=choose('上级参数',{'':'无联动',...params},r.parameter || '',v=>{
        if (v) r.parameter=v;
        else delete r.parameter;
        if (!linked(d)) for (const {f} of users(d)) delete f.dependsOn;
        update();render();
      });
      param.disabled=!!required.length && required[0][0]===r.parameter;
      panel.append(labelled('上级参数',param));
    } else {
      panel.append(labelled('上级参数',text('parameter','上级参数','如 regionId，留空不联动')));
      if (!r.operation) panel.append(hint('上级值可用查询参数传递，也可写在路径中，如 /regions/{id}/cities。'));
    }
  }
  function showFields() {
    for (const box of root.querySelectorAll('.dictionary-binding')) box.refresh();
  }
  return {render,bind,showFields};
}
