import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { supabase,getSessionJti } from './supabase';

const WEEK_MS=7*24*60*60*1000;
const epochNow=()=>Math.floor(Date.now()/WEEK_MS); // retained only for legacy anonymous payloads
const DB='frexpress-e2ee-v3';
const encoder=new TextEncoder();
const b64=(bytes:ArrayBuffer|Uint8Array)=>{const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);let binary='';for(let i=0;i<data.length;i+=0x8000)binary+=String.fromCharCode(...data.subarray(i,i+0x8000));return btoa(binary)};
const un64=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));

// This is the user's reversible representation sequence, not a cryptographic cipher.
export function transformChatKeyRepresentation(value:string):string{
 if(value.length<6)throw new Error('Chat key representation is too short for the three-character swap.');
 const swapped=value.slice(-3)+value.slice(3,-3)+value.slice(0,3);
 const reversed=swapped.split('').reverse().join('');
 return reversed.replace(/[A-Za-z]/g,ch=>{const base=ch>='a'&&ch<='z'?97:65;return String.fromCharCode(((ch.charCodeAt(0)-base+13)%26)+base)});
}
export function restoreChatKeyRepresentation(value:string):string{
 const unshifted=value.replace(/[A-Za-z]/g,ch=>{const base=ch>='a'&&ch<='z'?97:65;return String.fromCharCode(((ch.charCodeAt(0)-base+13)%26)+base)});
 const reversed=unshifted.split('').reverse().join('');
 if(reversed.length<6)throw new Error('Protected chat key representation is invalid.');
 return reversed.slice(-3)+reversed.slice(3,-3)+reversed.slice(0,3);
}

function openDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('keys'))req.result.createObjectStore('keys')};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function dbGet<T>(key:string):Promise<T|null>{const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readonly'),req=tx.objectStore('keys').get(key);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error)})}
async function dbPut(key:string,value:any):Promise<void>{const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.objectStore('keys').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
function openLegacyDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const req=indexedDB.open('frexpress-e2ee-v2',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('keys'))req.result.createObjectStore('keys')};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
async function legacyDbGet<T>(key:string):Promise<T|null>{const db=await openLegacyDb();return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readonly'),req=tx.objectStore('keys').get(key);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error)})}
async function legacyDbPut(key:string,value:any):Promise<void>{const db=await openLegacyDb();return new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.objectStore('keys').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
async function localWrappingKey():Promise<CryptoKey>{let key=await dbGet<CryptoKey>('device-wrap-key');if(!key){key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await dbPut('device-wrap-key',key)}return key}
async function storeChatKey(chatId:string,version:number,rawKey:Uint8Array){
 const protectedText=transformChatKeyRepresentation(b64(rawKey));const iv=crypto.getRandomValues(new Uint8Array(12));const wrapping=await localWrappingKey();
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(`frexpress-local-chat-key-v1|${chatId}|${version}`)},wrapping,encoder.encode(protectedText));
 await dbPut(`chat-key:${chatId}:${version}`,{iv:b64(iv),cipher:b64(cipher)});
}
async function loadChatKey(chatId:string,version:number):Promise<CryptoKey|null>{
 const record=await dbGet<{iv:string;cipher:string}>(`chat-key:${chatId}:${version}`);if(!record)return null;
 try{const wrapping=await localWrappingKey();const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(record.iv),additionalData:encoder.encode(`frexpress-local-chat-key-v1|${chatId}|${version}`)},wrapping,un64(record.cipher));const raw=un64(restoreChatKeyRepresentation(new TextDecoder().decode(plain)));return await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt'])}catch{return null}
}
async function deriveWrappingKey(sharedSecret:Uint8Array,chatId:string,userId:string,version:number,requestId:string,sessionId:string,usage:'wrap'|'unwrap'){
 const material=await crypto.subtle.importKey('raw',sharedSecret,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(`frexpress-kem-v1|${chatId}|${version}`),info:encoder.encode(`recipient:${userId}|request:${requestId}|session:${sessionId}`)},material,{name:'AES-GCM',length:256},false,[usage==='wrap'?'encrypt':'decrypt']);
}
async function obtainSharedChatKey(chatId:string,userId:string,requestedVersion?:number):Promise<{key:CryptoKey;version:number;nextRotateAt:string}>{
 if(!supabase)throw new Error('Supabase is not configured.');
 if(requestedVersion){const cached=await loadChatKey(chatId,requestedVersion);if(cached)return {key:cached,version:requestedVersion,nextRotateAt:''}}
 if(!requestedVersion){const latest=await dbGet<{version:number;nextRotateAt:string}> (`chat-key-current:${chatId}`);if(latest&&new Date(latest.nextRotateAt).getTime()>Date.now()){const cached=await loadChatKey(chatId,latest.version);if(cached)return {key:cached,version:latest.version,nextRotateAt:latest.nextRotateAt}}}
 const pair=ml_kem768.keygen();const requestId=crypto.randomUUID();const sessionId=getSessionJti();if(!sessionId)throw new Error('The authenticated session identifier is unavailable. Sign in again before exchanging chat keys.');
 try{
  const {data,error}=await supabase.functions.invoke('chat-key-exchange',{body:{chat_id:chatId,public_key:b64(pair.publicKey),request_id:requestId,session_id:sessionId,...(requestedVersion?{key_version:requestedVersion}:{})}});
  if(error)throw new Error(error.message||'Secure chat-key exchange failed.');
  if(!data?.key_version||!data?.kem_ciphertext||!data?.wrapped_key||!data?.iv||data.session_id!==sessionId)throw new Error('The key service returned an incomplete envelope.');
  const version=Number(data.key_version);const shared=ml_kem768.decapsulate(un64(data.kem_ciphertext),pair.secretKey);
  const wrapping=await deriveWrappingKey(shared,chatId,userId,version,requestId,sessionId,'unwrap');
  const aad=encoder.encode(`frexpress-chat-key-envelope-v1|${chatId}|${userId}|${version}|${requestId}|${sessionId}`);
  const raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(data.iv),additionalData:aad},wrapping,un64(data.wrapped_key)));
  if(raw.length!==32)throw new Error('The chat key has an invalid length.');
  await storeChatKey(chatId,version,raw);
  if(!requestedVersion)await dbPut(`chat-key-current:${chatId}`,{version,nextRotateAt:String(data.next_rotate_at||'')});
  const key=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  raw.fill(0);shared.fill(0);
  return {key,version,nextRotateAt:String(data.next_rotate_at||'')};
 }finally{pair.secretKey.fill(0)}
}

async function legacyChatPair(chatId:string,epoch:number):Promise<CryptoKeyPair|null>{return legacyDbGet<CryptoKeyPair>(`${chatId}:${epoch}`)}
async function deriveLegacyChatKey(chatId:string,epoch:number,peerPublic:string,pair:CryptoKeyPair){const publicKey=await crypto.subtle.importKey('raw',un64(peerPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);const shared=await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},pair.privateKey,256);const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(`frexpress2:${chatId}:${epoch}`),info:encoder.encode('chat-message-encryption-v2')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function getLegacyChatKeyState(chatId:string,userId:string,peerIds:string[],epoch:number):Promise<ChatKeyState>{const pair=await legacyChatPair(chatId,epoch);if(!pair)throw new Error('The original local key for this saved message is unavailable.');if(!supabase)throw new Error('Supabase is not configured.');const peers=[...new Set(peerIds)].filter(id=>id!==userId);const {data,error}=await supabase.from('chat_key_bundles').select('user_id,public_key').eq('chat_id',chatId).eq('epoch',epoch).in('user_id',peers);if(error)throw error;const byUser=new Map<string,string>((data||[]).map((r:any)=>[String(r.user_id),String(r.public_key)]));const keys=new Map<string,CryptoKey>();for(const peer of peers){const pub=byUser.get(peer);if(pub)keys.set(peer,await deriveLegacyChatKey(chatId,epoch,pub,pair))}return {epoch,anonymousEpoch:epochNow(),ready:keys.size===peers.length,waitingFor:peers.length-keys.size,keys,publicKeys:byUser}}
async function ensureLegacyAnonymousKey(chatId:string,userId:string,epoch:number,pair:CryptoKeyPair){
 if(!supabase)throw new Error('Supabase is not configured.');const {data,error}=await supabase.from('chat_key_bundles').select('id').eq('chat_id',chatId).eq('user_id',userId).eq('epoch',epoch).maybeSingle();if(error)throw error;if(!data){const raw=await crypto.subtle.exportKey('raw',pair.publicKey);const result=await supabase.from('chat_key_bundles').insert({chat_id:chatId,user_id:userId,epoch,public_key:b64(raw)});if(result.error&&result.error.code!=='23505')throw result.error}
}
export type ChatKeyState={epoch:number;anonymousEpoch:number;ready:boolean;waitingFor:number;keys:Map<string,CryptoKey>;publicKeys:Map<string,string>};
export async function getChatKey(chatId:string,userId:string,peerIds:string[],epoch?:number,keyScheme?:string):Promise<ChatKeyState>{
 if(keyScheme==='legacy-v1'||(!keyScheme&&epoch!==undefined&&epoch>1000)){const legacy=await getLegacyChatKeyState(chatId,userId,peerIds,epoch??currentChatEpoch());const anonymousEpoch=epochNow();const anonymousPair=await legacyLocalPair(chatId,anonymousEpoch);await ensureLegacyAnonymousKey(chatId,userId,anonymousEpoch,anonymousPair);return legacy}
 const shared=await obtainSharedChatKey(chatId,userId,epoch);const ids=[...new Set([userId,...peerIds])];const keys=new Map<string,CryptoKey>();ids.forEach(id=>keys.set(id,shared.key));
 const anonymousEpoch=epochNow();const anonymousPair=await legacyLocalPair(chatId,anonymousEpoch);await ensureLegacyAnonymousKey(chatId,userId,anonymousEpoch,anonymousPair);
 const peers=ids.filter(id=>id!==userId);let publicKeys=new Map<string,string>();if(peers.length&&supabase){const {data,error}=await supabase.from('chat_key_bundles').select('user_id,public_key').eq('chat_id',chatId).eq('epoch',anonymousEpoch).in('user_id',peers);if(error)throw error;publicKeys=new Map((data||[]).map((r:any)=>[String(r.user_id),String(r.public_key)]))}
 return {epoch:shared.version,anonymousEpoch,ready:true,waitingFor:0,keys,publicKeys};
}
export async function encryptForChat(_chatId:string,plain:Uint8Array,keyMap:Map<string,CryptoKey>,senderId:string){
 const values=[...keyMap.values()];const first=values[0];if(!first)throw new Error('The chat encryption key is unavailable.');const encrypted:Record<string,string>={};
 const unique=new Set(values);
 if(unique.size===1){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},first,plain);const packet=JSON.stringify({iv:b64(iv),data:b64(data)});for(const recipient of keyMap.keys())encrypted[recipient]=packet;if(!encrypted[senderId])encrypted[senderId]=packet;return encrypted}
 for(const [recipient,key] of keyMap){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);encrypted[recipient]=JSON.stringify({iv:b64(iv),data:b64(data)})}
 if(!encrypted[senderId]){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},first,plain);encrypted[senderId]=JSON.stringify({iv:b64(iv),data:b64(data)})}return encrypted;
}
export async function decryptForChat(ciphertexts:Record<string,string>,userId:string,_senderId:string,keyMap:Map<string,CryptoKey>){
 const packetText=ciphertexts?.[userId];if(!packetText)throw new Error('No encrypted copy was addressed to this participant.');const key=keyMap.get(_senderId)||keyMap.values().next().value as CryptoKey|undefined;if(!key)throw new Error('The chat encryption key is unavailable.');const packet=JSON.parse(packetText);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(packet.iv)},key,un64(packet.data));return new Uint8Array(plain);
}
export function currentChatEpoch(){return epochNow()}

// Anonymous group messages retain their pre-existing ephemeral recipient-key exchange.
async function legacyLocalPair(chatId:string,epoch:number){let pair=await legacyDbGet<CryptoKeyPair>(`${chatId}:${epoch}`);if(!pair){pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']) as CryptoKeyPair;await legacyDbPut(`${chatId}:${epoch}`,pair)}return pair}
async function deriveLegacy(chatId:string,epoch:number,peerPublic:string,pair:CryptoKeyPair,usage:'encrypt'|'decrypt'){
 const publicKey=await crypto.subtle.importKey('raw',un64(peerPublic),{name:'ECDH',namedCurve:'P-256'},false,[]);const shared=await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},pair.privateKey,256);const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(`frexpress2:${chatId}:${epoch}`),info:encoder.encode('anonymous-chat-message-v2')},material,{name:'AES-GCM',length:256},false,[usage]);
}
export async function encryptAnonymousForChat(chatId:string,epoch:number,plain:Uint8Array,publicKeys:Map<string,string>,recipientIds:string[]){
 const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']) as CryptoKeyPair;const senderPublic=b64(await crypto.subtle.exportKey('raw',ephemeral.publicKey));const ciphertexts:Record<string,string>={};for(const recipient of recipientIds){const peer=publicKeys.get(recipient);if(!peer)continue;const key=await deriveLegacy(chatId,epoch,peer,ephemeral,'encrypt');const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);ciphertexts[recipient]=JSON.stringify({iv:b64(iv),data:b64(data)})}return {ciphertexts,senderPublic};
}
export async function decryptAnonymousForChat(chatId:string,epoch:number,ciphertexts:Record<string,string>,userId:string,senderPublic:string){
 const pair=await legacyLocalPair(chatId,epoch);const key=await deriveLegacy(chatId,epoch,senderPublic,pair,'decrypt');const packet=JSON.parse(ciphertexts[userId]);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(packet.iv)},key,un64(packet.data));return new Uint8Array(plain);
}
