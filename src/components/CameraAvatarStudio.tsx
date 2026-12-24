import React,{useEffect,useRef,useState} from 'react';
import {supabase,api} from '../lib/supabase';

type Props={userId:string;onClose:()=>void;onSaved:(url:string)=>void;currentAvatar?:string};
type Backdrop='ink'|'sand'|'clay'|'ocean'|'rose'|'plain';
const BACKDROPS:Record<Backdrop,{label:string;start:string;end:string}> = {
  ink:{label:'Ink',start:'#151a20',end:'#343d46'},sand:{label:'Sand',start:'#c9b99e',end:'#eee0c6'},
  clay:{label:'Clay',start:'#874f3e',end:'#c58a70'},ocean:{label:'Ocean',start:'#254e5c',end:'#75a1a2'},
  rose:{label:'Rose',start:'#875d63',end:'#d3a5a0'},plain:{label:'Paper',start:'#f0eee8',end:'#d9d5cc'}
};
export default function CameraAvatarStudio({userId,onClose,onSaved,currentAvatar}:Props){
 const video=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null),stream=useRef<MediaStream|null>(null),fileInput=useRef<HTMLInputElement>(null),sourceImage=useRef<HTMLImageElement|null>(null);
 const [source,setSource]=useState<'camera'|'upload'>('camera'),[backdrop,setBackdrop]=useState<Backdrop>('ink'),[zoom,setZoom]=useState(1.7),[vertical,setVertical]=useState(0),[horizontal,setHorizontal]=useState(0);
 const [preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[cameraReady,setCameraReady]=useState(false);
 useEffect(()=>{let alive=true;(async()=>{try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera capture is not supported in this browser. Choose a photo instead.');const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:1280}},audio:false});if(!alive){s.getTracks().forEach(t=>t.stop());return;}stream.current=s;if(video.current){video.current.srcObject=s;await video.current.play();if(alive)setCameraReady(true)}}catch(e:any){if(alive)setError(e?.message||'Camera access was unavailable. You can choose a photo instead.')}})();return()=>{alive=false;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null}},[]);
 const getSource=()=>source==='camera'?video.current:sourceImage.current;
 const render=()=>{
  const image=getSource(),c=canvas.current;if(!image||!c)return;
  const iw=source==='camera'?(image as HTMLVideoElement).videoWidth:(image as HTMLImageElement).naturalWidth;
  const ih=source==='camera'?(image as HTMLVideoElement).videoHeight:(image as HTMLImageElement).naturalHeight;
  if(!iw||!ih){setError('The camera or photo is not ready yet.');return;}
  const size=640,ctx=c.getContext('2d');if(!ctx)return;c.width=size;c.height=size;
  const bg=BACKDROPS[backdrop],gradient=ctx.createLinearGradient(0,0,size,size);gradient.addColorStop(0,bg.start);gradient.addColorStop(1,bg.end);ctx.fillStyle=gradient;ctx.fillRect(0,0,size,size);
  // A soft, low-contrast halo keeps the face distinct without inventing facial detail.
  const halo=ctx.createRadialGradient(320,270,40,320,300,390);halo.addColorStop(0,'rgba(255,255,255,.13)');halo.addColorStop(1,'rgba(0,0,0,.16)');ctx.fillStyle=halo;ctx.fillRect(0,0,size,size);
  const base=Math.min(iw,ih),crop=base/zoom,cx=iw/2+(horizontal/100)*base*.16,cy=ih*.43+(vertical/100)*base*.16;
  const sx=Math.max(0,Math.min(iw-crop,cx-crop/2)),sy=Math.max(0,Math.min(ih-crop,cy-crop/2));
  // Oval portrait window intentionally keeps the composition face-first.
  ctx.save();ctx.beginPath();ctx.ellipse(320,315,254,292,0,0,Math.PI*2);ctx.clip();
  if(source==='camera'){ctx.translate(size,0);ctx.scale(-1,1);}ctx.drawImage(image as CanvasImageSource,sx,sy,crop,crop,66,23,508,584);ctx.restore();
  // Fine tonal finish only; facial features and proportions remain the real photograph.
  const pixels=ctx.getImageData(0,0,size,size),d=pixels.data;
  for(let i=0;i<d.length;i+=4){const a=(d[i]+d[i+1]+d[i+2])/3;d[i]=Math.min(255,(d[i]-a)*1.025+a);d[i+1]=Math.min(255,(d[i+1]-a)*1.025+a);d[i+2]=Math.min(255,(d[i+2]-a)*1.025+a)}
  ctx.putImageData(pixels,0,0);
  ctx.strokeStyle='rgba(255,255,255,.28)';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(320,315,254,292,0,0,Math.PI*2);ctx.stroke();
  setPreview(c.toDataURL('image/webp',.92));setError('');
 };
 const chooseFile=(file?:File)=>{if(!file)return;if(!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)){setError('Choose a JPG, PNG or WebP photo.');return;}const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{if(sourceImage.current?.src.startsWith('blob:'))URL.revokeObjectURL(sourceImage.current.src);sourceImage.current=img;setSource('upload');setCameraReady(true);setPreview('');setError('');};img.onerror=()=>setError('That photo could not be opened.');img.src=url;};
 const save=async()=>{if(!supabase||!preview){setError('Create a preview before saving.');return;}setBusy(true);setError('');try{const response=await fetch(preview),blob=await response.blob(),path=`${userId}/face-${Date.now()}.webp`;const {error:uploadError}=await supabase.storage.from('profile-avatars').upload(path,blob,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});if(uploadError)throw uploadError;const {data}=supabase.storage.from('profile-avatars').getPublicUrl(path);const url=data.publicUrl;await api('/profile/me',{method:'PATCH',body:JSON.stringify({avatar_url:url})});if(currentAvatar){try{const oldUrl=new URL(currentAvatar),marker='/profile-avatars/';const at=oldUrl.pathname.indexOf(marker);if(at>=0){const oldPath=decodeURIComponent(oldUrl.pathname.slice(at+marker.length));if(oldPath&&oldPath!==path)await supabase.storage.from('profile-avatars').remove([oldPath]);}}catch{/* Keep the new avatar even if an old external asset cannot be cleaned up. */}}onSaved(url);}catch(e:any){setError(e?.message||'The avatar could not be saved.');}finally{setBusy(false)}};
 return <div className="scrim" onClick={onClose}><section className="sheet camera-avatar-studio face-avatar-studio" role="dialog" aria-modal="true" aria-labelledby="face-avatar-title" onClick={e=>e.stopPropagation()}>
  <div className="sheet-head"><div><p className="eyebrow">YOUR PROFILE IMAGE</p><h2 id="face-avatar-title">Face portrait</h2><p className="tiny muted">Keep your real face. Frame it, choose a backdrop and save.</p></div><button className="icon-btn" onClick={onClose} aria-label="Close avatar editor">×</button></div>
  <div className="face-avatar-preview-wrap">{preview?<img className="face-avatar-preview" src={preview} alt="Face portrait preview"/>:source==='camera'?<div className="camera-avatar-stage live face-camera-stage"><video ref={video} muted playsInline autoPlay/><span className="face-guide-oval"/></div>:<div className="face-avatar-empty">Choose a clear, front-facing photo to begin.</div>}</div>
  <canvas ref={canvas} hidden/><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={e=>chooseFile(e.target.files?.[0])}/>
  <div className="face-avatar-source-row"><button className={source==='camera'?'selected':'secondary'} onClick={()=>{setSource('camera');setPreview('');setError('')}}>Use camera</button><button className="secondary" onClick={()=>fileInput.current?.click()}>Choose photo</button>{currentAvatar&&<span className="tiny muted">Current portrait will stay until saved.</span>}</div>
  <div className="face-avatar-controls"><label>Face size <input type="range" min="1.05" max="2.15" step=".01" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label><label>Vertical position <input type="range" min="-45" max="45" value={vertical} onChange={e=>setVertical(Number(e.target.value))}/></label><label>Horizontal position <input type="range" min="-45" max="45" value={horizontal} onChange={e=>setHorizontal(Number(e.target.value))}/></label></div>
  <div className="face-avatar-backdrops"><span className="tiny muted">Backdrop</span><div>{(Object.keys(BACKDROPS) as Backdrop[]).map(key=><button key={key} className={backdrop===key?'backdrop-swatch selected':'backdrop-swatch'} style={{'--swatch-a':BACKDROPS[key].start,'--swatch-b':BACKDROPS[key].end} as React.CSSProperties} onClick={()=>setBackdrop(key)} aria-label={`${BACKDROPS[key].label} backdrop`} title={BACKDROPS[key].label}/>)}</div></div>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="face-avatar-actions"><button className="secondary" onClick={render} disabled={source==='camera'?!cameraReady:!sourceImage.current}>Preview portrait</button><button className="primary" onClick={save} disabled={!preview||busy}>{busy?'Saving…':'Save portrait'}</button></div>
 </section></div>;
}
