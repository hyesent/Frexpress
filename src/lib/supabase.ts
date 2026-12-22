import { createClient } from '@supabase/supabase-js';
export const SUPABASE_URL=import.meta.env.VITE_SUPABASE_URL as string|undefined;
export const SUPABASE_ANON_KEY=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;
const url=SUPABASE_URL;
const key=SUPABASE_ANON_KEY;
export const configured=Boolean(url&&key&&url.startsWith('https://'));
export const AUTH_TOKEN_KEY='frexpress-access-token';
export const getAccessToken=()=>{try{return localStorage.getItem(AUTH_TOKEN_KEY)||''}catch{return ''}};
export const setAccessToken=(token:string|null)=>{try{if(token)localStorage.setItem(AUTH_TOKEN_KEY,token);else localStorage.removeItem(AUTH_TOKEN_KEY)}catch{}};
export const getSessionJti=()=>{try{const token=getAccessToken();const payload=JSON.parse(atob((token.split('.')[1]||'').replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil((token.split('.')[1]||'').length/4)*4,'=')));return payload.jti||''}catch{return ''}};
export const getCurrentUserId=()=>{try{const raw=localStorage.getItem('frexpress-user');return raw?JSON.parse(raw).id||'':''}catch{return ''}};
export const supabase=configured?createClient(url!,key!,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},accessToken:async()=>getAccessToken()||null}):null;
export const backend=(import.meta.env.VITE_BACKEND_URL as string|undefined)||'http://localhost:8000';
// FastAPI is intentionally reserved for custom-auth/session lifecycle, device management,
// Spaces signaling/relay and ephemeral chat transport. Ordinary social CRUD lives in social.ts
// and talks to Supabase/Postgres directly under the caller's RLS-protected JWT.
export async function api<T=any>(path:string,init:RequestInit={}){
  const token=getAccessToken();
  const res=await fetch(`${backend}/v1${path}`,{...init,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,...init.headers}});
  const body=await res.json().catch(()=>null); if(!res.ok) throw new Error(body?.detail||body?.message||`Request failed (${res.status})`); return body as T;
}
