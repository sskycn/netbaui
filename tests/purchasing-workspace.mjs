import {expect} from '@playwright/test';
import {readFileSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {root} from '../compiler/src/native.mjs';

// Only static layout is supplied. Drag the native detail table and configure
// the controller through the same fields that a Studio user edits.
export async function author(page,studio,cwd){
  const dir=join(root,'examples/applications/purchasing/src/pages');
  for(const file of ['desk.css','login.html'])copyFileSync(join(dir,file),join(cwd,'src/pages',file));
  await page.goto(studio+'workbench');
  const frame=page.frameLocator('#canvas');
  await expect(frame.locator('button')).toHaveText('Start');
  await page.locator('[data-mode=code]').click();
  const layout=readFileSync(join(dir,'index.html'),'utf8')
    .replace('<table id="lines" class="nb-table" aria-label="单据明细"></table>\n','')
    .replace('<script type="module" src="./index.html.data.js"></script>','');
  await page.locator('#code').fill(layout);
  await page.locator('[data-mode=design]').click();
  await expect(frame.locator('#line-slot')).toBeVisible();
  await page.locator('#items').getByRole('button',{name:'明细表',exact:true}).dragTo(frame.locator('#line-slot'));
  const table=frame.locator('#line-slot table');
  await expect(table).toHaveCount(1);
  const field=page.locator('#inspect').getByLabel('ID',{exact:true});
  await field.fill('lines');
  await field.press('Tab');
  await expect(frame.locator('#lines')).toHaveCount(1);
  await page.locator('#data-center').click();
  await page.locator('.data-settings').evaluate(editor=>{
    const click=(text,scope=editor)=>{
      const el=[...scope.querySelectorAll('button')].find(b=>b.textContent===text);
      if(!el || el.disabled)throw new Error('Missing control '+text);
      el.click();
    };
    const set=(name,value,scope=editor)=>{
      const el=scope.querySelector('[aria-label="'+name+'"]');
      if(!el)throw new Error('Missing field '+name);
      el.value=value;
      if(el.value!==String(value))throw new Error(name+' cannot accept '+value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
    };
    function create(type,fields,extra=()=>{}){
      click('+ '+type,document.querySelector('.data-index'));
      for(const [k,v] of Object.entries(fields))set(k,v);
      const id=fields.目标元素;
      if(id && !editor.querySelector('h3')?.textContent.startsWith(id+' · '))throw new Error('Wrong target in heading '+id);
      extra();
      click('保留并继续');
      const error=document.querySelector('#content .error')?.textContent;
      if(error)throw new Error(JSON.stringify(fields)+' '+error);
    }
    for(const [name,v] of Object.entries({doc:{},rows:[],person:'',note:'',selected:'',mode:'',search:'',offset:0,limit:'50',state:''})){
      create('数据源',{数据源名称:name,数据类型:'state',默认值:JSON.stringify(v)});
    }
    function api(name,path,params,body,manual=false){
      create('数据源',{数据源名称:name,数据类型:'api',请求方法:body?'POST':'GET',接口路径:'/api/'+path,
        请求时机:manual || body?'manual':'auto',路径和查询:JSON.stringify(params || {}),'JSON 请求体':JSON.stringify(body || {}),...(name==='list'?{分页参数:'offset'}:{})});
    }
    api('catalog','catalog');
    api('people','people');
    api('list','applications',{q:'$search',status:'$state',limit:'$limit',offset:'$offset'});
    api('fresh','start',null,null,true);
    api('load','detail',{id:'$selected'},null,true);
    const base={id:'$doc.id',version:'$doc.version',mode:'$mode'};
    api('write','applications',null,{...base,approver:'$person',lines:'$rows'});
    api('decide','applications',null,{...base,note:'$note'});
    function bind(id,source,kind,path='',fields={},extra){
      create('绑定',{目标元素:id,绑定数据源:source,绑定方式:kind,绑定路径:path,...fields},extra);
    }
    bind('lines','rows','details','',{行变更通知:'on'},()=>{
      function col(name,title,kind,values){
        click('添加明细列');
        const row=[...editor.querySelectorAll('[aria-label="列字段名"]')].at(-1).closest('details');
        for(const [k,v] of Object.entries({列字段名:name,列标题:title,列类型:kind,必填:'on',...values}))set(k,v,row);
      }
      col('product','商品','string',{选项数据源:'catalog',跨行唯一:'on'});
      col('qty','数量','integer',{最小值:'1',最大值:'999999'});
      col('price','单价','decimal',{计算方式:'lookup',来源字段:'product',第二字段:'price',快照差异字段:'priceChange'});
      col('amount','金额','decimal',{计算方式:'multiply',来源字段:'qty',第二字段:'price',计算精度:'2',合计:'on'});
    });
    bind('person','people','options','',{值字段:'name',显示字段:'name'});
    for(const [id,source] of Object.entries({person:'person',note:'note',query:'search',offset:'offset',limit:'limit',state:'state'}))bind(id,source,'value');
    for(const [id,path] of Object.entries({owner:'owner',status:'status',assigned:'approver',feedback:'note',amount:'total'}))bind(id,'doc','text',path);
    bind('edit','doc','show','canEdit');
    bind('review','doc','show','canEdit',{等于时显示:'false'});
    bind('decision','doc','show','canDecide');
    bind('history','doc','table','history',{列字段:'version,actor,action,note','列标题 · version':'版本','列标题 · actor':'处理人','列标题 · action':'动作','列标题 · note':'意见',表内搜索:'off',表内分页:'off',表格文案:'zh'});
    bind('items','doc','table','lines',{列字段:'name,qty,price,amount','列标题 · name':'商品','列标题 · qty':'数量','列标题 · price':'单价','列标题 · amount':'金额',表内搜索:'off',表内分页:'off',表格文案:'zh'});
    bind('requests','list','table','items',{列字段:'owner,approver,status,total,id','列标题 · owner':'申请人','列标题 · approver':'审批人','列标题 · status':'状态','列标题 · total':'金额','列标题 · id':'申请编号',主表选中行写入:'selected',表内搜索:'off',表内分页:'off',表格文案:'zh'});
    bind('count','list','text','count');
    bind('sum','list','text','total');
    for(const [id,src] of Object.entries({'session-error':'catalog','update-error':'write','decision-error':'decide','open-error':'load'}))bind(id,src,'error');
    function event(id,on,steps){
      create('事件',{目标元素:id,触发事件:on,并发策略:'ignore',互斥区域:'desk'},()=>{
        steps.forEach(([kind,target,arg],i)=>{
          if(i)click('添加执行动作');
          const el=editor.querySelectorAll('.step-line')[i];
          set('动作',kind,el);
          set('目标数据源',target,el);
          if(arg!=null)set('动作值',arg,el);
        });
      });
    }
    event('prices','click',[['refresh','catalog']]);
    const fill=[['set','doc','$result'],['set','rows','$result.lines'],['set','person','$result.approver'],['set','note','$result.note']];
    for(const [id,api] of [['desk','fresh'],['new','fresh'],['open','load']]){
      event(id,id==='desk'?'load':'click',[...(id==='open'?[['refresh','catalog']]:[]),['refresh',api],...fill]);
    }
    for(const mode of ['draft','submit','approve','reject']){
      event(mode,'click',[['set','mode',mode],['request',['draft','submit'].includes(mode)?'write':'decide'],...fill,['refresh','list']]);
    }
  });
  await page.locator('#actions .primary').click();
  await expect(page.locator('#modal')).not.toBeVisible();
  await page.locator('#save').click();
  await page.locator('#actions .primary').click();
  await expect(page.locator('#modal')).not.toBeVisible();
  const generated=join(cwd,'src/pages/index.html.data.js');
  await expect(page.locator('#dirty')).toHaveText('已保存');
  expect(readFileSync(generated,'utf8')).toBe(readFileSync(join(dir,'index.html.data.js'),'utf8'));
  await page.locator('#build').click();
  await expect(page.locator('#log')).toContainText('构建完成');
}
