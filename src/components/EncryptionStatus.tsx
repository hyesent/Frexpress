import React from 'react';
import {Shield,RefreshCw} from 'lucide-react';
export default function EncryptionStatus({ready,waiting,remaining,onRefresh}:{ready:boolean;waiting:number;remaining:string;onRefresh:()=>void}){
 return <div className="chat-key-banner"><span><Shield size={14}/>{ready?`End-to-end encrypted · rotates in ${remaining}`:`Preparing 7-day chat key${waiting?` · ${waiting} participant(s) pending`:''}`}</span><button className="quiet" onClick={onRefresh}><RefreshCw size={13}/> Refresh</button></div>;
}