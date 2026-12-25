import {api,backend,getAccessToken} from './supabase';

const CHUNK_SIZE = 4 * 1024 * 1024;
const DB_NAME = 'frexpress-chat-media-v1';
const SESSION_MEDIA = new Map<string, Blob>();
let volatileSessionId='';function viewOnceSessionId(){try{let id=sessionStorage.getItem('frexpress-viewonce-session');if(!id){id=crypto.randomUUID();sessionStorage.setItem('frexpress-viewonce-session',id)}return id}catch{if(!volatileSessionId)volatileSessionId=crypto.randomUUID();return volatileSessionId}}
const b64 = (bytes: Uint8Array) => { let s=''; for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(s); };
const un64 = (s:string) => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB_NAME,2);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('media'))request.result.createObjectStore('media');if(!request.result.objectStoreNames.contains('viewonce'))request.result.createObjectStore('viewonce')};
  request.onsuccess=()=>{
   const db=request.result;
   try{
    const tx=db.transaction('viewonce','readwrite');const store=tx.objectStore('viewonce');const all=store.getAll();const keys=store.getAllKeys();
    all.onsuccess=()=>{keys.onsuccess=()=>{for(const [index,item] of (all.result||[]).entries()){if(Number(item.created_at||0)<Date.now()-24*60*60*1000&&keys.result[index]!==undefined)store.delete(keys.result[index])}}};
   }catch{}
   resolve(db);
  };
  request.onerror=()=>reject(request.error);
 });
}

async function cacheGet(id:string):Promise<{blob:Blob;lease?:string;completed?:boolean}|null>{const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction('media','readonly'),r=tx.objectStore('media').get(id);r.onsuccess=()=>{const value=r.result;if(!value)return resolve(null);resolve(value instanceof Blob?{blob:value,completed:true}:value)};r.onerror=()=>reject(r.error)})}
async function cachePut(id:string,blob:Blob,lease?:string,completed=false){const db=await openDb();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('media','readwrite');tx.objectStore('media').put({blob,lease,completed,accessed_at:Date.now()},id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function cacheDelete(id:string){const db=await openDb();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('media','readwrite');tx.objectStore('media').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function sessionCacheGet(id:string):Promise<{blob:Blob;lease?:string;completed?:boolean}|null>{const db=await openDb();const key=`${viewOnceSessionId()}:${id}`;return new Promise((resolve,reject)=>{const tx=db.transaction('viewonce','readonly'),r=tx.objectStore('viewonce').get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}
async function sessionCachePut(id:string,blob:Blob,lease:string,completed=false){const db=await openDb();const session=viewOnceSessionId();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('viewonce','readwrite');tx.objectStore('viewonce').put({blob,lease,completed,session_id:session,created_at:Date.now()},`${session}:${id}`);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function sessionCacheComplete(id:string){const db=await openDb();const key=`${viewOnceSessionId()}:${id}`;return new Promise<void>((resolve,reject)=>{const tx=db.transaction('viewonce','readwrite'),store=tx.objectStore('viewonce'),r=store.get(key);r.onsuccess=()=>{if(r.result)store.put({...r.result,completed:true,lease:undefined},key)};tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function cacheComplete(id:string){const db=await openDb();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('media','readwrite'),store=tx.objectStore('media'),r=store.get(id);r.onsuccess=()=>{if(r.result&&!(r.result instanceof Blob))store.put({...r.result,completed:true,lease:undefined},id)};tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function sessionCacheDelete(id:string){const db=await openDb();const key=`${viewOnceSessionId()}:${id}`;return new Promise<void>((resolve,reject)=>{const tx=db.transaction('viewonce','readwrite');tx.objectStore('viewonce').delete(key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}

export type EncryptedMediaManifest = {
  transfer_id:string; name:string; type:string; size:number; duration?:number; video_note?:boolean;
  chunk_count:number; chunk_ivs:string[]; key:string; is_view_once:boolean; expires_at:string|null;
};

export async function uploadEncryptedMedia(file:File,chatId:string,messageId:string,options:{viewOnce:boolean;expiresAt:string|null;duration?:number;videoNote?:boolean}):Promise<EncryptedMediaManifest>{
  const chunkCount=Math.max(1,Math.ceil(file.size/CHUNK_SIZE));
  const totalCipherBytes=file.size+chunkCount*16;
  const created=await api(`/chats/${chatId}/media/transfers`,{method:'POST',body:JSON.stringify({message_id:messageId,is_view_once:options.viewOnce,expires_at:options.expiresAt,chunk_count:chunkCount,total_cipher_bytes:totalCipherBytes,mime_type:file.type||'application/octet-stream',original_name:file.name})});
  const transferId=created.transfer_id as string;
  const rawKey=crypto.getRandomValues(new Uint8Array(32));
  const key=await crypto.subtle.importKey('raw',rawKey,{name:'AES-GCM'},false,['encrypt']);
  const ivs:string[]=[];
  try{
    for(let index=0;index<chunkCount;index++){
      const plain=new Uint8Array(await file.slice(index*CHUNK_SIZE,Math.min(file.size,(index+1)*CHUNK_SIZE)).arrayBuffer());
      const iv=crypto.getRandomValues(new Uint8Array(12));ivs.push(b64(iv));
      const aad=new TextEncoder().encode(`frexpress-media-v1|${chatId}|${messageId}|${transferId}|${index}|${chunkCount}`);
      const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,plain));
      const signed=await api(`/chats/${chatId}/media/transfers/${transferId}/upload-url`,{method:'POST',body:JSON.stringify({chunk_index:index})});
      const response=await fetch(signed.url,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:cipher});
      if(!response.ok)throw new Error(`Encrypted media chunk ${index+1} could not be uploaded (${response.status}).`);
    }
    await api(`/chats/${chatId}/media/transfers/${transferId}/complete`,{method:'POST',body:JSON.stringify({chunks:Array.from({length:chunkCount},(_,i)=>i)})});
    return {transfer_id:transferId,name:file.name,type:file.type||'application/octet-stream',size:file.size,duration:options.duration,video_note:Boolean(options.videoNote),chunk_count:chunkCount,chunk_ivs:ivs,key:b64(rawKey),is_view_once:options.viewOnce,expires_at:options.expiresAt};
  }catch(error){throw error}
}

export async function downloadEncryptedMedia(chatId:string,messageId:string,manifest:EncryptedMediaManifest):Promise<Blob>{
 const id=manifest.transfer_id;
 if(manifest.is_view_once){
  const existing=SESSION_MEDIA.get(id);if(existing)return existing;
  const cached=await sessionCacheGet(id);
  if(cached){if(!cached.completed&&cached.lease){try{await api(`/chats/${chatId}/media/transfers/${id}/download-complete`,{method:'POST',body:JSON.stringify({lease:cached.lease})})}catch(e:any){if(/expired|no longer active/i.test(String(e.message))){const replacement=await api(`/chats/${chatId}/media/transfers/${id}/download`,{method:'POST',body:'{}'});await api(`/chats/${chatId}/media/transfers/${id}/download-complete`,{method:'POST',body:JSON.stringify({lease:replacement.lease})})}else throw e}await sessionCacheComplete(id)}SESSION_MEDIA.set(id,cached.blob);return cached.blob}
 }else{
  const cached=await cacheGet(id);if(cached){if(!cached.completed&&cached.lease){await api(`/chats/${chatId}/media/transfers/${id}/download-complete`,{method:'POST',body:JSON.stringify({lease:cached.lease})}).catch(()=>{});await cacheComplete(id)}return cached.blob}
 }
 const access=await api(`/chats/${chatId}/media/transfers/${id}/download`,{method:'POST',body:'{}'});const lease=String(access.lease||'');let cacheSaved=false;
 try{
  if(access.chunks?.length!==manifest.chunk_count||manifest.chunk_ivs?.length!==manifest.chunk_count)throw new Error('The encrypted media manifest is incomplete.');
  const rawKey=un64(manifest.key);const key=await crypto.subtle.importKey('raw',rawKey,{name:'AES-GCM'},false,['decrypt']);const chunks:Uint8Array[]=[];
  for(const part of access.chunks){const response=await fetch(`${backend}/v1/chats/${chatId}/media/transfers/${id}/chunks/${Number(part.index)}?lease=${encodeURIComponent(lease)}`,{headers:{Authorization:`Bearer ${getAccessToken()}`}});if(!response.ok)throw new Error(`Media chunk ${Number(part.index)+1} could not be downloaded (${response.status}).`);const cipher=new Uint8Array(await response.arrayBuffer());const aad=new TextEncoder().encode(`frexpress-media-v1|${chatId}|${messageId}|${id}|${part.index}|${manifest.chunk_count}`);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(manifest.chunk_ivs[Number(part.index)]),additionalData:aad},key,cipher);chunks[Number(part.index)]=new Uint8Array(plain)}
  const blob=new Blob(chunks,{type:manifest.type||'application/octet-stream'});if(blob.size!==manifest.size)throw new Error('Downloaded media failed its size integrity check.');
  if(manifest.is_view_once){await sessionCachePut(id,blob,lease,false);cacheSaved=true;await api(`/chats/${chatId}/media/transfers/${id}/download-complete`,{method:'POST',body:JSON.stringify({lease})});await sessionCacheComplete(id);SESSION_MEDIA.set(id,blob)}
  else{await cachePut(id,blob,lease,false).catch(()=>{});await api(`/chats/${chatId}/media/transfers/${id}/download-complete`,{method:'POST',body:JSON.stringify({lease})}).then(()=>cacheComplete(id)).catch(()=>api(`/chats/${chatId}/media/transfers/${id}/download-abort`,{method:'POST',body:JSON.stringify({lease})}).catch(()=>{}))}
  return blob;
 }catch(error){if(lease&&!cacheSaved)await api(`/chats/${chatId}/media/transfers/${id}/download-abort`,{method:'POST',body:JSON.stringify({lease})}).catch(()=>{});throw error}
}

export function discardViewOnceMedia(transferId:string){SESSION_MEDIA.delete(transferId);void sessionCacheDelete(transferId)}
export async function removeCachedMedia(transferId:string){await cacheDelete(transferId)}
export function saveBlobToDevice(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name||'frexpress-media';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),30_000)}

export async function compressImageForUpload(file:File):Promise<File>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<512*1024)return file;
 let bitmap:ImageBitmap|undefined;
 try{
  bitmap=await createImageBitmap(file);const max=2560;const scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d');if(!context)return file;context.drawImage(bitmap,0,0,width,height);
  const blob:Blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Image compression failed')),'image/webp',0.82));
  if(blob.size>=file.size)return file;const name=file.name.replace(/\.[^.]+$/,'')+'.webp';return new File([blob],name,{type:'image/webp',lastModified:Date.now()});
 }catch{return file}finally{bitmap?.close()}
}
