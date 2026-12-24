import React,{useEffect,useRef,useState} from 'react';
import {supabase,api} from '../lib/supabase';

type Props={userId:string;onClose:()=>void;onSaved:(url:string)=>void};
type Hair='natural'|'short'|'long'|'curls';
type Cap='none'|'cap';
type Earrings='none'|'studs'|'hoops';

function drawHair(ctx:CanvasRenderingContext2D,style:Hair){
  ctx.save();ctx.fillStyle='#241c1a';ctx.strokeStyle='#171313';ctx.lineWidth=5;
  if(style==='short'){
    ctx.beginPath();ctx.moveTo(105,190);ctx.quadraticCurveTo(112,65,255,68);ctx.quadraticCurveTo(405,66,408,190);ctx.quadraticCurveTo(355,130,310,137);ctx.quadraticCurveTo(205,105,105,190);ctx.fill();
  }else if(style==='long'){
    ctx.beginPath();ctx.moveTo(92,210);ctx.quadraticCurveTo(90,55,255,60);ctx.quadraticCurveTo(420,58,418,210);ctx.lineTo(425,470);ctx.quadraticCurveTo(382,505,365,445);ctx.lineTo(355,220);ctx.quadraticCurveTo(250,120,150,220);ctx.lineTo(145,450);ctx.quadraticCurveTo(115,500,82,460);ctx.closePath();ctx.fill();
  }else{
    ctx.beginPath();ctx.moveTo(100,190);ctx.quadraticCurveTo(92,90,155,70);ctx.quadraticCurveTo(180,28,220,66);ctx.quadraticCurveTo(270,24,300,65);ctx.quadraticCurveTo(370,50,395,110);ctx.quadraticCurveTo(430,145,405,205);ctx.quadraticCurveTo(340,140,300,145);ctx.quadraticCurveTo(205,110,100,190);ctx.fill();
  }
  ctx.restore();
}
function drawAccessories(ctx:CanvasRenderingContext2D,cap:Cap,earrings:Earrings){
  ctx.save();
  if(cap==='cap'){
    ctx.fillStyle='#202b42';ctx.beginPath();ctx.moveTo(100,118);ctx.quadraticCurveTo(125,40,255,40);ctx.quadraticCurveTo(385,40,410,118);ctx.quadraticCurveTo(260,155,100,118);ctx.fill();
    ctx.fillStyle='#172033';ctx.beginPath();ctx.moveTo(255,112);ctx.quadraticCurveTo(380,112,455,158);ctx.quadraticCurveTo(360,178,255,148);ctx.fill();
  }
  if(earrings!=='none'){
    ctx.strokeStyle='#d8b76b';ctx.fillStyle='#f0d28b';ctx.lineWidth=7;
    for(const x of [112,398]){
      if(earrings==='studs'){ctx.beginPath();ctx.arc(x,292,7,0,Math.PI*2);ctx.fill()}
      else{ctx.beginPath();ctx.arc(x,315,15,0,Math.PI*2);ctx.stroke()}
    }
  }
  ctx.restore();
}
function toonify(ctx:CanvasRenderingContext2D,w:number,h:number){
  const frame=ctx.getImageData(0,0,w,h),p=frame.data;
  for(let i=0;i<p.length;i+=4){
    for(let c=0;c<3;c++){
      const v=p[i+c];
      const levels=c===0?7:6;
      p[i+c]=Math.round(Math.round(v/255*(levels-1))/(levels-1)*255);
    }
  }
  ctx.putImageData(frame,0,0);
  const edge=ctx.getImageData(0,0,w,h),d=edge.data;
  for(let y=2;y<h-2;y+=1)for(let x=2;x<w-2;x+=1){
    const i=(y*w+x)*4;
    const lum=(j:number)=>d[j]*.299+d[j+1]*.587+d[j+2]*.114;
    const delta=Math.abs(lum(i)-lum(i+4))+Math.abs(lum(i)-lum(i+w*4));
    if(delta>92){ctx.fillStyle='rgba(20,16,18,.38)';ctx.fillRect(x,y,1.4,1.4)}
  }
}
export default function CameraAvatarStudio({userId,onClose,onSaved}:Props){
  const video=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null),stream=useRef<MediaStream|null>(null);
  const [hair,setHair]=useState<Hair>('natural'),[cap,setCap]=useState<Cap>('none'),[earrings,setEarrings]=useState<Earrings>('none');
  const [captured,setCaptured]=useState(false),[preview,setPreview]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let alive=true;(async()=>{try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:1280}},audio:false});if(!alive){s.getTracks().forEach(t=>t.stop());return}stream.current=s;if(video.current){video.current.srcObject=s;await video.current.play()}}catch(e:any){setError(e?.message||'Camera access was unavailable.')}})();return()=>{alive=false;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null}},[]);
  const renderAvatar=()=>{
    const v=video.current,c=canvas.current;if(!v||!c||!v.videoWidth)return;
    const size=512;c.width=size;c.height=size;const ctx=c.getContext('2d');if(!ctx)return;
    const side=Math.min(v.videoWidth,v.videoHeight)*.76,sx=(v.videoWidth-side)/2,sy=(v.videoHeight-side)/2;
    ctx.save();ctx.translate(size,0);ctx.scale(-1,1);ctx.drawImage(v,sx,sy,side,side,0,0,size,size);ctx.restore();
    toonify(ctx,size,size);drawHair(ctx,hair);drawAccessories(ctx,cap,earrings);
    const url=c.toDataURL('image/webp',0.88);setPreview(url);setCaptured(true);
  };
  const save=async()=>{
    if(!supabase||!preview){setError('Avatar storage is not configured.');return}
    setBusy(true);setError('');
    try{
      const blob=await (await fetch(preview)).blob();
      const path=`${userId}/character-${Date.now()}.webp`;
      const {error:uploadError}=await supabase.storage.from('profile-avatars').upload(path,blob,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});
      if(uploadError)throw uploadError;
      const {data}=supabase.storage.from('profile-avatars').getPublicUrl(path);
      const url=data.publicUrl;
      await api('/profile/me',{method:'PATCH',body:JSON.stringify({avatar_url:url})});
      onSaved(url);
    }catch(e:any){setError(e?.message||'The avatar could not be saved.')}finally{setBusy(false)}
  };
  return <div className="scrim" onClick={onClose}><section className="sheet camera-avatar-studio" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}>
    <div className="sheet-head"><div><h2>Build your character</h2><p className="tiny muted">Camera-derived illustrated avatar. Your unedited camera frame is not uploaded.</p></div><button className="icon-btn" onClick={onClose}>×</button></div>
    <div className={captured?"camera-avatar-stage":"camera-avatar-stage live"}>{captured?<img src={preview} alt="Your illustrated character preview"/>:<video ref={video} muted playsInline autoPlay/>}</div>{!captured&&<p className="tiny muted camera-avatar-guide">Center your face in the guide, keep your head and shoulders visible, and use even lighting.</p>}
    <canvas ref={canvas} hidden/>
    <div className="camera-avatar-controls">
      <label>Hair<select value={hair} onChange={e=>setHair(e.target.value as Hair)}><option value="natural">Natural</option><option value="short">Short</option><option value="long">Long</option><option value="curls">Defined curls</option></select></label>
      <label>Cap<select value={cap} onChange={e=>setCap(e.target.value as Cap)}><option value="none">No cap</option><option value="cap">Cap</option></select></label>
      <label>Earrings<select value={earrings} onChange={e=>setEarrings(e.target.value as Earrings)}><option value="none">None</option><option value="studs">Studs</option><option value="hoops">Hoops</option></select></label>
    </div>
    {error&&<p className="error">{error}</p>}
    <div className="section-title">{captured&&<button className="secondary" onClick={()=>{setCaptured(false);setPreview('')}}>Retake</button>}<button className="primary" onClick={captured?save:renderAvatar} disabled={busy}>{busy?'Saving…':captured?'Save character':'Capture and stylise'}</button></div>
  </section></div>;
}
