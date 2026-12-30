import {node,action,choose,post} from './controls.js';
import {data,convert} from './images.js';

const thumbs=new Map(),indexes=new WeakMap();
async function thumbnail(image,digest){
  const img=node('img','');
  img.src=image;
  await img.decode();
  const canvas=node('canvas','');
  const scale=Math.min(1,240/img.naturalWidth,160/img.naturalHeight);
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  if(thumbs.size>=64)thumbs.delete(thumbs.keys().next().value);
  const thumb=canvas.toDataURL();
  thumbs.set(digest,thumb);
  return thumb;
}

export async function gallery({items,q,tree,review,insert,fail,notice,signal,ask,field}){
  const picker=node('input','');
  picker.type='file';
  picker.multiple=true;
  picker.hidden=true;
  picker.accept='.jpg,.jpeg,.png,.webp,.gif,.avif,.ico,.svg,.otf,.ttf,.woff,.woff2';
  let target;
  picker.onchange=async()=>{
    const files=Array.from(picker.files);
    picker.value='';
    if(!files.length)return;
    if(files.length>32 || files.some(f=>f.size>4*1024*1024) || files.reduce((a,f)=>a+f.size,0)>11*1024*1024)return notice('每批最多 32 个文件，单个不超过 4 MiB，合计不超过 11 MiB','warning');
    try{
      const dest=target;
      const updates=await Promise.all(files.map(async f=>({to:dest?.entry || tree.assets+'/'+f.name,digest:dest?.digest,data:await data(f)})));
      if(!signal.aborted)await review(updates.length===1?{kind:'asset',...updates[0]}:{kind:'assets',items:updates});
    }catch(e){fail(e);}
  };
  const filter=choose('素材类别',{all:'全部素材',image:'图片',svg:'SVG 图标',font:'字体',repeat:'重复内容',unused:'未发现引用'},'all',()=>{
    for(const card of items.querySelectorAll('.asset'))card.hidden=filter.value!=='all' && !card.dataset.types.split(' ').includes(filter.value);
  });
  items.append(picker,action('＋ 导入素材',()=>{target=null;picker.multiple=true;picker.click();}),filter,node('p','hint','导入到 '+tree.assets+'/ · 单个文件不超过 4 MiB。仅统计已保存的静态引用。'));
  const index=indexes.get(tree) || await post('work/media',{},signal);
  if(signal.aborted)return;
  indexes.set(tree,index);
  const {uses,hashes}=index;
  const duplicates=new Map(),variants=new Map();
  for(const [path,digest] of Object.entries(hashes)){
    if(!duplicates.has(digest))duplicates.set(digest,[]);
    duplicates.get(digest).push(path);
    const match=/^(.*)-(\d+)w\.(webp|avif|jpeg)$/i.exec(path);
    if(match){
      const key=match[1]+'.'+match[3];
      if(!variants.has(key))variants.set(key,[]);
      variants.get(key).push([path,+match[2]]);
    }
  }
  const fonts=[];
  let reads=Promise.resolve();
  const observer=new IntersectionObserver(entries=>{
    for(const {target:card,isIntersecting} of entries){
      if(!isIntersecting)continue;
      observer.unobserve(card);
      reads=reads.then(()=>{if(!signal.aborted)return load(card);}).catch(e=>{if(!signal.aborted)fail(e);});
    }
  },{root:items,rootMargin:'120px'});
  signal.addEventListener('abort',()=>{
    observer.disconnect();
    for(const font of fonts)document.fonts.delete(font);
  },{once:true});
  async function load(card){
    const entry=card.dataset.entry;
    let digest=hashes[entry],image=thumbs.get(digest);
    if(!image)({image,digest}=await post('work/read',{entry},signal));
    if(signal.aborted)return;
    const preview=card.firstChild;
    if(image.startsWith('data:image/')){
      const img=node('img','');
      img.alt=entry;
      img.src=thumbs.get(digest) || await thumbnail(image,digest);
      preview.prepend(img);
      card.append(action('裁剪压缩',async()=>{
        try{
          const original=await post('work/read',{entry},signal);
          if(original.digest!==digest)throw new Error('图片已变化，请刷新');
          const full=node('img','');
          full.src=original.image;
          await convert(full,entry,ask,field,review,signal);
        }catch(e){if(!signal.aborted)fail(e);}
      }));
    }else{
      const face=new FontFace('sample-'+fonts.length,'url("'+image+'")');
      fonts.push(face);
      document.fonts.add(face);
      const label=node('strong','','Aa 字');
      label.style.fontFamily=face.family;
      preview.prepend(label);
    }
    card.append(action('替换',()=>{target={entry,digest};picker.multiple=false;picker.click();}));
  }
  for(const f of tree.files){
    if(!f.mime || f.dir || !f.entry.toLowerCase().includes(q))continue;
    const card=node('div','asset');
    card.dataset.entry=f.entry;
    const b=action(f.entry.split('/').at(-1),()=>insert(f));
    insert(f,b);
    b.title=f.entry;
    const refs=uses[f.entry] || [];
    const same=duplicates.get(hashes[f.entry]) || [];
    const type=f.mime.startsWith('font/')?'font':f.mime==='image/svg+xml'?'svg':'image';
    card.dataset.types=type+(!refs.length?' unused':'')+(same.length>1?' repeat':'');
    const info=node('small','',Math.ceil(f.size/1024)+' KB · '+(refs.length?refs.length+' 处引用':'未发现引用')+(same.length>1?' · 重复 '+(same.length-1):''));
    info.title=[...refs,...same.slice(0,16).filter(v=>v!==f.entry)].join('\n');
    card.append(b,info);
    if(type!=='font')for(const format of ['webp','avif','jpeg']){
      const group=variants.get(f.entry.replace(/\.[^.]+$/,'.'+format));
      if(group?.length>1 && group.every(([name])=>!/[,\s]/.test(name))){
        const list=group.sort((a,b)=>a[1]-b[1]);
        const button=action('响应式 '+format,()=>insert({...f,variants:list}));
        button.title=list.map(([entry])=>entry).join('\n');
        card.append(button);
      }
    }
    items.append(card);
    observer.observe(card);
  }
}
