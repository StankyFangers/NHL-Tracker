import {registerKalshiNHL} from './kalshiNHL'
import {fetchConfidenceTeamStats} from './confidenceTeamStats'
import {fetchDfoStartingGoalies} from './dfoStartingGoalies'
import {rememberLogin} from './rememberLogin'
import {fetchTeamOpportunityStats} from './teamOpportunityStats'
import { app, BrowserWindow, ipcMain, Notification, shell, dialog, net } from 'electron'
import { join } from 'path'
import { writeFile } from 'fs/promises'
import {registerAppUpdater} from './appUpdater'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'

const NHL = 'https://api-web.nhle.com/v1'

const DFO_TEAM_SLUGS:Record<string,string>={
 ANA:'anaheim-ducks',BOS:'boston-bruins',BUF:'buffalo-sabres',CAR:'carolina-hurricanes',CBJ:'columbus-blue-jackets',
 CGY:'calgary-flames',CHI:'chicago-blackhawks',COL:'colorado-avalanche',DAL:'dallas-stars',DET:'detroit-red-wings',
 EDM:'edmonton-oilers',FLA:'florida-panthers',LAK:'los-angeles-kings',MIN:'minnesota-wild',MTL:'montreal-canadiens',
 NJD:'new-jersey-devils',NSH:'nashville-predators',NYI:'new-york-islanders',NYR:'new-york-rangers',OTT:'ottawa-senators',
 PHI:'philadelphia-flyers',PIT:'pittsburgh-penguins',SEA:'seattle-kraken',SJS:'san-jose-sharks',STL:'st-louis-blues',
 TBL:'tampa-bay-lightning',TOR:'toronto-maple-leafs',UTA:'utah-mammoth',VAN:'vancouver-canucks',VGK:'vegas-golden-knights',
 WPG:'winnipeg-jets',WSH:'washington-capitals'
}
const htmlText=(s:string)=>s.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const section=(html:string,start:string,end:string)=>{const a=html.search(new RegExp(start,'i'));if(a<0)return'';const rest=html.slice(a);const b=rest.search(new RegExp(end,'i'));return b>0?rest.slice(0,b):rest}
const linkedNames=(html:string)=>[...html.matchAll(/<a[^>]+href=["'][^"']*\/players\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m=>htmlText(m[1])).filter(Boolean)
function parseDfoLinePage(html:string,team:string,url:string){
 const plain=htmlText(html)
 const updated=(plain.match(/Last updated:\s*(.+?)\s+Source:/i)?.[1]||'').trim()
  const sourceMatch=html.match(new RegExp('Source:[\\s\\S]{0,500}?<a[^>]*href=["\\\']([^"\\\']+)["\\\'][^>]*>([\\s\\S]*?)<\\/a>','i'))
 const source=sourceMatch?htmlText(sourceMatch[2]):(plain.match(/Source:\s*([^|]+?)(?:Team News|Show Jerseys|Last 10 Games Stats|Season Stats|Cap|Share)/i)?.[1]||'Daily Faceoff').trim()
  const sourceUrl=sourceMatch?(sourceMatch[1].startsWith('http')?sourceMatch[1]:'https://www.dailyfaceoff.com'+sourceMatch[1]):''
 const forwards=linkedNames(section(html,'>Forwards<|Forwards','Defensive Pairings')).slice(0,12)
 const defense=linkedNames(section(html,'Defensive Pairings','1st Powerplay Unit|1st Power Play Unit')).slice(0,6)
 const pp1=linkedNames(section(html,'1st Powerplay Unit|1st Power Play Unit','2nd Powerplay Unit|2nd Power Play Unit')).slice(0,5)
 const pp2=linkedNames(section(html,'2nd Powerplay Unit|2nd Power Play Unit','1st Penalty Kill Unit')).slice(0,5)
 // Goalies are listed separately from the skater lines. Do not infer 'confirmed' from ordering.
 const goalieSection=section(html,'>Goalies<|Goalies','>Injuries<|Injuries|Badges:|Team Sites')
 const goalieNames=linkedNames(goalieSection).slice(0,4)
 const goalieStatus=/\bconfirmed\b/i.test(htmlText(goalieSection))?'CONFIRMED':/\bprojected|expected\b/i.test(htmlText(goalieSection))?'PROJECTED':'UNKNOWN'
 const injuriesText=section(html,'>Injuries<|Injuries','Badges:|Team Sites'),injuries:[string,string][]=[]
 for(const status of ['out','dtd','ir']){const rx=new RegExp(status+'[\\\\s\\\\S]{0,700}?<a[^>]+href="[^"]*/players/[^"]*"[^>]*>([\\\\s\\\\S]*?)</a>','ig');for(const m of injuriesText.matchAll(rx))injuries.push([htmlText(m[1]),status.toUpperCase()])}
 const rows=<T>(xs:T[],n:number)=>Array.from({length:Math.ceil(xs.length/n)},(_,i)=>xs.slice(i*n,(i+1)*n))
 return {team,url,updatedAt:updated,source,sourceUrl,checkedAt:new Date().toISOString(),forwardLines:rows(forwards,3),defensePairs:rows(defense,2),pp1,pp2,injuries,goalies:goalieNames,goalieStatus}
}
async function dfoLines(team:string){
 const key=String(team||'').toUpperCase(),slug=DFO_TEAM_SLUGS[key];if(!slug)throw new Error('No Daily Faceoff team mapping for '+key)
 const url='https://www.dailyfaceoff.com/teams/'+slug+'/line-combinations',response=await fetch(url,{headers:{'User-Agent':'NHL-Tracker/1.7.2-dev','Accept':'text/html,application/xhtml+xml'},cache:'no-store'})
 if(!response.ok)throw new Error('Daily Faceoff request failed: '+response.status+' '+response.statusText)
 return parseDfoLinePage(await response.text(),key,url)
}
const playerNameKey=(s:string)=>String(s||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')
async function dfoPlayerStats(team:string,names:string[]){
 const [roster,club]=await Promise.all([nhlJson('/roster/'+encodeURIComponent(team)+'/current'),nhlJson('/club-stats/'+encodeURIComponent(team)+'/now')])
 const rosterPlayers=[...(roster?.forwards||[]),...(roster?.defensemen||[]),...(roster?.goalies||[])];const byName=new Map<string,any|null>()
 for(const p of rosterPlayers){const full=[p?.firstName?.default,p?.lastName?.default].filter(Boolean).join(' ');if(full){const key=playerNameKey(full),old=byName.get(key);if(old===undefined)byName.set(key,p);else if(old&&Number(old.id||old.playerId)!==Number(p.id||p.playerId))byName.set(key,null)}}
 const skaters=[...(club?.skaters||[]),...(club?.forwards||[]),...(club?.defensemen||[])];const seasonById=new Map<number,any>();for(const p of skaters){const id=Number(p?.playerId||p?.id||0);if(id)seasonById.set(id,p)}
 const goalieSeasonById=new Map<number,any>((club?.goalies||[]).map((row:any)=>[Number(row.playerId||row.id),row]))
 const goalieIds=new Set((roster?.goalies||[]).map((row:any)=>Number(row.id||row.playerId)))
 const out:Record<string,any>={}
 const number=(value:unknown)=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?Number(value):null
 const toSeconds=(value:unknown):number|null=>{
  if(typeof value==='number'&&Number.isFinite(value)&&value>0)return value
  if(typeof value!=='string'||!/^\d+:\d{2}(?::\d{2})?$/.test(value.trim()))return null
  return value.trim().split(':').reduce((total,part)=>total*60+Number(part),0)
 }
 const toi=(rows:any[])=>{
  const times=rows.map(g=>toSeconds(g?.toi??g?.timeOnIce??g?.timeOnIcePerGame)).filter((value):value is number=>value!==null&&value>0)
  if(!times.length)return null
  const avg=Math.round(times.reduce((total,value)=>total+value,0)/times.length)
  return Math.floor(avg/60)+':'+String(avg%60).padStart(2,'0')
 }
 const totals=(rows:any[])=>{
  if(!rows.length)return undefined
  const sum=(...keys:string[])=>rows.reduce((total,row)=>total+(number(keys.map(key=>row[key]).find(value=>value!=null))??0),0)
  const g=sum('goals'),a=sum('assists')
  return {g,a,p:g+a,sog:sum('shots','shotsOnGoal','sog'),toi:toi(rows)}
 }
 await Promise.all((names||[]).map(async display=>{
  const player=byName.get(playerNameKey(display))
  const id=Number(player?.id||player?.playerId||0)
  if(!id)return
  let log:any
  try{log=await nhlJson('/player/'+id+'/game-log/now')}catch{}
  const allGames=log?.gameLog||log?.games||[]
  const recent=allGames.slice(0,5)
  if(goalieIds.has(id)){
   const valid=recent.map((row:any)=>({ga:number(row.goalsAgainst),sa:number(row.shotsAgainst),seconds:toSeconds(row.toi??row.timeOnIce)}))
   const ga=valid.reduce((n:number,row:any)=>n+(row.ga??0),0),sa=valid.reduce((n:number,row:any)=>n+(row.sa??0),0),seconds=valid.reduce((n:number,row:any)=>n+(row.seconds??0),0)
   const season=goalieSeasonById.get(id)
   const appearances=allGames.flatMap((row:any)=>{
    const gameId=Number(row?.gameId)
    const team=String(row?.teamAbbrev?.default??row?.teamAbbrev??'').trim().toUpperCase()
    const opponent=String(row?.opponentAbbrev?.default??row?.opponentAbbrev??'').trim().toUpperCase()
    return Number.isInteger(gameId)&&gameId>0?[{gameId:String(gameId),team,opponent}]:[]
   })
   out[display.toLowerCase()]={playerId:id,goalie:{appearances,
    l5:{gaa:seconds>0&&valid.every((row:any)=>row.ga!==null&&row.seconds!==null)?ga*3600/seconds:null,savePct:sa>0&&valid.every((row:any)=>row.sa!==null&&row.ga!==null)?(sa-ga)/sa:null},
    season:{gaa:number(season?.goalsAgainstAverage??season?.gaa),savePct:number(season?.savePercentage??season?.savePctg??season?.svPct)}
   }}
   return
  }
  const season=seasonById.get(id)
  out[display.toLowerCase()]={playerId:id,averageToi:toi(allGames),l5:totals(recent),l10:totals(allGames.slice(0,10)),season:season?{
   g:number(season.goals),a:number(season.assists),p:number(season.points),sog:number(season.shots??season.shotsOnGoal??season.sog),toi:toi(allGames)
  }:undefined}
 }))
 return out
}
async function goalieAverageToi(team:string,names:string[]){
 const [roster,club]=await Promise.all([nhlJson('/roster/'+encodeURIComponent(team)+'/current'),nhlJson('/club-stats/'+encodeURIComponent(team)+'/now')]);
 const goalies=roster?.goalies||[];const season=club?.goalies||[];
 const result:Record<string,{averageToi:string,games:number}>={};
 for(const display of names){const p=goalies.find((g:any)=>playerNameKey([g?.firstName?.default,g?.lastName?.default].filter(Boolean).join(' '))===playerNameKey(display));if(!p)continue;
 const stats=season.find((g:any)=>Number(g.playerId||g.id)===Number(p.id||p.playerId));if(!stats)continue;
 const games=Number(stats.gamesPlayed||0);
 const raw=stats.timeOnIce||stats.toi||stats.totalTimeOnIce;
 let seconds=NaN;
 if(typeof raw==='number')seconds=raw;
 else if(typeof raw==='string'&&/^\d+:\d{2}(?::\d{2})?$/.test(raw)){
  const parts=raw.split(':').map(Number);seconds=parts.length===3?parts[0]*3600+parts[1]*60+parts[2]:parts[0]*60+parts[1];
 }
 if(!games||!Number.isFinite(seconds)||seconds<=0)continue;
 const avg=Math.round(seconds/games);result[display.toLowerCase()]={averageToi:`${Math.floor(avg/60)}:${String(avg%60).padStart(2,'0')}`,games};
 }
 return result;
}
type GoalieGameRow={playerId:number;gameId:number;gameDate:string;goalieFullName:string;teamAbbrev:string;gamesStarted:number;timeOnIce:number;goalsAgainst:number;shotsAgainst:number}
const goalieTierSeasons=new Map<string,{expires:number;job:Promise<GoalieGameRow[]>}>()
function goalieTierRows(season:string){
 const cached=goalieTierSeasons.get(season)
 if(cached&&cached.expires>Date.now())return cached.job
 const job=(async()=>{
  const page=async(start:number)=>{
   const query=new URLSearchParams({isAggregate:'false',isGame:'true',start:String(start),limit:'100',cayenneExp:'seasonId='+season+' and gameTypeId=2',sort:JSON.stringify([{property:'gameId',direction:'ASC'},{property:'playerId',direction:'ASC'}])})
   const response=await fetch('https://api.nhle.com/stats/rest/en/goalie/summary?'+query,{signal:AbortSignal.timeout(12000)})
   if(!response.ok)throw Error('Goalie stats HTTP '+response.status)
   return await response.json() as {data:GoalieGameRow[];total:number}
  }
  const first=await page(0)
  const rows=[...first.data]
  for(let start=100;start<first.total;start+=400){
   const offsets=[0,100,200,300].map(offset=>start+offset).filter(offset=>offset<first.total)
   for(const result of await Promise.all(offsets.map(page)))rows.push(...result.data)
  }
  return [...new Map(rows.map(row=>[row.gameId+':'+row.playerId,row])).values()]
 })()
 goalieTierSeasons.set(season,{expires:Date.now()+30*60*1000,job})
 void job.catch(()=>{if(goalieTierSeasons.get(season)?.job===job)goalieTierSeasons.delete(season)})
 return job
}
function goalieTiersAt(rows:GoalieGameRow[],date:string){
 const grouped=new Map<number,GoalieGameRow[]>()
 for(const row of rows){
  if(row.gameDate>=date||!Number.isFinite(row.timeOnIce)||row.timeOnIce<=0)continue
  const games=grouped.get(row.playerId)??[]
  games.push(row);grouped.set(row.playerId,games)
 }
 const metrics=(games:GoalieGameRow[])=>{
  if(!games.length||games.some(game=>!Number.isFinite(game.goalsAgainst)||!Number.isFinite(game.shotsAgainst)))return {gaa:null,savePct:null}
  const counts=games.reduce((n,g)=>({goals:n.goals+g.goalsAgainst,shots:n.shots+g.shotsAgainst,seconds:n.seconds+g.timeOnIce}),{goals:0,shots:0,seconds:0})
  return {gaa:counts.seconds>0?counts.goals*3600/counts.seconds:null,savePct:counts.shots>0?(counts.shots-counts.goals)/counts.shots:null}
 }
 const ranked=[...grouped].map(([id,games])=>{
  games.sort((a,b)=>b.gameDate.localeCompare(a.gameDate)||b.gameId-a.gameId)
  return {id,minutes:games.reduce((sum,g)=>sum+g.timeOnIce,0),l5:games.length>=5?metrics(games.slice(0,5)):null,season:metrics(games)}
 })
 const pool=ranked.filter(row=>row.l5).sort((a,b)=>b.minutes-a.minutes||a.id-b.id).slice(0,32)
 const grade=(value:number|null|undefined,values:(number|null|undefined)[],lowerBetter:boolean)=>{
  const scores=values.filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)).map(n=>lowerBetter?-n:n).sort((a,b)=>a-b)
  if(value==null||scores.length<10)return null
  const quantile=(p:number)=>{
   const index=(scores.length-1)*p, low=Math.floor(index), high=Math.ceil(index)
   return scores[low]+(scores[high]-scores[low])*(index-low)
  }
  const score=lowerBetter?-value:value
  return score>=quantile(.8)?'Elite':score>=quantile(.5)?'Average':score>=quantile(.2)?'Bad':'Garbage'
 }
 const cutoffs=(period:'l5'|'season',metric:'gaa'|'savePct')=>pool.map(row=>row[period]?.[metric])
 const values={l5:{gaa:cutoffs('l5','gaa'),savePct:cutoffs('l5','savePct')},season:{gaa:cutoffs('season','gaa'),savePct:cutoffs('season','savePct')}}
 return (id:number)=>{
  const goalie=ranked.find(row=>row.id===id)
  if(!goalie)return null
  return {l5:{gaa:grade(goalie.l5?.gaa,values.l5.gaa,true),savePct:grade(goalie.l5?.savePct,values.l5.savePct,false)},
   season:{gaa:grade(goalie.season.gaa,values.season.gaa,true),savePct:grade(goalie.season.savePct,values.season.savePct,false)},poolSize:pool.length}
 }
}
type GoalieTierRequest={gameId?:number;team:string;date:string;name?:string}
async function resolveGoalieTiers(requests:GoalieTierRequest[]){
 const normalized=(name:string)=>name.normalize('NFKD').replace(/[^a-z]/gi,'').toLowerCase()
 const season=(date:string)=>{const year=Number(date.slice(0,4))-(Number(date.slice(5,7))<7?1:0);return String(year)+String(year+1)}
 const dates=new Map<string,ReturnType<typeof goalieTiersAt>>()
 return Promise.all(requests.map(async request=>{
  const rows=await goalieTierRows(season(request.date))
  const candidates=request.gameId
   ? rows.filter(row=>row.gameId===request.gameId&&row.teamAbbrev===request.team&&row.gamesStarted===1)
   : rows.filter(row=>row.gameDate<request.date&&row.teamAbbrev===request.team&&normalized(row.goalieFullName)===normalized(request.name??''))
  const ids=[...new Set(candidates.map(row=>row.playerId))]
  if(ids.length!==1)return null
  let model=dates.get(request.date)
  if(!model){model=goalieTiersAt(rows,request.date);dates.set(request.date,model)}
  return model(ids[0])
 }))
}

type GoalieForm = {gaa:number|null;savePct:number|null}
const goalieFormCache=new Map<string,Promise<GoalieForm|null>>()
function historicalGoalieForm(gameId:number, team:string, date:string){
 const key=gameId+':'+team+':'+date
 const existing=goalieFormCache.get(key)
 if(existing)return existing
 const job=(async()=>{
  const box=await nhlJson('/gamecenter/'+gameId+'/boxscore')
  const side=box.awayTeam?.abbrev===team?'awayTeam':box.homeTeam?.abbrev===team?'homeTeam':null
  if(!side)return null
  const starters=(box.playerByGameStats?.[side]?.goalies??[]).filter((goalie:any)=>goalie.starter===true)
  if(starters.length!==1)return null
  const playerId=Number(starters[0].playerId)
  if(!Number.isInteger(playerId)||playerId<=0)return null
  const year=Number(date.slice(0,4))-(Number(date.slice(5,7))<7?1:0)
  const log=await nhlJson('/player/'+playerId+'/game-log/'+year+(year+1)+'/2')
  const rows=(log?.gameLog??[]).filter((row:any)=>typeof row.gameDate==='string'&&row.gameDate<date)
   .sort((a:any,b:any)=>b.gameDate.localeCompare(a.gameDate)).slice(0,5)
  if(rows.length<5)return null
  const read=(value:unknown)=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value)
  const sample=rows.map((row:any)=>({
   ga:read(row.goalsAgainst),sa:read(row.shotsAgainst),
   seconds:typeof row.toi==='string'&&/^\d+:\d{2}(?::\d{2})?$/.test(row.toi)?row.toi.split(':').reduce((sum:number,part:string)=>sum*60+Number(part),0):null
  }))
  const ga=sample.reduce((sum:number,row:any)=>sum+(row.ga??0),0)
  const sa=sample.reduce((sum:number,row:any)=>sum+(row.sa??0),0)
  const seconds=sample.reduce((sum:number,row:any)=>sum+(row.seconds??0),0)
  return {
   gaa:seconds>0&&sample.every((row:any)=>row.ga!==null&&row.seconds!==null)?ga*3600/seconds:null,
   savePct:sa>0&&sample.every((row:any)=>row.sa!==null&&row.ga!==null)?(sa-ga)/sa:null
  }
 })().catch(()=>{goalieFormCache.delete(key);return null})
 if(goalieFormCache.size>=256){const oldest=goalieFormCache.keys().next().value;if(oldest)goalieFormCache.delete(oldest)}
 goalieFormCache.set(key,job)
 return job
}

async function nhlJson(path: string) {
  const response = await fetch(`${NHL}${path}`, {
    headers: { 'User-Agent': 'NHL-Tracker/1.0.0', Accept: 'application/json' },
    cache: 'no-store'
  })
  if (!response.ok) throw new Error(`NHL request failed: ${response.status} ${response.statusText}`)
  return response.json()
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#0b1017',
    title: is.dev ? 'NHL Tracker Dev' : 'NHL Tracker',
    icon: is.dev ? join(process.cwd(), 'resources/money-puck.png') : join(process.resourcesPath, 'money-puck.png'),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  mainWindow.setMenuBarVisibility(false)
  mainWindow.maximize()
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  registerKalshiNHL()
  electronApp.setAppUserModelId(is.dev ? 'com.nhltracker.app.dev' : 'com.nhltracker.app')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  ipcMain.handle('app:saveLineComboPdf',async (_event,payload:{slateDate?:string;title:string;subtitle:string;lines:string[]})=>{
    const {filePath,canceled}=await dialog.showSaveDialog({title:'Save Daily Line Combo PDF',defaultPath:join(app.getPath('downloads'),`NHL Combos - ${/^\d{4}-\d{2}-\d{2}$/.test(payload?.slateDate||'')?payload.slateDate:new Date().toISOString().slice(0,10)}.pdf`),filters:[{name:'PDF',extensions:['pdf']}]})
    if(canceled||!filePath)return {cancelled:true}
    const escapeHtml=(value:string)=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    const lines=Array.isArray(payload?.lines)?payload.lines.slice(0,300).map(x=>String(x).slice(0,600)):[]
    const html=`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:18mm 14mm}body{font:11px Arial,sans-serif;color:#152034}h1{font-size:18px;margin:0 0 7px}h2{font-size:10px;color:#777;margin:0 0 25px}.entry{line-height:1.6;margin:0 0 18px;break-inside:avoid;white-space:nowrap;font-size:11px}.matchupHeading{font-size:13px;font-weight:700;text-align:center;margin:20px 0 12px;break-after:avoid}</style></head><body><h1>${escapeHtml(payload.title)}</h1><h2>${escapeHtml(payload.subtitle)}</h2>${lines.map(line=>/^\s*[A-Z]{2,3}\s+@\s+[A-Z]{2,3}\s+[—-]/.test(line)?`<div class="matchupHeading">${escapeHtml(line)}</div>`:`<div class="entry">${escapeHtml(line)}</div>`).join('')}<script>document.querySelectorAll('.entry').forEach(el=>{let size=11;while(el.scrollWidth>el.clientWidth&&size>5.5){size-=0.25;el.style.fontSize=size+'px'}})</script></body></html>`
    const pdfWindow=new BrowserWindow({show:false,width:1100,height:800,webPreferences:{sandbox:true}})
    try{
      await pdfWindow.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
      const pdf=await pdfWindow.webContents.printToPDF({printBackground:true,pageSize:'A4'})
      await writeFile(filePath,pdf)
      return {saved:true}
    }catch(e){return {error:String(e)}}finally{if(!pdfWindow.isDestroyed())pdfWindow.destroy()}
  })
  ipcMain.handle('nhl:score', async (_e, date?: string) => nhlJson(date ? `/score/${date}` : '/score/now'))
  ipcMain.handle('nhl:pbp', async (_e, gameId: number) => nhlJson(`/gamecenter/${gameId}/play-by-play`))
  ipcMain.handle('nhl:landing', async (_e, gameId: number) => nhlJson(`/gamecenter/${gameId}/landing`))
  ipcMain.handle('nhl:shiftcharts', async (_e, gameId: number) => {
    if (!Number.isSafeInteger(gameId) || gameId <= 0) throw new Error('Invalid NHL game ID')
    const url = `https://api.nhle.com/stats/rest/en/shiftcharts?cayenneExp=${encodeURIComponent('gameId='+gameId)}`
    const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (!response.ok) throw new Error(`NHL shiftcharts failed: ${response.status}`)
    return response.json()
  })
  ipcMain.handle('nhl:goalieTiers', async (_e, requests:GoalieTierRequest[])=>{
   if(!Array.isArray(requests)||requests.length>13||requests.some(row=>!row||typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||typeof row.team!=='string'||!/^[A-Z]{2,3}$/.test(row.team)||(!row.gameId&&typeof row.name!=='string')))return []
   return resolveGoalieTiers(requests)
  })
  ipcMain.handle('nhl:historicalGoalieForm', async (_e, gameId:number, team:string, date:string)=>{
   if(!Number.isInteger(gameId)||gameId<=0||typeof team!=='string'||!/^[A-Z]{2,3}$/.test(team)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null
   return historicalGoalieForm(gameId,team,date)
  })
  ipcMain.handle('nhl:boxscore', async (_e, gameId: number) => nhlJson(`/gamecenter/${gameId}/boxscore`))
  ipcMain.handle('nhl:roster', async (_e, team: string) => nhlJson(`/roster/${encodeURIComponent(team)}/current`))
  ipcMain.handle('nhl:playerById',async (_e,playerId:number)=>{
    const id=Number(playerId)
    if(!Number.isSafeInteger(id)||id<1000000||id>9999999)throw Error('Invalid seven-digit NHL player ID')
    const profile=await nhlJson('/player/'+id+'/landing')
    if(Number(profile?.playerId)!==id)throw Error('NHL player ID did not match the official profile')
    const name=(v:any)=>typeof v==='string'?v:String(v?.default||'')
    const full=[name(profile.firstName),name(profile.lastName)].filter(Boolean).join(' ').trim()
    if(!full)throw Error('Official NHL profile has no full name')
    const team=String(profile.currentTeamAbbrev?.default||profile.currentTeamAbbrev||'').toUpperCase()
    return {id,name:full,team,position:String(profile.position||''),sweaterNumber:Number(profile.sweaterNumber||0)||undefined}
  })
  ipcMain.handle('nhl:playerSearch', async (_e, query: string) => {
    const q=String(query||'').trim()
    if(q.length<3||q.length>80||!/^[\p{L}\p{M} .'-]+$/u.test(q)) throw new Error('Enter a valid player name (3–80 characters)')
    const url=`https://search.d3.nhle.com/api/v1/search/player?culture=en-us&limit=30&q=${encodeURIComponent(q)}`
    const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)})
    if(!response.ok)throw new Error(`NHL player search failed: ${response.status}`)
    const data=await response.json()
    return (Array.isArray(data)?data:[]).map((p:any)=>({id:Number(p.playerId||p.id),name:String(p.name||p.nameInEnglish||''),team:String(p.teamAbbrev||p.team||'').toUpperCase()})).filter((p:any)=>Number.isSafeInteger(p.id)&&p.id>0&&p.name).slice(0,30)
  })
  // Optional DEV-only registry snapshot. Token remains in Electron main process,
  // never exposed to renderer/localStorage. No endpoint or token configuration = local fallback.
  // DEV accounts: credentials sent via Electron IPC to this main-process HTTPS client.
  // Tokens stay in memory; optional remembered credentials use OS encryption.
  // Fail closed: the existing authentication and wager APIs target the TEST Neon branch.
  // Never allow a packaged LIVE executable to access TEST account data.
  const testEnvironment = !app.isPackaged
  let devAccountToken = ''
  ipcMain.handle('dev-account:request', rememberLogin('test', async (_e, payload: {action:string;username?:string;email?:string;login?:string;password?:string;setupKey?:string}) => {
    if (!testEnvironment) return {error:'LIVE cloud accounts are not configured yet. Your LIVE wagers remain local; TEST database access is blocked.'}
    const action=String(payload?.action||'')
    if(!['register','login','logout','me','bootstrap_dev','rename_self'].includes(action))return {error:'Invalid account action'}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000)
    try {
      const response=await fetch('https://nhl-tracker-vercel-api.vercel.app/api/account',{
        method:action==='me'?'GET':'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',...(devAccountToken?{Authorization:`Bearer ${devAccountToken}`}:{})},
        ...(action==='me'?{}:{body:JSON.stringify(payload)})
      })
      const data:any=await response.json()
      if(!response.ok){if(response.status===401&&action==='me')devAccountToken='';return {error:String(data?.error||`Account service: ${response.status}`)}}
      if(action==='logout')devAccountToken=''
      if((action==='login'||action==='register'||action==='bootstrap_dev')&&typeof data.token==='string')devAccountToken=data.token
      return {account:data.account||null}
    }catch(error:any){return {error:'DEV account service unavailable: '+String(error?.message||error)}}
    finally{clearTimeout(timeout)}
  }))
  // LIVE auth is independent from TEST. Remembered credentials are isolated by mode.
  let liveAccountToken = ''
  ipcMain.handle('live-account:request', rememberLogin('live', async (_e, payload: {action:string;username?:string;email?:string;login?:string;password?:string}) => {
    if (testEnvironment) return {error:'LIVE accounts are unavailable in TEST mode'}
    const action=String(payload?.action||'')
    if (!['login','register','logout','me'].includes(action)) return {error:'Invalid LIVE account action'}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000)
    try {
      // Electron's Chromium network stack honors Windows proxy/certificate settings.
      // Node's built-in fetch can fail on systems where Chrome works.
      const response=await net.fetch('https://nhl-tracker-vercel-api.vercel.app/api/live-account',{
        method:action==='me'?'GET':'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',...(liveAccountToken?{Authorization:`Bearer ${liveAccountToken}`}:{})},
        ...(action==='me'?{}:{body:JSON.stringify(payload)})
      })
      const data:any=await response.json()
      if(!response.ok)return {error:String(data?.error||`LIVE account service: ${response.status}`)}
      if(action==='logout')liveAccountToken=''
      if((action==='login'||action==='register')&&typeof data.token==='string')liveAccountToken=data.token
      return {account:data.account||null}
    }catch(e:any){const cause=e?.cause;return {error:'LIVE account service unavailable: '+String(e?.message||e)+(cause?.code?' ['+String(cause.code)+']':'')}}
    finally{clearTimeout(timeout)}
  }))
  // Phase 2H: LIVE wager transport only. This deliberately does NOT mount cloud
  // wagers into the renderer, migrate local history, or run background sync.
  // Every notification request uses the signed-in user's existing token.
  // No Telegram bot token or Cloudflare admin secret is stored in the client.
  ipcMain.handle('telegram:open-link',async (_e,url:string)=>{
    const target=String(url||'');
    if(!/^https:\/\/t\.me\/[A-Za-z0-9_]{5,40}\?start=[a-f0-9]{32}$/.test(target))throw Error('Blocked Telegram link');
    await shell.openExternal(target);
    return true;
  });
  ipcMain.handle('telegram-account:request', async (_e, request:{action:string;preferences?:unknown;date?:string;teams?:string[]}) => {
    const routes:Record<string,{path:string;method:string}>={
      status:{path:'/account/status',method:'GET'},
      start:{path:'/account/link/start',method:'POST'},
      preferences:{path:'/account/preferences',method:'PUT'},
      test:{path:'/account/test',method:'POST'},
      disconnect:{path:'/account/disconnect',method:'POST'},
      pending:{path:'/account/pending',method:'PUT'}
    }
    const action=String(request?.action||''),route=routes[action];
    if(!route)return {error:'Unsupported notification action'};
    const token=testEnvironment?devAccountToken:liveAccountToken;
    if(!token)return {error:'Sign in to your NHL Tracker account first'};
    if(action==='pending'&&(!Array.isArray(request.teams)||request.teams.length>32||
      request.teams.some(t=>typeof t!=='string'||!/^[A-Z]{3}$/.test(t))||
      !/^\d{4}-\d{2}-\d{2}$/.test(request.date||'')))return {error:'Invalid pending team snapshot'};
    const body=action==='preferences'?request.preferences:action==='pending'?{date:request.date,teams:request.teams}:undefined;
    try{
      const response=await net.fetch('https://nhl-tracker-telegram-dev.nhl-tracker.workers.dev'+route.path,{
        method:route.method,cache:'no-store',signal:AbortSignal.timeout(16000),
        headers:{Authorization:'Bearer '+token,'X-NHL-Environment':testEnvironment?'TEST':'LIVE',
          Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{})
      });
      const data:any=await response.json();
      if(token!==(testEnvironment?devAccountToken:liveAccountToken))return {error:'Account changed. Please retry'};
      return response.ok?data:{error:String(data?.error||'Telegram service error '+response.status)};
    }catch(e:any){return {error:'Telegram cloud unavailable: '+String(e?.message||e)}}
  });
  // Authentication token never leaves Electron's main process.
  // Separate LIVE player registry transport; LIVE auth token stays in main process.
  ipcMain.handle('live-players:request', async (_e, request: {method:'GET'|'POST';id?:number;name?:string;team?:string}) => {
    if(testEnvironment)return {error:'LIVE player registry unavailable in TEST'}
    if(!liveAccountToken)return {error:'Sign in to LIVE first'}
    const method=request?.method
    if(method!=='GET'&&method!=='POST')return {error:'Unsupported player operation'}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000)
    try{
      const response=await fetch('https://nhl-tracker-vercel-api.vercel.app/api/live-players',{
        method,cache:'no-store',signal:controller.signal,
        headers:{Authorization:`Bearer ${liveAccountToken}`,Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json'}:{})},
        ...(method==='POST'?{body:JSON.stringify({id:request.id,name:request.name,team:request.team})}:{})
      })
      const data:any=await response.json()
      return response.ok?data:{error:String(data.error||`Player service: ${response.status}`)}
    }catch(e:any){return {error:'Player registry unavailable: '+String(e?.message||e)}}
    finally{clearTimeout(timeout)}
  })
  // LIVE wager transport: authenticated, account-scoped requests only.
  // Production mutations remain independently gated by NHL_LIVE_WAGER_WRITES_ENABLED
  // on the server. The renderer must explicitly handle 409 conflicts.
  ipcMain.handle('live-chat:request', async (_event, payload) => {
    const token=liveAccountToken
    if(testEnvironment || !token)return {error:'Sign in to LIVE to use chat'}
    const url=new URL('https://nhl-tracker-vercel-api.vercel.app/api/live-chat')
    const sending=payload?.body!==undefined
    if(payload?.head)url.searchParams.set('head','1')
    if(payload?.after)url.searchParams.set('after',String(payload.after))
    try{
      const response=await net.fetch(url.toString(),{
        method:sending?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        ...(sending?{body:JSON.stringify({body:payload.body,nonce:payload.nonce})}:{})
      })
      if(token!==liveAccountToken)return {error:'Account changed'}
      const result=await response.json()
      return response.ok?result:{error:result.error||'Chat unavailable'}
    }catch{return {error:'Could not reach group chat'}}
  })
  ipcMain.handle('live-wagers:request', async (_e, request: {method:string;limit?:number;cursor?:string;id?:string;expectedUpdatedAt?:string;wager?:unknown;source?:string;sourceExternalId?:string|null}) => {
    if (testEnvironment) return {error:'LIVE wagers are unavailable in TEST mode'}
    if (!liveAccountToken) return {error:'Sign in to LIVE before requesting cloud wagers'}
    if (!request || typeof request!=='object' || Array.isArray(request)) return {error:'Invalid LIVE wager request'}
    const method=String(request.method||'')
    if (!['GET','POST','PATCH','DELETE'].includes(method)) return {error:'Invalid LIVE wager operation'}
    const allowed=method==='GET'?['method','limit','cursor']:method==='POST'?['method','wager','source','sourceExternalId']:method==='PATCH'?['method','id','expectedUpdatedAt','wager']:['method','id','expectedUpdatedAt']
    if (Object.keys(request).some(k=>!allowed.includes(k))) return {error:'Unsupported LIVE wager request fields'}
    const validId=(v:unknown)=>typeof v==='string'&&v.length>=1&&v.length<=150
    const validWager=(v:unknown):v is {id:string;date:string;legs:unknown[]}=>!!v&&typeof v==='object'&&!Array.isArray(v)&&validId((v as any).id)&&typeof (v as any).date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test((v as any).date)&&Number.isFinite(Date.parse((v as any).date+'T00:00:00Z'))&&new Date((v as any).date+'T00:00:00Z').toISOString().slice(0,10)===(v as any).date&&Array.isArray((v as any).legs)&&(v as any).legs.length>0&&(v as any).legs.length<=12
    const payload:Record<string,unknown>={}
    if (method==='POST'||method==='PATCH') {
      if (!validWager(request.wager)) return {error:'Invalid LIVE wager'}
      payload.wager=request.wager
    }
    if (method==='POST') {
      if (request.source!==undefined&&!['manual','kalshi','import'].includes(request.source)) return {error:'Invalid wager source'}
      if (request.sourceExternalId!==undefined&&request.sourceExternalId!==null&&(typeof request.sourceExternalId!=='string'||request.sourceExternalId.length<1||request.sourceExternalId.length>250)) return {error:'Invalid external wager ID'}
      payload.source=request.source||'manual'
      payload.sourceExternalId=request.sourceExternalId??null
    }
    if (method==='PATCH'||method==='DELETE') {
      if (!validId(request.id)||typeof request.expectedUpdatedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(request.expectedUpdatedAt)||!Number.isFinite(Date.parse(request.expectedUpdatedAt))) return {error:'Invalid wager revision'}
      if (method==='PATCH'&&(request.wager as {id?:string}|undefined)?.id!==request.id) return {error:'Cannot change wager ID'}
      payload.id=request.id
      payload.expectedUpdatedAt=request.expectedUpdatedAt
    }
    const limit=Number.isInteger(request.limit)?Math.max(1,Math.min(200,Number(request.limit))):100
    const cursor=typeof request.cursor==='string'?request.cursor:''
    if (method==='GET'&&cursor.length>150) return {error:'Invalid LIVE wager cursor'}
    const body=method==='GET'?undefined:JSON.stringify(payload)
    if (body&&Buffer.byteLength(body)>256*1024) return {error:'LIVE wager request exceeds size limit'}
    const sessionToken=liveAccountToken
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000)
    try {
      const url=new URL('https://nhl-tracker-vercel-api.vercel.app/api/live-wagers')
      if (method==='GET') {
        url.searchParams.set('limit',String(limit))
        if (cursor) url.searchParams.set('cursor',cursor)
      }
      const response=await net.fetch(url.toString(),{
        method,cache:'no-store',signal:controller.signal,
        headers:{Accept:'application/json',Authorization:`Bearer ${sessionToken}`,...(body?{'Content-Type':'application/json'}:{})},
        ...(body?{body}:{})
      })
      const data:any=await response.json()
      if(sessionToken!==liveAccountToken)return {error:'LIVE account changed during request; refresh after signing in'}
      if (!response.ok) {
        if(response.status===401) liveAccountToken=''
        return {error:String(data?.error||`LIVE wager service: ${response.status}`),status:response.status}
      }
      if(method==='GET') {
        if (!Array.isArray(data?.wagers) || !(data.nextCursor===null || typeof data.nextCursor==='string'))
          return {error:'LIVE wager service returned an invalid response'}
        return {wagers:data.wagers,nextCursor:data.nextCursor}
      }
      if(data?.ok!==true||typeof data.id!=='string') return {error:'LIVE wager service returned an invalid mutation response'}
      return data
    } catch(e:any) {return {error:'LIVE wager service unavailable: '+String(e?.message||e)}}
    finally {clearTimeout(timeout)}
  })
  ipcMain.handle('dev-bets:request', async (_e, request: {method:string;bets?:unknown[];revision?:number;confirm?:string}) => {
    if (!testEnvironment) return {error:'TEST database is unavailable in LIVE mode'}
    if (!devAccountToken) return {error:'Sign in to DEV before syncing bets'}
    const method=String(request?.method||'')
    if(!['GET','PUT','DELETE'].includes(method))return {error:'Invalid DEV bet operation'}
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000)
    try {
      const response=await fetch('https://nhl-tracker-vercel-api.vercel.app/api/dev-bets',{
        method,cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:`Bearer ${devAccountToken}`,...(method==='DELETE'?{'X-Dev-Confirm':String(request.confirm||'')}:{})},
        ...(method==='PUT'?{body:JSON.stringify({bets:request.bets,revision:request.revision})}:{})
      })
      const data:any=await response.json()
      return response.ok?data:{error:String(data.error||`DEV bet service: ${response.status}`),revision:data.revision}
    }catch(e:any){return {error:'DEV bet server unavailable: '+String(e?.message||e)}}
    finally{clearTimeout(timeout)}
  })
  ipcMain.handle('registry:players', async () => {
    const token = process.env.NHL_READ_TOKEN
    if (!token || token.length < 32) return { available:false, players:[] }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const response = await fetch('https://nhl-tracker-vercel-api.vercel.app/api/players', {
        headers: { Authorization: `Bearer ${token}`, Accept:'application/json' },
        signal:controller.signal, cache:'no-store'
      })
      if (!response.ok) throw new Error(`Registry request failed: ${response.status}`)
      const body:any = await response.json()
      if (body?.environment !== 'development' || body?.readOnly !== true ||
          !Array.isArray(body?.players) || body.players.length > 3000)
        throw new Error('Unexpected registry response')
      return { available:true, players:body.players }
    } catch (error:any) {
      console.warn('DEV player registry unavailable; keeping local cache:',error?.message)
      return { available:false, players:[] }
    } finally { clearTimeout(timeout) }
  })

  ipcMain.handle('nhl:standings', async () => nhlJson('/standings/now'))
  ipcMain.handle('nhl:clubStats', async (_e, team: string) => nhlJson(`/club-stats/${encodeURIComponent(team)}/now`))
  ipcMain.handle('stats:confidenceTeams', async (_e,date:string,force:boolean=false)=>fetchConfidenceTeamStats(date,force))
  ipcMain.handle('stats:teamOpportunities', async (_e,date:string,force:boolean=false)=>fetchTeamOpportunityStats(date,force))
  ipcMain.handle('dfo:startingGoalies', async (_e,date:string,force:boolean=false)=>fetchDfoStartingGoalies(date,force))
  ipcMain.handle('dfo:lines', async (_e, team: string) => dfoLines(team))
  ipcMain.handle('dfo:playerStats', async (_e, team: string, names: string[]) => dfoPlayerStats(team,names))
  ipcMain.handle('dfo:goalieToi', async (_e, team: string, names: string[]) => goalieAverageToi(team,names))
  ipcMain.handle('app:notify', async (_e, payload: { title: string; body: string }) => { if (Notification.isSupported()) new Notification({ title: payload.title, body: payload.body, silent: true }).show(); return true })

  // electron-updater owns check, download verification, install and restart.
  registerAppUpdater()

  ipcMain.handle('app:openUpdateUrl', async (_e, url: string) => {
    const target = String(url || '')
    if (!/^https:\/\/github\.com\/StankyFangers\/NHL-Tracker(?:\/|$)/i.test(target)) throw new Error('Blocked update URL')
    await shell.openExternal(target)
    return true
  })

  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
