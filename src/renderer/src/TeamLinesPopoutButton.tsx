import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {matchupStarter,type DfoGoalieFeed} from '../../shared/dfoStartingGoalies'

const tabs=['Forward Lines','Defense Pairs','PP Lines','Combos'] as const
type Matchup={id:number;away:string;home:string;startTimeUTC?:string}
type StatLine={g?:number;a?:number;p?:number;sog?:number}
type PlayerStats=Record<string,{l10?:StatLine;season?:StatLine}>
type Lines={forwardLines?:string[][];defensePairs?:string[][];pp1?:string[];pp2?:string[]}
type Props={matchups:Matchup[];selected:string;date:string;lineups:Record<string,Lines>;goalies?:DfoGoalieFeed;goaliesLoading:boolean;isConfirmed:(lineup:Lines,date:string)=>boolean}

const popupStyles=`
 :root { color-scheme:dark; font:15px/1.45 system-ui,sans-serif; color:#e6f1fa; background:#0a1928 }
 body { margin:20px }
 h1 { margin:0 0 12px; font-size:22px }
 button,select { font:inherit; color:inherit; background:#142c40; border:1px solid #416582; border-radius:6px; padding:7px 11px }
 button { cursor:pointer }
 button[aria-pressed=true] { background:#145447; border-color:#65d4a9 }
 .controls { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:14px }
 .goalie { display:grid; gap:4px; padding:12px; margin:14px 0; border:1px solid #487795; border-radius:8px; background:#142c40 }
 .goalie strong { font-size:20px }
 .goalie small { color:#bcd4e6 }
 .unit { display:grid; grid-template-columns:95px 1fr; gap:10px; border-bottom:1px solid #304759; padding:10px 0 }
 .players { display:flex; flex-wrap:wrap; gap:8px }
 .player { background:#142c40; border-radius:6px; padding:7px 9px; flex:1 1 150px }
 .player strong { display:block; margin-bottom:3px }
 .player small { display:block; color:#bcd4e6; font-variant-numeric:tabular-nums }
 .goalieStats { display:flex; gap:18px; font-variant-numeric:tabular-nums }
 .combo { border:1px solid #304759; border-radius:6px; padding:10px; margin:9px 0 }
 .combo > b { display:block; margin-bottom:7px }
`

export function TeamLinesPopoutButton({matchups,selected,date,lineups,goalies,goaliesLoading,isConfirmed}:Props){
 const child=useRef<Window|null>(null)
 const [body,setBody]=useState<HTMLElement|null>(null)
 const [blocked,setBlocked]=useState(false)
 const [gameId,setGameId]=useState<number|null>(null)
 const [side,setSide]=useState<'away'|'home'>('away')
 const [tab,setTab]=useState<(typeof tabs)[number]>('Forward Lines')
 const game=matchups.find(match=>match.id===gameId)??matchups.find(match=>String(match.id)===selected)??matchups[0]
 useEffect(()=>()=>{child.current?.close()},[])
 useEffect(()=>{setGameId(null);setSide('away')},[selected,date])

 function open(){
  if(child.current&&!child.current.closed){child.current.focus();return}
  const popup=window.open('about:blank','nhlTrackerTeamLines','popup,width=720,height=620,resizable=yes,scrollbars=yes')
  setBlocked(!popup)
  if(!popup)return
  child.current=popup
  popup.document.title='Team Lines · NHL Tracker'
  const style=popup.document.createElement('style')
  style.textContent=popupStyles
  popup.document.head.appendChild(style)
  popup.addEventListener('pagehide',()=>{
   if(child.current===popup){child.current=null;setBody(null)}
  },{once:true})
  setBody(popup.document.body)
 }

 const team=game?.[side]
 const opponent=game?.[side==='away'?'home':'away']
 const starter=game&&team&&opponent?matchupStarter(goalies,date,opponent,team,game.startTimeUTC):undefined
 const lines=team?lineups[team]:undefined
 const [comboView,setComboView]=useState<'Projected'|'Confirmed'>('Projected')
 const [stats,setStats]=useState<{key:string;rows:PlayerStats;failed:boolean}>()
 const playerNames=JSON.stringify([...new Set([...(lines?.forwardLines??[]).flat(),...(lines?.defensePairs??[]).flat(),...(lines?.pp1??[]),...(lines?.pp2??[])])].sort())
 const statsKey=JSON.stringify([date,team,playerNames])
 useEffect(()=>{
  if(!body||!team||playerNames==='[]')return
  let active=true
  void window.nhlTracker.dfoPlayerStats(team,JSON.parse(playerNames)).then(
   rows=>{if(active)setStats({key:statsKey,rows,failed:false})},
   ()=>{if(active)setStats({key:statsKey,rows:{},failed:true})}
  )
  return ()=>{active=false}
 },[body,team,playerNames,statsKey])
 const currentStats=stats?.key===statsKey?stats:undefined
 const confirmed=!!lines&&isConfirmed(lines,date)
 const combos=(lines?.forwardLines??[]).flatMap((line,i)=>
  [lines?.pp1??[],lines?.pp2??[]].flatMap((unit,j)=>{
   const onUnit=new Set(unit.map(name=>name.trim().toLowerCase()))
   const players=[...new Set(line.filter(name=>onUnit.has(name.trim().toLowerCase())))]
   return players.length>=2?[{line:i+1,pp:j+1,players}]:[]
  }))
 const statText=(row?:StatLine)=>row?`${row.g??'—'} G · ${row.a??'—'} A · ${row.p??'—'} P · ${row.sog??'—'} SOG`:'—'
 const playerCard=(name:string,index:number)=>{
  const row=currentStats?.rows?.[name.toLowerCase()]
  return <div className="player" key={index}><strong>{name}</strong>
   <small>L10 · {statText(row?.l10)}</small><small>Season · {statText(row?.season)}</small>
  </div>
 }
 const groups=tab==='Forward Lines'?lines?.forwardLines:tab==='Defense Pairs'?lines?.defensePairs:lines?[lines.pp1??[],lines.pp2??[]]:undefined
 const prefix=tab==='Forward Lines'?'Line ':tab==='Defense Pairs'?'Pair ':'PP'
 const goalieStatus=starter?.status==='CONFIRMED'?'Confirmed':starter?.status==='LIKELY'?'Likely':starter?.status==='PROJECTED'?'Projected':'Status unknown'
 return <>
  <button type="button" onClick={open} disabled={!game}>POP OUT TEAM LINES</button>
  {blocked&&<small role="status">Unable to open the team lines window.</small>}
  {body&&createPortal(game?<main>
   <h1>Team Lines</h1>
   <div className="controls">
    <label>Matchup <select value={game.id} onChange={event=>{setGameId(Number(event.target.value));setSide('away')}}>
     {matchups.map(match=><option key={match.id} value={match.id}>{match.away} @ {match.home}</option>)}
    </select></label>
    <div role="group" aria-label="Team">
     {(['away','home'] as const).map(key=><button key={key} type="button" aria-pressed={side===key} onClick={()=>setSide(key)}>{game[key]}</button>)}
    </div>
   </div>
   <section className="goalie" aria-label="Opposing goalie">
    <small>GOALIE {team} IS FACING · {opponent}</small>
    <strong>{starter?.name||(goaliesLoading?'Checking Daily Faceoff…':'Starter not listed')}</strong>
    {starter?.name&&<><small>{goalieStatus} · Daily Faceoff</small>
     <div className="goalieStats"><span>GAA <b>{starter.gaa?.toFixed(2)??'—'}</b></span><span>SV% <b>{starter.savePct?.toFixed(3)??'—'}</b></span></div>
    </>}
   </section>
   <div className="controls" role="group" aria-label="Lineup view">
    {tabs.map(name=><button key={name} type="button" aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}
   </div>
   {playerNames!=='[]'&&!currentStats&&<small role="status">Loading player stats…</small>}
   {currentStats?.failed&&<small role="status">Player stats are currently unavailable.</small>}
   {tab==='Combos'?<>
    <div className="controls" role="group" aria-label="Combo lineup status">
     {(['Projected','Confirmed'] as const).map(view=><button key={view} type="button" aria-pressed={comboView===view} onClick={()=>setComboView(view)}>{view} Combos</button>)}
    </div>
    {comboView==='Confirmed'&&!confirmed?<p>{team} lines are not confirmed for this slate.</p>:
     combos.length?<>
      {comboView==='Projected'&&confirmed&&<small>Showing the current confirmed lines.</small>}
      {combos.map(combo=><section className="combo" key={combo.line+':'+combo.pp}>
       <b>FL{combo.line} · PP{combo.pp}</b><div className="players">{combo.players.map(playerCard)}</div>
      </section>)}
     </>:<p>No combos available for {team}.</p>}
   </>:groups?.some(group=>group.length)?groups.map((group,index)=>group.length>0&&<div className="unit" key={index}>
    <strong>{prefix}{index+1}</strong><div className="players">{group.map(playerCard)}</div>
   </div>):<p>No {tab.toLowerCase()} available for {team}.</p>}
  </main>:<p>No matchups on the selected slate.</p>,body)}
 </>
}
