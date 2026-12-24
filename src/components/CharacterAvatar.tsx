import React,{useId} from 'react';

export type AvatarFeatures = {
  version: 1;
  faceWidth: number;
  faceHeight: number;
  jawWidth: number;
  eyeSpacing: number;
  eyeSize: number;
  eyeTilt: number;
  browHeight: number;
  noseLength: number;
  eyeToNose: number;
  noseToMouth: number;
  noseWidth: number;
  mouthWidth: number;
  lipFullness: number;
  skinTone: number;
  hairStyle: number;
  hairColor: number;
  eyeColor: number;
  foreheadWidth?: number;
  cheekboneWidth?: number;
  chinWidth?: number;
  leftEyeWidth?: number;
  rightEyeWidth?: number;
  leftEyeHeight?: number;
  rightEyeHeight?: number;
  noseBridgeWidth?: number;
  nostrilWidth?: number;
  upperLipHeight?: number;
  lowerLipHeight?: number;
  cupidBow?: number;
  mouthAngle?: number;
  faceAsymmetry?: number;
  leftEyeAngle?: number;
  rightEyeAngle?: number;
  leftBrowHeight?: number;
  rightBrowHeight?: number;
  leftBrowAngle?: number;
  rightBrowAngle?: number;
  noseTipWidth?: number;
  philtrumLength?: number;
  noseProjection?: number;
};

export const AVATAR_BACKGROUNDS = [
  { id: 1, name: 'Midnight', kind: 'linear', a: '#192533', b: '#53677a' },
  { id: 2, name: 'Sunset', kind: 'linear', a: '#b85e50', b: '#edb078' },
  { id: 3, name: 'Lagoon', kind: 'linear', a: '#176b70', b: '#8bc6b8' },
  { id: 4, name: 'Lilac', kind: 'linear', a: '#65527f', b: '#c0a8d2' },
  { id: 5, name: 'Citrus', kind: 'linear', a: '#a47b29', b: '#e7ce77' },
  { id: 6, name: 'Rose', kind: 'linear', a: '#9d5969', b: '#e2a6a0' },
  { id: 7, name: 'Paper', kind: 'linear', a: '#d8d0bf', b: '#f1e9d9' },
  { id: 8, name: 'Forest', kind: 'linear', a: '#244d3c', b: '#82a58a' },
] as const;

const skin = ['#f6d8bd','#eec29e','#d99b73','#bd7956','#92583f','#623c30'];
const hair = ['#17151a','#35251f','#68452f','#a56b3e','#d0ad75','#262f43','#773e46'];
const eyes = ['#34251e','#5b3928','#47715f','#426b91','#25252b'];

const clamp = (v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));

export function CharacterAvatar({features,backgroundId=1,fallback='F',className=''}:{features?:AvatarFeatures|null;backgroundId?:number|null;fallback?:string;className?:string}) {
  const uid=useId().replace(/:/g,'');
  if (!features) return <span className={`character-avatar-fallback ${className}`}>{fallback.slice(0,1).toUpperCase()}</span>;
  const f=features;
  const bg=AVATAR_BACKGROUNDS.find(x=>x.id===backgroundId)||AVATAR_BACKGROUNDS[0];
  const faceW=clamp(f.faceWidth||.78,.68,.9), faceH=clamp(f.faceHeight||.84,.76,.96), jaw=clamp(f.jawWidth||.76,.62,.9);
  const spacing=clamp(f.eyeSpacing||.34,.27,.43), eyeSize=clamp(f.eyeSize||.105,.075,.14), tilt=clamp(f.eyeTilt||0,-.035,.035);
  const noseL=clamp(f.noseLength||.19,.13,.25), eyeToNose=clamp(f.eyeToNose||.25,.18,.34), noseToMouth=clamp(f.noseToMouth||.13,.08,.22), noseW=clamp(f.noseWidth||.09,.055,.14), mouthW=clamp(f.mouthWidth||.22,.14,.31), lip=clamp(f.lipFullness||.5,.25,.85);
  const cx=50, top=13, bottom=13+faceH*79, cheek=faceW*43, jawHalf=clamp(f.chinWidth||jaw,.55,.92)*38;
  const left=cx-cheek,right=cx+cheek,forehead=cheek*clamp(f.foreheadWidth||.94,.78,1.08),cheekHalf=cheek*clamp(f.cheekboneWidth||1,.82,1.12),asym=clamp(f.faceAsymmetry||0,-.035,.035);
  const facePath=`M ${cx} ${top} C ${cx+forehead} ${top-2}, ${cx+cheekHalf+asym*30} 34, ${cx+cheek*.98} 53 C ${right-5} 73, ${cx+jawHalf} ${bottom-2}, ${cx+asym*12} ${bottom} C ${cx-jawHalf} ${bottom-2}, ${left+5} 75, ${cx-cheek*.98} 53 C ${cx-cheekHalf-asym*30} 34, ${cx-forehead} ${top-2}, ${cx} ${top} Z`;
  const eyeY=47-clamp(f.browHeight||.5,.25,.8)*3;
  const noseTipY=eyeY+eyeToNose*62;const noseProject=clamp(f.noseProjection||.04,0,.18);
  const mouthY=Math.min(82,noseTipY+noseToMouth*62);const mouthTilt=clamp(f.mouthAngle||0,-.08,.08)*30;
  const eyeX1=50-spacing*50, eyeX2=50+spacing*50;
  const eyeColor=eyes[clamp(Math.round(f.eyeColor||0),0,eyes.length-1)];
  const hairColor=hair[clamp(Math.round(f.hairColor||0),0,hair.length-1)];
  const skinColor=skin[clamp(Math.round(f.skinTone??2),0,skin.length-1)];
  const eye=(x:number,flip:boolean)=> {const width=(x<50?f.leftEyeWidth:f.rightEyeWidth)||eyeSize;const height=(x<50?f.leftEyeHeight:f.rightEyeHeight)||eyeSize;return <g key={x} transform={`translate(${x} ${eyeY+(x<50?1:-1)*tilt*30}) rotate(${x<50?(f.leftEyeAngle||0):(f.rightEyeAngle||0)}) scale(${flip?-1:1} 1)`}>
    <path d={`M ${-width*67} 0 Q 0 ${-height*65} ${width*67} 0 Q 0 ${height*90} ${-width*67} 0`} fill="#fffaf2" stroke="#5c382d" strokeWidth=".8"/>
    <ellipse cx="0" cy="0" rx={width*36} ry={height*42} fill={eyeColor}/>
    <circle cx="0" cy="1" r={height*15} fill="#17151a"/>
    <circle cx="1.3" cy="-1.8" r="1.6" fill="#fff"/>
    <path d={`M ${-width*67} -1 Q 0 ${-height*70} ${width*67} -1`} fill="none" stroke={hairColor} strokeWidth="1.4" strokeLinecap="round"/>
    <path d={`M -8 ${-7-(x<50?(f.leftBrowHeight||0):(f.rightBrowHeight||0))*30} Q 0 ${-12-(x<50?(f.leftBrowHeight||0):(f.rightBrowHeight||0))*30} 8 -7`} fill="none" stroke={hairColor} strokeWidth="2.1" strokeLinecap="round"/>
  </g>};
  return <svg className={`character-avatar-svg ${className}`} viewBox="0 0 100 100" role="img" aria-label="Personalized character avatar" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id={`avbg-${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={bg.a}/><stop offset="1" stopColor={bg.b}/></linearGradient>
      <linearGradient id={`avskin-${uid}`} x1="0" y1="0" x2=".9" y2="1"><stop offset="0" stopColor={skinColor}/><stop offset=".58" stopColor={skinColor}/><stop offset="1" stopColor={skinColor} stopOpacity=".78"/></linearGradient>
      <radialGradient id={`avshine-${uid}`} cx="35%" cy="25%" r="75%"><stop offset="0" stopColor="#fff" stopOpacity=".24"/><stop offset="1" stopColor="#fff" stopOpacity="0"/></radialGradient>
      <clipPath id={`avclip-${uid}`}><rect width="100" height="100" rx="50"/></clipPath>
    </defs>
    <g clipPath={`url(#avclip-${uid})`}>
      <rect width="100" height="100" fill={`url(#avbg-${uid})`}/>
      <circle cx="50" cy="43" r="47" fill="#fff" opacity=".07"/>
      <path d={`M ${cx} ${top-4} C ${cx+cheek*1.15} ${top-10}, ${right+8} 30, ${right+2} 55 L ${right-4} 62 C ${right+1} 34, ${cx+cheek*.7} 17, ${cx} 17 C ${cx-cheek*.7} 17, ${left-1} 34, ${left+4} 62 L ${left-2} 55 C ${left-8} 30, ${cx-cheek*1.15} ${top-10}, ${cx} ${top-4} Z`} fill={hairColor}/>
      <ellipse cx={left+1} cy="55" rx="4.1" ry="7.2" fill={skinColor} stroke="#6f4638" strokeOpacity=".28" strokeWidth=".7"/>
      <ellipse cx={right-1} cy="55" rx="4.1" ry="7.2" fill={skinColor} stroke="#6f4638" strokeOpacity=".28" strokeWidth=".7"/>
      <path d={facePath} fill={`url(#avskin-${uid})`} stroke="#6f4638" strokeOpacity=".35" strokeWidth=".8"/>
      <path d={`M ${cx-cheek*.72} 64 Q 50 ${bottom+1} ${cx+cheek*.72} 64`} fill="none" stroke="#754b3d" strokeOpacity=".12" strokeWidth="2"/>
      <ellipse cx="50" cy="43" rx={cheek*.82} ry="39" fill={`url(#avshine-${uid})`}/>
      <ellipse cx={left+7} cy="61" rx="6" ry="4" fill="#e88e80" opacity=".19"/><ellipse cx={right-7} cy="61" rx="6" ry="4" fill="#e88e80" opacity=".19"/>
      <path d={`M ${eyeX1-8} ${eyeY-7-(f.leftBrowHeight||0)*30} Q ${eyeX1} ${eyeY-12-(f.leftBrowHeight||0)*30} ${eyeX1+8} ${eyeY-7}`} transform={`rotate(${f.leftBrowAngle||0} ${eyeX1} ${eyeY-7})`} fill={hairColor} stroke={hairColor} strokeWidth="1.1" strokeLinecap="round"/>
      <path d={`M ${eyeX2-8} ${eyeY-7-(f.rightBrowHeight||0)*30} Q ${eyeX2} ${eyeY-12-(f.rightBrowHeight||0)*30} ${eyeX2+8} ${eyeY-7}`} transform={`rotate(${f.rightBrowAngle||0} ${eyeX2} ${eyeY-7})`} fill={hairColor} stroke={hairColor} strokeWidth="1.1" strokeLinecap="round"/>
      {eye(eyeX1,false)}{eye(eyeX2,true)}
      <path d={`M 50 ${eyeY+5} Q ${50+noseW*(18+noseProject*45)} ${eyeY+5+(noseTipY-eyeY)*.68} 50 ${noseTipY} Q ${50-noseW*(18+noseProject*45)} ${noseTipY+2} ${50-noseW*24} ${noseTipY-2}`} fill="none" stroke="#875b49" strokeWidth={clamp(f.noseBridgeWidth||1.35,.7,2.4)} strokeLinecap="round"/>
      <ellipse cx="50" cy={noseTipY} rx={clamp(f.noseTipWidth||f.nostrilWidth||noseW*10,0.45,2.2)} ry="1.25" fill="#875b49" opacity=".22"/>
      <path d={`M 49 ${noseTipY+1} Q 50 ${noseTipY+2+(f.philtrumLength||.04)*30} 51 ${noseTipY+1}`} fill="none" stroke="#875b49" strokeOpacity=".55" strokeWidth=".7"/>
      <path d={`M ${50-mouthW*42} ${mouthY-mouthTilt} Q 50 ${mouthY-2+(f.cupidBow??lip)*5} ${50+mouthW*42} ${mouthY+mouthTilt} Q 50 ${mouthY+6+(f.lowerLipHeight??lip)*5} ${50-mouthW*42} ${mouthY-mouthTilt}`} fill="#a9535a" stroke="#7e4144" strokeWidth=".7"/>
      <path d={`M ${50-mouthW*32} ${mouthY} Q 50 ${mouthY+(f.upperLipHeight??lip)*2} ${50+mouthW*32} ${mouthY}`} fill="none" stroke="#f7c6b6" strokeWidth=".8"/>
      <path d={`M ${50-mouthW*26} ${mouthY+3+lip*2} Q 50 ${mouthY+5+lip*2} ${50+mouthW*26} ${mouthY+3+lip*2}`} fill="none" stroke="#7e4144" strokeOpacity=".3" strokeWidth=".65"/>
      <path d={`M ${left+3} 43 Q ${cx} 35 ${right-3} 43`} fill="none" stroke={hairColor} strokeWidth="1.1" opacity=".12"/>
      {f.hairStyle===0&&<path d={`M ${cx-cheek*1.02} 35 Q ${cx-cheek*.9} 5 50 8 Q ${cx+cheek*1.05} 5 ${cx+cheek*1.02} 35 Q 67 25 59 24 Q 51 33 44 23 Q 35 31 ${cx-cheek*1.02} 35`} fill={hairColor}/>}
      {f.hairStyle===1&&<path d={`M ${cx-cheek*1.08} 35 Q ${cx-cheek*.9} 4 50 7 Q ${cx+cheek*1.08} 4 ${cx+cheek*1.08} 35 L 86 64 Q 83 22 50 20 Q 17 22 14 64 Z`} fill={hairColor}/>}
      {f.hairStyle===2&&<><path d={`M ${cx-cheek*1.12} 36 Q ${cx-cheek*1.1} 4 50 7 Q ${cx+cheek*1.1} 4 ${cx+cheek*1.12} 36`} fill={hairColor}/><path d="M 14 31 Q 4 51 14 75 M 86 31 Q 96 51 86 75" stroke={hairColor} strokeWidth="7" fill="none" strokeLinecap="round"/></>}
      {f.hairStyle===3&&<path d={`M ${cx-cheek*1.12} 36 Q ${cx-cheek*1.12} 3 50 7 Q ${cx+cheek*1.12} 3 ${cx+cheek*1.12} 36 Q 67 18 50 18 Q 31 18 ${cx-cheek*1.12} 36`} fill={hairColor}/>}
      <path d={`M ${cx-cheek*.8} 17 Q 50 7 ${cx+cheek*.8} 17`} fill="none" stroke="#fff" strokeOpacity=".13" strokeWidth="2"/>
    </g>
  </svg>;
}
