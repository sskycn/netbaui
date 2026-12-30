import {node,action,post} from './controls.js';

export async function gallery({items,q,tree,review,insert,fail,notice,signal}){
  const picker=node('input','');
  picker.type='file';
  picker.hidden=true;
  picker.accept='.jpg,.jpeg,.png,.webp,.gif,.avif,.ico,.svg,.otf,.ttf,.woff,.woff2';
  let target;
  picker.onchange=async()=>{
    const file=picker.files[0];
    if(!file)return;
    picker.value='';
    if(file.size>4*1024*1024)return notice('资源超过 4 MiB','warning');
    const to=target?.entry || tree.assets+'/'+file.name;
    const digest=target?.digest;
    try{
      const reader=new FileReader();
      const data=await new Promise((resolve,reject)=>{
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(file);
      });
      if(!signal.aborted)await review({kind:'asset',to,digest,data});
    }catch(e){fail(e);}
  };
  items.append(picker,action('＋ 导入素材',()=>{target=null;picker.click();}),node('p','hint','导入到 '+tree.assets+'/ · 单个文件不超过 4 MiB。仅统计已保存的静态引用。'));
  const uses=await post('work/uses',{},signal);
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
    const {image,digest}=await post('work/read',{entry},signal);
    if(signal.aborted)return;
    const preview=card.firstChild;
    if(image.startsWith('data:image/')){
      const img=node('img','');
      img.alt=entry;
      img.src=image;
      preview.prepend(img);
    }else{
      const face=new FontFace('sample-'+fonts.length,'url("'+image+'")');
      fonts.push(face);
      document.fonts.add(face);
      const label=node('strong','','Aa 字');
      label.style.fontFamily=face.family;
      preview.prepend(label);
    }
    card.append(action('替换',()=>{target={entry,digest};picker.click();}));
  }
  for(const f of tree.files){
    if(!f.mime || f.dir || !f.entry.toLowerCase().includes(q))continue;
    const card=node('div','asset');
    card.dataset.entry=f.entry;
    const b=action(f.entry.split('/').at(-1),()=>insert(f));
    insert(f,b);
    b.title=f.entry;
    const refs=uses[f.entry] || [];
    const info=node('small','',Math.ceil(f.size/1024)+' KB · '+(refs.length?refs.length+' 处引用':'未发现引用'));
    info.title=refs.join('\n');
    card.append(b,info);
    items.append(card);
    observer.observe(card);
  }
}
