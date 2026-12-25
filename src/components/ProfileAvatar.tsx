import React from 'react';
import {CharacterAvatar,type AvatarFeatures} from './CharacterAvatar';

type Props={mode?:'wordmark'|'character'|'photo'|string|null;photoUrl?:string|null;features?:AvatarFeatures|null;backgroundId?:number|null;fallback?:string;className?:string};

/** One renderer for every avatar placement; all sizes remain square and use the same source. */
export function ProfileAvatar({mode,photoUrl,features,backgroundId=1,fallback='F',className=''}:Props){
 const initial=(fallback||'F').trim().slice(0,1).toUpperCase()||'F';
 const resolvedMode=mode||(photoUrl?'photo':features?'character':'wordmark');
 if(resolvedMode==='photo'&&photoUrl)return <img className={`profile-avatar-image ${className}`} src={photoUrl} alt="Profile" loading="lazy" decoding="async"/>;
 if(resolvedMode==='character'&&features)return <CharacterAvatar features={features} backgroundId={backgroundId} fallback={initial} className={className}/>;
 return <span className={`profile-avatar-wordmark ${className}`} aria-label={`${initial} profile avatar`}>{initial}</span>;
}
