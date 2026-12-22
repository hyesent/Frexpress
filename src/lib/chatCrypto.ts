import {supabase} from './supabase';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const epochNow = () => Math.floor(Date.now() / WEEK_MS);
const b64 = (bytes: ArrayBuffer | Uint8Array) => {
 const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
 let binary=''; data.forEach(v=>binary+=String.fromCharCode(v)); return btoa(binary);
};
const un64 = (value:string) => Uint8Array.from(atob(value), c=>c.charCodeAt(0));
const dbName='frexpress-e2ee-v2';
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(dbName,1);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('keys'))req.result.createObjectStore('keys')};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
}
async function getStored(key:string):Promise<CryptoKeyPair|null>{
 const db=await openDb();return new Promise((resolve,reject)=>{
  const tx=db.transaction('keys','readonly'),req=tx.objectStore('keys').get(key);
  req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
 });
}
async function putStored(key:string,value:CryptoKeyPair){
 const db=await openDb();return new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('keys','readwrite');tx.objectStore('keys').put(value,key);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
 });
}
async function localPair(chatId:string,epoch:number){
 const key=`${chatId}:${epoch}`;let pair=await getStored(key);
 if(!pair){pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']) as CryptoKeyPair;await putStored(key,pair)}
 return pair;
}
async function ensurePublished(chatId:string,userId:string,epoch:number,pair:CryptoKeyPair){
 if(!supabase)throw new Error('Supabase is not configured.');
 const {data,error}=await supabase.from('chat_key_bundles').select('id').eq('chat_id',chatId).eq('user_id',userId).eq('epoch',epoch).maybeSingle();
 if(error)throw error;
 if(!data){
  const raw=await crypto.subtle.exportKey('raw',pair.publicKey);
  const result=await supabase.from('chat_key_bundles').insert({chat_id:chatId,user_id:userId,epoch,public_key:b64(raw)});
  if(result.error && result.error.code!=='23505')throw result.error;
 }
}
async function derive(chatId:string,epoch:number,peerPublic:string,pair:CryptoKeyPair){
 const publicKey=await crypto.subtle.importKey('raw',un64(peerPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},pair.privateKey,256);
 const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode(`frexpress2:${chatId}:${epoch}`),info:new TextEncoder().encode('chat-message-encryption-v2')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export type ChatKeyState={epoch:number;ready:boolean;waitingFor:number};
export async function getChatKey(chatId:string,userId:string,peerIds:string[],epoch=epochNow()){
 if(!supabase)throw new Error('Supabase is not configured.');
 const pair=await localPair(chatId,epoch);
 await ensurePublished(chatId,userId,epoch,pair);
 const peers=peerIds.filter(id=>id!==userId);
 const {data,error}=await supabase.from('chat_key_bundles').select('user_id,public_key').eq('chat_id',chatId).eq('epoch',epoch).in('user_id',peers);
 if(error)throw error;
 const byUser=new Map<string,string>((data||[]).map((r:any)=>[String(r.user_id),String(r.public_key)]));
 const keys=new Map<string,CryptoKey>();
 for(const peer of peers){const publicKey=byUser.get(peer);if(publicKey)keys.set(peer,await derive(chatId,epoch,publicKey,pair))}
 return {epoch,keys,publicKeys:byUser,waitingFor:peers.length-keys.size};
}
export async function encryptForChat(chatId:string,plain:Uint8Array,keyMap:Map<string,CryptoKey>,senderId:string){
 const encrypted:Record<string,string>={};
 for(const [recipient,key] of keyMap){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
  encrypted[recipient]=JSON.stringify({iv:b64(iv),data:b64(data)});
 }
 // The sender encrypts a local copy using the first available peer key.
 const selfKey=keyMap.values().next().value as CryptoKey|undefined;
 if(selfKey){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},selfKey,plain);encrypted[senderId]=JSON.stringify({iv:b64(iv),data:b64(data)})}
 return encrypted;
}
export async function decryptForChat(ciphertexts:Record<string,string>,userId:string,senderId:string,keyMap:Map<string,CryptoKey>){
 const packetText=ciphertexts?.[userId];if(!packetText)throw new Error('No encrypted copy was addressed to this device.');
 const packet=JSON.parse(packetText);const key=keyMap.get(senderId);
 if(!key)throw new Error('The other participant has not published a current chat key yet.');
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(packet.iv)},key,un64(packet.data));
 return new Uint8Array(plain);
}
export function currentChatEpoch(){return epochNow()}

export async function encryptAnonymousForChat(chatId:string,epoch:number,plain:Uint8Array,publicKeys:Map<string,string>,recipientIds:string[]){
 const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']) as CryptoKeyPair;
 const senderPublic=b64(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
 const ciphertexts:Record<string,string>={};
 for(const recipient of recipientIds){
  const peer=publicKeys.get(recipient);if(!peer)continue;
  const pub=await crypto.subtle.importKey('raw',un64(peer),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const shared=await crypto.subtle.deriveBits({name:'ECDH',public:pub},ephemeral.privateKey,256);
  const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode(`frexpress2:${chatId}:${epoch}`),info:new TextEncoder().encode('anonymous-chat-message-v2')},material,{name:'AES-GCM',length:256},false,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
  ciphertexts[recipient]=JSON.stringify({iv:b64(iv),data:b64(data)});
 }
 return {ciphertexts,senderPublic};
}
export async function decryptAnonymousForChat(chatId:string,epoch:number,ciphertexts:Record<string,string>,userId:string,senderPublic:string){
 const pair=await localPair(chatId,epoch);
 const pub=await crypto.subtle.importKey('raw',un64(senderPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:pub},pair.privateKey,256);
 const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode(`frexpress2:${chatId}:${epoch}`),info:new TextEncoder().encode('anonymous-chat-message-v2')},material,{name:'AES-GCM',length:256},false,['decrypt']);
 const packet=JSON.parse(ciphertexts[userId]);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(packet.iv)},key,un64(packet.data));
 return new Uint8Array(plain);
}
