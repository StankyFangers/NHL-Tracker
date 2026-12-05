import {useSyncExternalStore} from 'react'

import type {Candidate} from './kalshiImport'
import {syncResearch} from './comboResearchSync'

export type KalshiKind='daily'|'history'
export type KalshiJobState={
 lastDailyBatch:{owner:string;items:Candidate[]}|null
 finishedAt:number|null;lastImports:string[];lastImportAt:number|null
 busy:boolean;msg:string;preview:any;skipDetails:any[];failures:any[];phase:'idle'|'running'|'done'|'cancelled'|'error'
}
const initial=():KalshiJobState=>({lastDailyBatch:null,finishedAt:null,lastImports:[],lastImportAt:null,busy:false,msg:'',preview:null,skipDetails:[],failures:[],phase:'idle'})
const state:Record<KalshiKind,KalshiJobState>={daily:initial(),history:initial()}
const listeners=new Set<()=>void>()
let current:{kind:KalshiKind;id:number}|null=null
let sequence=0
const notify=()=>{
 for(const listener of [...listeners])listener()
}
const subscribe=(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn)}
export const getKalshiJob=(kind:KalshiKind)=>state[kind]
export const useKalshiJob=(kind:KalshiKind)=>useSyncExternalStore(subscribe,()=>state[kind],()=>state[kind])
const change=(kind:KalshiKind,patch:Partial<KalshiJobState>)=>{
 state[kind]={...state[kind],...patch};notify()
}
const safeNotify=(title:string,body:string)=>{
 try{void (window as any).nhlTracker?.notify?.(title,body)?.catch?.(()=>{})}catch{/* Notifications are optional. */}
}
export type KalshiJobContext={
 assertActive:()=>void
 update:(patch:Partial<KalshiJobState>)=>void
}
export function startKalshiJob(kind:KalshiKind,task:(job:KalshiJobContext)=>Promise<void>,{notify=true}={}){
 if(current||state[kind].busy)return false
 const id=++sequence
 current={kind,id}
 change(kind,{...initial(),lastDailyBatch:state[kind].lastDailyBatch,lastImports:state[kind].lastImports,lastImportAt:state[kind].lastImportAt,busy:true,phase:'running',msg:kind==='history'?'Scanning Kalshi history…':'Scanning today’s Kalshi wagers…'})
 const active=()=>current?.id===id&&current.kind===kind
 const ctx:KalshiJobContext={
  assertActive:()=>{if(!active())throw Error('SYNC_CANCELLED')},
  update:(patch)=>{if(active())change(kind,patch)}
 }
 void (async()=>{
  try{
   await task(ctx)
   if(!active())return
   change(kind,{busy:false,phase:'done',finishedAt:Date.now()})
   void Promise.resolve().then(()=>syncResearch()).then(
    result=>reportResearch('Combo Research synced · '+result.received+' rows received.'),
    ()=>reportResearch('Combo Research unavailable. Retry with Sync Cloud in Combo Research.')
   )
   function reportResearch(message:string){
    if(sequence===id)change(kind,{msg:state[kind].msg+' '+message})
   }
   if(notify)safeNotify('Kalshi '+(kind==='history'?'Historical':'Daily')+' Sync finished',state[kind].msg||'Return to NHL Tracker to review the results.')
  }catch(e:any){
   if(!active())return
   const msg='Kalshi sync failed: '+String(e?.message||e)
   change(kind,{busy:false,phase:'error',msg,finishedAt:Date.now()})
   if(notify)safeNotify('Kalshi Sync failed',msg)
  }finally{if(active())current=null}
 })()
 return true
}
export function cancelKalshiJob(){
 if(!current)return
 const kind=current.kind
 current=null
 try{void (window as any).nhlTracker?.kalshiCancel?.()?.catch?.(()=>{})}catch{/* Cancel locally regardless of IPC availability. */}
 change(kind,{busy:false,phase:'cancelled',finishedAt:Date.now(),preview:null,msg:'Sync cancelled. No scan results were imported. Any in-flight API request may finish, but its results will be ignored.'})
}
export function dismissKalshiPreview(kind:KalshiKind,msg:string){
 if(state[kind].busy)return
 change(kind,{preview:null,msg})
}
export function setKalshiJobStatus(kind:KalshiKind,msg:string,preview?:any,lastImports?:string[]){
 if(state[kind].busy)return
 change(kind,{msg,...(preview===undefined?{}:{preview}),...(lastImports?{lastImports,lastImportAt:Date.now()}:{})})
}
