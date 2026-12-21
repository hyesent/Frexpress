import { createClient } from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL as string|undefined;
const key=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;
export const configured=Boolean(url&&key&&url.startsWith('https://'));
export const supabase=configured?createClient(url!,key!,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
export const backend=(import.meta.env.VITE_BACKEND_URL as string|undefined)||'http://localhost:8000';
export async function api<T=any>(path:string,init:RequestInit={}){
  if(!supabase) throw new Error('Connect your Supabase project in the environment settings first.');
  const {data:{session}}=await supabase.auth.getSession();
  const res=await fetch(`${backend}/v1${path}`,{...init,headers:{'Content-Type':'application/json',Authorization:`Bearer ${session?.access_token||''}`,...init.headers}});
  const body=await res.json().catch(()=>null); if(!res.ok) throw new Error(body?.detail||body?.message||`Request failed (${res.status})`); return body as T;
}
