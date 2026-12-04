import {useKalshiJob,startKalshiJob,cancelKalshiJob,dismissKalshiPreview,setKalshiJobStatus} from './kalshiSyncJobs'
import {KalshiHistoricalImporter} from './KalshiHistoricalImporter'
import {addKalshiFlags,clearKalshiFlags} from './KalshiSyncReview'
import {prepareKalshiImports,reconcileAlreadyLoggedKalshi,verifyKalshiIdentity,type KalshiFill,type Candidate} from './kalshiImport'
import {useEffect,useState,type CSSProperties} from 'react'
type Row={id:string;fillId:string;orderId:string;date:string;ticker:string;title:string;side:string;action:string;count:string;price:string;fee:string;isNhl:boolean;review:string;detectedSport:string;legs:{ticker:string;side:string;title:string;resolved:boolean;source:string;nhlTicker:boolean}[]}
type Result={totalFills:number;nhl:Row[];unknown:Row[];unclassified:number;pages:number;complete:boolean;marketLookups:number;legLookups:number;unresolved:number;distinctNhlOrders:number;combos:number;categoryCounts:{unresolved:number;mixed:number;otherSports:number};comboTickerFallbacks:number;mixedLegs:number;unresolvedCombos:number;otherCombos:number;notice:string}
type API={kalshiSettings:()=>Promise<{configured:boolean;keyId?:string;error?:string}>;kalshiChoosePem:()=>Promise<{cancelled:boolean;path:string}>;kalshiSave:(id:string,p:string)=>Promise<unknown>;kalshiDisconnect:()=>Promise<unknown>;kalshiCheck:()=>Promise<unknown>;kalshiHistory:(date:string)=>Promise<Result>;kalshiSyncPreview:()=>Promise<Result>;kalshiSyncToday:(date:string)=>Promise<Result>}
const api=()=> (window as any).nhlTracker as API
const wrapper:CSSProperties={border:'1px solid #28685a',borderRadius:12,background:'#0c1c25',padding:16,color:'#e5f4f7',margin:'12px auto',maxWidth:1200}
const button:CSSProperties={background:'#096d55',color:'#fff',border:'1px solid #23aa87',borderRadius:7,padding:'9px 14px',fontWeight:700,cursor:'pointer'}
const input:CSSProperties={background:'#101f2b',border:'1px solid #385566',borderRadius:6,padding:9,color:'#fff',minWidth:250}
const successNoticeModeKey='kalshi:successNoticeMode'
const successNoticeSecondsKey='kalshi:successNoticeSeconds'
const importNoticeModeKey='kalshi:importNoticeMode'
const importNoticeSecondsKey='kalshi:importNoticeSeconds'
const defaultSuccessNoticeSeconds=10
const readNoticeSeconds=(key:string)=>{
 const value=Number(localStorage.getItem(key))
 return Number.isInteger(value)&&value>=1&&value<=3600?value:defaultSuccessNoticeSeconds
}

function KalshiNoticeSetting({label,modeKey,secondsKey,allowHide=false}:{label:string;modeKey:string;secondsKey:string;allowHide?:boolean}){
 const [mode,setMode]=useState(()=>localStorage.getItem(modeKey)||'fade')
 const [seconds,setSeconds]=useState(()=>String(readNoticeSeconds(secondsKey)))
 return <div style={{display:'flex',alignItems:'end',flexWrap:'wrap',gap:12}}>
  <label style={{display:'grid',gap:5,color:'#b5cbd6',fontSize:12,fontWeight:700}}>{label}
   <select style={{...input,minWidth:180,colorScheme:'dark'}} value={mode} onChange={e=>{
    setMode(e.target.value)
    localStorage.setItem(modeKey,e.target.value)
   }}>
    <option value="fade">Fade after a delay</option>
    <option value="stay">Keep visible</option>
    {allowHide&&<option value="hide">Hide</option>}
   </select>
  </label>
  {mode==='fade'&&<label style={{display:'grid',gap:5,color:'#b5cbd6',fontSize:12,fontWeight:700}}>Seconds before fading
   <input style={{...input,minWidth:0,width:125,colorScheme:'dark'}} type="number" min={1} max={3600} step={1} value={seconds}
    onChange={e=>{
     setSeconds(e.target.value)
     const value=e.target.valueAsNumber
     if(Number.isInteger(value)&&value>=1&&value<=3600)localStorage.setItem(secondsKey,String(value))
    }}
    onBlur={()=>setSeconds(String(readNoticeSeconds(secondsKey)))}/>
  </label>}
 </div>
}

function useKalshiNotice(enabled:boolean, timestamp:number|null, modeKey:string, secondsKey:string) {
 const [visibleAt,setVisibleAt]=useState<number|null>(null)
 useEffect(()=>{
  if(!enabled||timestamp===null)return
  const mode=localStorage.getItem(modeKey)
  if(mode==='hide')return
  const remaining=readNoticeSeconds(secondsKey)*1000-(Date.now()-timestamp)
  if(mode!=='stay'&&remaining<=0)return
  setVisibleAt(timestamp)
  if(mode==='stay')return
  const timeout=window.setTimeout(()=>setVisibleAt(null),remaining)
  return ()=>window.clearTimeout(timeout)
 },[enabled,timestamp,modeKey,secondsKey])
 return enabled&&visibleAt!==null&&visibleAt===timestamp
}

export function KalshiNHLSettings({mode='settings',bets=[],setBets,unitSize=1,canSave=false}:{mode?:'settings'|'history';bets?:any[];setBets?:any;unitSize?:number;canSave?:boolean}){
 const [state,setState]=useState<{configured:boolean;keyId?:string;error?:string}>({configured:false})
 const [id,setId]=useState(''),[pem,setPem]=useState('')
 const [busy,setBusy]=useState(false),[msg,setMsg]=useState('')
 const refresh=async()=>{const s=await api().kalshiSettings();setState(s)}
 useEffect(()=>{refresh().catch(e=>setMsg(String(e)))},[])
 async function run(fn:()=>Promise<void>){setBusy(true);setMsg('');try{await fn()}catch(e:any){setMsg(String(e?.message||e))}finally{setBusy(false)}}
 return <section style={wrapper}><h2 style={{margin:'0 0 6px'}}>{mode==='history'?'Kalshi Sync Historical Backfill':'Kalshi Sync Settings'}</h2>{mode==='settings'&&<p>Set up your read-only Kalshi connection once. Private key data is encrypted locally on this computer, never stored in the cloud wager account.</p>}
 <p style={{color:state.configured?'#8ee2b8':'#f3c988'}}>{state.configured?'✓ Connection saved ('+state.keyId+')':'No saved Kalshi connection'} {state.error}</p>
 {mode==='settings'&&<div style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'end'}}>
 <label style={{display:'grid',gap:5}}>API Key ID<input style={input} value={id} placeholder={state.configured?'Configured — enter ID only to replace':'Key ID, not your private key'} onChange={e=>setId(e.target.value)}/></label>
 <label style={{display:'grid',gap:5}}>Local private key file<span style={{display:'flex',gap:8,alignItems:'center',minHeight:38}}><span>{pem?pem.split(/[\\/]/).pop():'No PEM selected'}</span><button style={button} disabled={busy} onClick={()=>run(async()=>{const r=await api().kalshiChoosePem();if(!r.cancelled)setPem(r.path)})}>Choose PEM</button></span></label>
 <button style={button} disabled={busy||!id||!pem} onClick={()=>run(async()=>{await api().kalshiSave(id,pem);setPem('');setId('');await refresh();setMsg('Key securely saved and test connection succeeded.')})}>Save & Test</button>
 <button style={button} disabled={busy||!state.configured} onClick={()=>run(async()=>{await api().kalshiCheck();setMsg('Kalshi connection verified.')})}>Test Saved Connection</button>
 <button style={{...button,background:'#59303a',borderColor:'#915664'}} disabled={busy||!state.configured} onClick={()=>run(async()=>{await api().kalshiDisconnect();await refresh();setMsg('Saved credentials cleared.')})}>Remove Connection</button>
 </div>}
 {mode==='settings'&&<section aria-label="Toolbar sync notices" style={{marginTop:16,border:'1px solid #294455',borderRadius:8,background:'#101f2b',padding:14,display:'grid',gap:12}}>
  <h3 style={{margin:0,fontSize:14,color:'#e5f4f7'}}>Toolbar sync notices</h3>
  <KalshiNoticeSetting label="Sync Successful" modeKey={successNoticeModeKey} secondsKey={successNoticeSecondsKey}/>
  <KalshiNoticeSetting label="Wagers submitted for import" modeKey={importNoticeModeKey} secondsKey={importNoticeSecondsKey} allowHide/>
 </section>}
 {mode==='settings'&&msg&&<p role="status" style={{padding:10,background:'#173441',borderRadius:6}}>{msg}</p>}
 {mode==='history'&&<KalshiHistoricalImporter bets={bets} setBets={setBets} unitSize={unitSize} canSave={canSave}/>}</section>
}
export function KalshiNHLSync({date,selectedSlate,bets,setBets,unitSize,slateDfo,games,canSave,toolbar=false}:{date:string;selectedSlate:string;bets:any[];setBets:any;unitSize:number;slateDfo:Record<string,any>;games:any[];canSave:boolean;toolbar?:boolean}){
 const [toolbarPanel,setToolbarPanel]=useState<'history'|'review'|null>(null)
 const job=useKalshiJob('daily')
 const {busy,preview,skipDetails}=job as typeof job & {preview:{date:string;items:Candidate[];skipped:number;orders:number}|null;skipDetails:{id:string;reason:string;description:string}[]}
 const msg=job.msg
 const showSuccess=useKalshiNotice(toolbar&&job.phase==='done',job.finishedAt,successNoticeModeKey,successNoticeSecondsKey)
 const showImportCount=useKalshiNotice(toolbar&&!busy&&job.phase==='done',job.lastImportAt,importNoticeModeKey,importNoticeSecondsKey)
 const timestamp=job.finishedAt===null?'':new Date(job.finishedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
 const sync=()=>startKalshiJob('daily',async ctx=>{

   const easternParts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
   const today=(k:string)=>easternParts.find(p=>p.type===k)?.value||''
   const easternToday=today('year')+'-'+today('month')+'-'+today('day')
   if(date!==easternToday)throw Error('Daily Sync only accepts wagers placed today ('+easternToday+' Eastern). Use Historical Backfill for earlier dates.')
   if(selectedSlate!==date)throw Error('Select today’s NHL slate before importing. Current DFO lineups belong to the selected slate.')
   if(!canSave)throw Error('Wait until account wager synchronization is ready.')
   if(!Number.isFinite(unitSize)||unitSize<=0)throw Error('Set a positive unit size in Settings.')
   const res=await api().kalshiSyncToday(date)
   ctx.assertActive()
   // Daily Sync is exclusively for the current placement date.
   // Historical Sync handles all older wagers and their original game slates.
   const todayFills=(res.nhl as KalshiFill[]).filter(f=>f.date===date)
   const allSlates=[{date,dfo:slateDfo,games}]
   const teams=[...new Set(allSlates.flatMap(s=>s.games.flatMap(g=>['homeTeam','awayTeam'].map(side=>{
    const t=g?.[side];return String(t?.abbrev?.default||t?.abbrev||t?.triCode||'').toUpperCase()
   }).filter(Boolean))))]
   const rosterCache=new Map<string,any>()
   const roster=async(team:string)=>{
    if(!rosterCache.has(team))rosterCache.set(team,await (window as any).nhlTracker.roster(team))
    return rosterCache.get(team)
   }
   const rosterPlayers:Record<string,string[]>={}
   await Promise.all(teams.map(async team=>{
    try{
     const raw=await roster(team)
     const names=new Set<string>()
     const seen=new WeakSet<object>()
     const walk=(x:any)=>{
      if(Array.isArray(x)){x.forEach(walk);return}
      if(!x||typeof x!=='object'||seen.has(x))return
      seen.add(x)
      const label=(v:any)=>typeof v==='string'?v:typeof v?.default==='string'?v.default:''
      const name=[label(x.firstName),label(x.lastName)].filter(Boolean).join(' ')||label(x.fullName)
      if(name&&Number(x.id||x.playerId)>0)names.add(name)
      Object.values(x).forEach(v=>{if(v&&typeof v==='object')walk(v)})
     }
     walk(raw)
     rosterPlayers[team]=[...names]
    }catch{/* Missing NHL roster is not evidence that the player is absent. */}
   }))
   ctx.assertActive()
   const {candidates,skipped,totalGroups}=prepareKalshiImports(todayFills,bets,slateDfo,games,unitSize,[],date,rosterPlayers)
   const verified=await verifyKalshiIdentity(candidates,roster)
   ctx.assertActive()
   ctx.assertActive()
   // IMPORTANT: Existing wagers are immutable during a daily Kalshi import.
   // Live DFO lineups can change or become unavailable after puck drop, so
   // reclassifying an already-saved OTHER bet on the next sync can turn it into
   // COMBOS. Only user-initiated editing may change a saved category.
   // Deduplicate existing Kalshi order IDs; import only genuinely new wagers.
   const ready=verified.accepted
   const skippedCount=skipped.length+verified.rejected.length
   // Expose the actual reason for each skipped order; do not mislabel all failures
   // as duplicates or require the user to edit wagering data blindly.
   const orderById=new Map<string,KalshiFill>()
   for(const fill of todayFills){
    orderById.set(fill.id,fill)
    if(fill.orderId&&fill.ticker)orderById.set('KALSHI-'+fill.orderId+'|'+fill.ticker,fill)
   }
   const diagnosis=[...skipped,...verified.rejected].map(item=>{
    const source=orderById.get(item.id)
    return {id:item.id,reason:item.reason,description:source?.title||source?.ticker||item.id}
   })
   ctx.update({skipDetails:diagnosis})

   // Persist actionable import failures for Settings > Kalshi Sync > Sync Review.
   // Already imported IDs and ordinary sells are not errors to repair.
   const source=new Map<string,KalshiFill>()
   for(const f of todayFills){
    source.set(f.id,f)
    if(f.orderId&&f.ticker)source.set('KALSHI-'+f.orderId+'|'+f.ticker,f)
   }
   clearKalshiFlags(skipped.filter(x=>/Already imported|Already recorded as a matching Kalshi bet/i.test(x.reason)).map(x=>x.id))
   const flags=[...skipped,...verified.rejected].filter(x=>!/Already imported|Already recorded as a matching Kalshi bet|Not a YES-side purchase/i.test(x.reason)).map(x=>{
    const f=source.get(x.id)
    return {id:x.id,date:f?.date||date,ticker:f?.ticker||'',description:f?.title||'',reason:x.reason}
   })
   ctx.assertActive()
   if(flags.length)addKalshiFlags(flags)
   if(!ready.length){
    const already=skipped.filter(x=>/Already imported|Already recorded as a matching manually logged Kalshi bet/.test(x.reason)).length
    const reasons=[...new Map(diagnosis.filter(x=>!/^Already (imported|recorded)/.test(x.reason)).map(x=>[x.reason,true])).keys()]
    ctx.update({msg:'No new wagers · '+totalGroups+' Kalshi orders scanned · '+already+' exact duplicates · '+(skippedCount-already)+' skipped for other reasons. '+(reasons.length?'See individual reasons below.':'')})

    return
   }
   ctx.update({preview:{date,items:ready,skipped:skippedCount,orders:totalGroups}})
   ctx.update({msg:ready.length+' new Kalshi wager'+(ready.length===1?'':'s')+' found. Review the batch below, then choose Import All.'})
  ctx.assertActive()
 }, {notify: !toolbar})
 const importAll=()=>{
  if(!preview||busy)return
  if(!canSave||preview.date!==date){dismissKalshiPreview('daily','Account or date changed. Run Sync Kalshi Bets again.');return}
  const newBets=preview.items.map(c=>c.bet)
  // Keep the same ID and manually-entered-wager checks in the final React state update.
  setBets((old:any[])=>{
   const ids=new Set(old.map(b=>String(b.id)))
   const eligible=reconcileAlreadyLoggedKalshi(preview.items,old).available
   const allowed=new Set(eligible.map(c=>c.id))
   const additions=newBets.filter(b=>allowed.has(b.id)&&!ids.has(b.id))
   return additions.length?[...old,...additions]:old
  })
  clearKalshiFlags(preview.items.map(c=>c.id))
  setKalshiJobStatus('daily','Import submitted · '+newBets.length+' eligible Kalshi wager'+(newBets.length===1?'':'s')+' · '+preview.skipped+' skipped or already logged. Check Bet Tracker and cloud save status. Imported wagers begin PENDING.',null,preview.items.map(c=>c.legs.map(l=>l.player+' '+l.qty+'+ '+l.stat).join(' + ')))
 }
 const syncDetails=<>
  {!toolbar&&<button style={button} disabled={busy||!canSave} onClick={sync}>{busy?'↻ Syncing Today’s Kalshi Bets…':'↻ Sync Today’s Kalshi Bets'}</button>}
  {busy&&<button style={{...button,background:'#6a3441',marginLeft:10}} onClick={cancelKalshiJob}>Cancel Running Sync</button>}
  {msg&&<p role="status" style={{color:'#b8d4e1',margin:'8px auto',maxWidth:1000}}>{msg}</p>}
  {skipDetails.length>0&&<details style={{...wrapper,textAlign:'left',marginTop:8}}>
   <summary style={{cursor:'pointer',fontWeight:700}}>Kalshi sync diagnostics · {skipDetails.length} skipped item{skipDetails.length===1?'':'s'}</summary>
   <p style={{fontSize:12,color:'#a9c7d3'}}>These are the reasons returned by the importer. No skipped bet was automatically added.</p>
   <div style={{maxHeight:260,overflowY:'auto'}}>
   {skipDetails.map((item,i)=><div key={item.id+'-'+i} style={{padding:'9px 0',borderBottom:'1px solid #294855',fontSize:12}}>
    <strong style={{color:'#efc28f'}}>{item.reason}</strong><div style={{marginTop:3}}>{item.description}</div>
    <div style={{fontSize:10,color:'#86a8b9',overflowWrap:'anywhere'}}>{item.id}</div>
   </div>)}
   </div>
  </details>}
  {preview&&<section aria-label="Kalshi import preview" style={{...wrapper,maxWidth:1050,textAlign:'left',marginTop:12}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
    <strong style={{fontSize:16}}>Review Kalshi Imports · {preview.items.length} new wager{preview.items.length===1?'':'s'}</strong>
    <span style={{fontSize:12,color:'#afc9d6'}}>{preview.orders} orders reviewed · {preview.skipped} safely skipped</span>
   </div>
   <div style={{maxHeight:320,overflowY:'auto',overscrollBehavior:'contain',margin:'12px 0',borderTop:'1px solid #294855'}}>
    {preview.items.map(c=><div key={c.id} style={{borderBottom:'1px solid #294855',padding:'11px 4px',display:'flex',justifyContent:'space-between',gap:16,flexWrap:'wrap'}}>
     <div><b>{c.legs.map(l=>l.player+' '+l.qty+'+ '+l.stat).join(' + ')}</b><div style={{color:'#9dbacb',fontSize:11,marginTop:4}}>{c.category} · {c.ticker}</div></div>
     <div style={{fontWeight:700,whiteSpace:'nowrap'}}>${c.risk.toFixed(2)} · {c.units.toFixed(2)}u · {c.odds>=0?'+':''}{c.odds}</div>
    </div>)}
   </div>
   <p style={{fontSize:12,color:'#e8bc83'}}>Only fully verified YES purchases are included. All imported wagers begin pending; Kalshi settlement reconciliation is not enabled yet.</p>
   <div style={{display:'flex',gap:10,justifyContent:'flex-end',flexWrap:'wrap'}}>
    <button style={{...button,background:'#193644',borderColor:'#446272'}} onClick={()=>dismissKalshiPreview('daily','Import dismissed. No wagers changed.')}>Cancel</button>
    <button style={button} disabled={!canSave} onClick={importAll}>Import All {preview.items.length} Wager{preview.items.length===1?'':'s'}</button>
   </div>
  </section>}
 </>
 if(!toolbar)return <div style={{padding:'8px 16px',textAlign:'center'}}>{syncDetails}</div>
 const failed=job.phase==='error'
 const needsReview=job.phase==='done'&&!!preview
 const showHistory=failed&&toolbarPanel==='history'
 const showReview=needsReview&&toolbarPanel==='review'
 const status=busy?'Syncing…':job.phase==='done'?'✓ Sync Successful':job.phase==='cancelled'?'Sync Cancelled':''
 const detailButton:CSSProperties={background:'transparent',border:0,padding:0,fontSize:11,fontWeight:700,cursor:'pointer',textDecoration:'underline',whiteSpace:'nowrap'}
 return <div style={{position:'relative',display:'flex',alignItems:'center',gap:8}}>
  {(busy||showSuccess)&&status&&<span role="status" style={{fontSize:11,fontWeight:700,whiteSpace:'nowrap',color:job.phase==='done'?'#75efb2':'#b8d4e1'}}>{status}{!busy&&timestamp?' · '+timestamp:''}</span>}
  {showImportCount&&job.lastImports.length>0&&<span role="status" style={{fontSize:11,fontWeight:700,whiteSpace:'nowrap',color:'#75efb2'}}>
   {job.lastImports.length} {job.lastImports.length===1?'bet':'bets'} submitted
  </span>}
  {failed&&<button type="button" style={{...detailButton,color:'#ff9eaa'}} aria-expanded={showHistory}
   onClick={()=>setToolbarPanel(showHistory?null:'history')}>Sync Error · {timestamp}</button>}
  {needsReview&&<button type="button" style={{...detailButton,color:'#a5dfff'}} aria-expanded={showReview}
   onClick={()=>setToolbarPanel(showReview?null:'review')}>Review Imports</button>}
  <button type="button" className="kalshiToolbarSync"
   title={selectedSlate!==date?'Select today’s slate to sync Kalshi wagers':undefined}
   disabled={!canSave||selectedSlate!==date||busy||needsReview}
   onClick={()=>{setToolbarPanel(null);sync()}}>SYNC KALSHI</button>
  {(showHistory||showReview)&&<div style={{...wrapper,position:'absolute',zIndex:100,right:0,top:'calc(100% + 8px)',width:'min(480px, 85vw)',maxHeight:'70vh',overflowY:'auto',background:'#101e29',boxShadow:'0 8px 24px #0009'}}>
   <button type="button" onClick={()=>setToolbarPanel(null)} style={{float:'right'}} aria-label="Close Kalshi sync details">×</button>
   {showHistory?<div style={{textAlign:'left',overflowWrap:'anywhere'}}>
    <strong>Latest Kalshi Sync{timestamp?' · '+timestamp:''}</strong>
    <p>{msg||'No sync results yet.'}</p>
    {job.lastImports.length>0&&<><strong>Last batch submitted for import</strong>
     <ul>{job.lastImports.map((name,i)=><li key={i}>{name}</li>)}</ul></>}
   </div>:syncDetails}
  </div>}
 </div>
}
