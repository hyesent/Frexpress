import React from 'react';
export type Attachment={name:string;type:string;size:number;data:string};
export default function ChatAttachment({file}:{file:Attachment}){
 const src=`data:${file.type||'application/octet-stream'};base64,${file.data}`;
 return <div className="chat-attachment">
  {file.type?.startsWith('image/')?<a href={src} target="_blank" rel="noreferrer"><img src={src} alt={file.name}/></a>
   :file.type?.startsWith('video/')?<video controls preload="metadata" src={src}/>
   :file.type?.startsWith('audio/')?<audio controls preload="metadata" src={src}/>
   :<a download={file.name} href={src}>{file.name||'Download attachment'}</a>}
  <span>{file.name} · {Math.max(1,Math.ceil((file.size||0)/1024))} KB</span>
 </div>;
}