import {choose,labelled,node} from './controls.js';

export function data(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
const int=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
const pair=n=>new Uint8Array([n>>>8,n]);
const bytes=s=>new TextEncoder().encode(s);
function box(type,...parts){
  const body=new Blob(parts);
  return new Blob([int(body.size+8),bytes(type),body]);
}
// A single opaque key frame in a primary AV1 image item. No audio,
// animation, metadata or alpha plane. Validate by decoding before review.
function avif(frame,w,h){
  const full=(type,...items)=>box(type,int(0),...items);
  const id=pair(1);
  const ftyp=box('ftyp',bytes('avif'),int(0),bytes('avifmif1miaf'));
  const properties=box('iprp',box('ipco',full('ispe',int(w),int(h)),full('pixi',new Uint8Array([3,8,8,8])),
    box('av1C',new Uint8Array([129,8,12,0]))),full('ipma',int(1),id,new Uint8Array([3,1,2,131])));
  const meta=offset=>full('meta',
    full('hdlr',int(0),bytes('pict'),new Uint8Array(13)),
    full('pitm',id),
    full('iloc',pair(0x4400),pair(1),id,pair(0),pair(1),int(offset),int(frame.length)),
    full('iinf',pair(1),box('infe',int(2<<24),id,pair(0),bytes('av01\0'))),
    properties);
  return new Blob([ftyp,meta(ftyp.size+meta(0).size+8),box('mdat',frame)],{type:'image/avif'});
}
async function encode(canvas,type,quality){
  let file=await new Promise(resolve=>canvas.toBlob(resolve,'image/'+type,quality));
  const {width,height}=canvas;
  if(file?.type!=='image/'+type && type==='avif' && globalThis.VideoEncoder){
    const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data;
    for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255)throw new Error('此 AVIF 编码器不支持透明像素，请选择 WebP');
    const config={codec:'av01.0.08M.08',width,height,framerate:1,bitrate:Math.max(30000,Math.round(width*height*quality*3)),latencyMode:'realtime'};
    if((await VideoEncoder.isConfigSupported(config)).supported){
      let packet,error;
      const encoder=new VideoEncoder({error:e=>{error=e;},output:chunk=>{
        packet=new Uint8Array(chunk.byteLength);
        chunk.copyTo(packet);
      }});
      const frame=new VideoFrame(canvas,{timestamp:0});
      try{
        encoder.configure(config);
        encoder.encode(frame,{keyFrame:true});
        await encoder.flush();
        if(error)throw error;
        file=avif(packet,width,height);
      }finally{
        frame.close();
        if(encoder.state!=='closed')encoder.close();
      }
    }
  }
  if(file?.type!=='image/'+type)throw new Error('当前浏览器不支持 '+type+' 编码，请更换格式');
  if(file.size>4*1024*1024)throw new Error('转换结果超过 4 MiB，请调整尺寸或压缩质量');
  const check=await createImageBitmap(file);
  const ok=check.width===width && check.height===height;
  check.close();
  if(!ok)throw new Error('无法验证转换结果');
  return data(file);
}
export async function convert(img,entry,ask,field,review,signal){
  await img.decode();
  const w=img.naturalWidth,h=img.naturalHeight;
  const info=[node('p','',entry+' · '+w+' × '+h+'。生成独立文件，动画仅导出静态帧。')];
  const format=choose('格式',{webp:'WebP',avif:'AVIF',jpeg:'JPEG'},'webp',()=>{});
  const size=field(w);
  info.push(labelled('格式',format),labelled('输出宽度（多个用逗号分隔）',size));
  function number(label,value,min,max){
    const el=field(value);
    el.type='number';
    el.min=min;
    el.max=max;
    info.push(labelled(label,el));
    return el;
  }
  const quality=number('质量 (%)',82,1,100);
  const x=number('裁剪 X',0,0,w-1),y=number('裁剪 Y',0,0,h-1);
  const width=number('裁剪宽度',w,1,w),height=number('裁剪高度',h,1,h);
  if(!await ask('裁剪和压缩',info,'生成并审阅') || signal.aborted)return;
  const left=+x.value,top=+y.value,sw=+width.value,sh=+height.value;
  const widths=[...new Set(size.value.split(/[,， ]+/).map(Number))];
  if(left+sw>w || top+sh>h || widths.length>8 || widths.some(v=>!Number.isInteger(v) || v<1 || v>8192 || v*v*sh/sw>16e6 || v*sh/sw>8192))throw new Error('请检查裁剪范围及尺寸，每批最多 8 个规格，单图限 1600 万像素');
  const items=[];
  const canvas=node('canvas','');
  try{
    for(const width of widths){
      if(signal.aborted)return;
      canvas.width=width;
      canvas.height=Math.max(1,Math.round(width*sh/sw));
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(img,left,top,sw,sh,0,0,width,canvas.height);
      const to=entry.slice(0,entry.lastIndexOf('.'))+'-'+width+'w.'+format.value;
      items.push({to,data:await encode(canvas,format.value,+quality.value/100)});
    }
    if(!signal.aborted)await review({kind:'assets',items});
  }finally{canvas.width=canvas.height=0;}
}
