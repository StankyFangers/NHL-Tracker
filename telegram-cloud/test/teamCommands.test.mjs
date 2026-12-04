import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker, {parseCmd,qualifyingForwardCombos} from '../src/worker.mjs'

test('team abbreviation alone returns both status and combos',()=>{
 assert.deepEqual(parseCmd('TBL'),{type:'TEAM',team:'TBL',detail:'BOTH'})
 assert.deepEqual(parseCmd('tbl'),{type:'TEAM',team:'TBL',detail:'BOTH'})
})
test('team abbreviation Status and Combos return their respective modes',()=>{
 assert.deepEqual(parseCmd('TBL Status'),{type:'TEAM',team:'TBL',detail:'STATUS'})
 assert.deepEqual(parseCmd('tbl combos'),{type:'TEAM',team:'TBL',detail:'COMBOS'})
 assert.deepEqual(parseCmd('  /TBL    Combos  '),{type:'TEAM',team:'TBL',detail:'COMBOS'})
 assert.equal(parseCmd('TBL nonsense').type,'HELP')
})
test('global status and established commands are preserved',()=>{
 assert.deepEqual(parseCmd('Status'),{type:'STATUS'})
 assert.deepEqual(parseCmd('Ping'),{type:'PING'})
 assert.deepEqual(parseCmd('Next'),{type:'NEXT'})
 assert.deepEqual(parseCmd('CAR'),{type:'TEAM',team:'CAR',detail:'BOTH'})
})
test('qualifying forwards must share same line and power-play unit',()=>{
 const snapshot={
  'Forward lines':['A, B, C','D, E, F','G, H, I','J, K, L'],
  'Defensive pairs':['M, N','O, P','Q, R'],
  PP1:['A, B, C, D, X'],PP2:['E, F, G, H, Y']
 }
 assert.deepEqual(qualifyingForwardCombos(snapshot),[
  {line:'FL1',unit:'PP1',players:['A','B','C']},
  {line:'FL2',unit:'PP2',players:['E','F']},
  {line:'FL3',unit:'PP2',players:['G','H']}
 ])
})
test('one-player overlap and absent lineup produce no combos',()=>{
 assert.deepEqual(qualifyingForwardCombos(null),[])
 assert.deepEqual(qualifyingForwardCombos({'Forward lines':['A, B, C'],PP1:['A, D, E, F, G'],PP2:['B, H, I, J, K']}),[])
})

test('manual team lookups cannot change cron confirmation baselines',()=>{
 const source=readFileSync(new URL('../src/worker.mjs',import.meta.url),'utf8');
 const segment=source.split('async function refreshOnDemand(')[1].split('export function parseCmd(')[0];
 assert.ok(segment.includes('parseLineStatus(html,date)'));
 assert.ok(segment.includes('parseLineSnapshot(html)'));
 assert.doesNotMatch(segment,/INSERT INTO line_status|UPDATE line_status|await queue\(/);
})

test('Alerts diagnostic command is available without changing the baseline',()=>{
 assert.deepEqual(parseCmd('Alerts'),{type:'ALERTS'});
 assert.deepEqual(parseCmd('/alerts'),{type:'ALERTS'});
 const source=readFileSync(new URL('../src/worker.mjs',import.meta.url),'utf8');
 assert.match(source,/subscription\.enabled===1/);
 assert.match(source,/Last scheduled team check:/);
});
test('first confirmed observation triggers a notification and avoids repeated confirmations',()=>{
 const source=readFileSync(new URL('../src/worker.mjs',import.meta.url),'utf8');
 assert.match(source,/fresh\.status==='CONFIRMED'&&old\?\.status!=='CONFIRMED'/);
 assert.match(source,/keyTeam\(date,team\)/);
});

test('slate and next combo commands filter team status and preserve the next start slot',async t=>{
 const now=Date.now();
 const game=(offset,away,home)=>({
  startTimeUTC:new Date(now+offset*60000).toISOString(),
  awayTeam:{abbrev:away},homeTeam:{abbrev:home}
 });
 const schedule={games:[game(-60,'BOS','BUF'),game(30,'SJS','NYR'),game(30,'TOR','OTT'),game(60,'TBL','FLA')]};
 const names=letters=>[...letters].map(name=>'<a href="/players/'+name+'">'+name+'</a>').join('');
 const lineup='<h2>Forwards</h2>'+names('ABCDEFGHIJKL')+
  '<h2>Defensive Pairings</h2>'+names('MNOPQR')+
  '<h2>1st Powerplay Unit</h2>'+names('ABCXY')+
  '<h2>2nd Powerplay Unit</h2>'+names('DEFXY')+'<h2>1st Penalty Kill Unit</h2>';
 const replies=[];
 let confirmedNext=true;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(url.includes('api-web.nhle.com'))return Response.json(schedule);
  if(url.includes('dailyfaceoff.com')){
   if(url.includes('ottawa-senators'))return new Response(lineup);
   const confirmed=url.includes('boston-bruins')||url.includes('tampa-bay-lightning')||
    (confirmedNext&&url.includes('new-york-rangers'));
   const source=confirmed?'Beat Reporter':'DFO Projections';
   return new Response('Last updated: '+new Date(now).toISOString()+' Source: <a href="/source">'+source+'</a>'+lineup);
  }
  replies.push(JSON.parse(options.body).text);
  return Response.json({ok:true});
 });
 const env={TELEGRAM_WEBHOOK_SECRET:'test',DB:{prepare:()=>({bind:()=>({first:async()=>({account_key:'test'})})})}};
 async function send(text){
  replies.length=0;
  let task;
  await worker.fetch(new Request('https://example.test/telegram',{
   method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test'},
   body:JSON.stringify({message:{chat:{id:1,type:'private'},text}})
  }),env,{waitUntil:promise=>{task=promise}});
  await task;
  assert.ok(replies.length);
  return replies.join('\n\n');
 }
 const slate=await send('Combos');
 assert.match(slate,/BOS - .* - Confirmed\nA \+ B \+ C/);
 assert.match(slate,/SJS - .* - Projected/);
 assert.match(slate,/TBL - .* - Confirmed/);
 assert.doesNotMatch(slate,/OTT -/);
 const confirmed=await send('Confirmed Combos');
 assert.match(confirmed,/NYR - .* - Confirmed/);
 assert.doesNotMatch(confirmed,/Projected|OTT -/);
 const next=await send('Next Combos');
 for(const team of ['SJS','NYR','TOR'])assert.match(next,new RegExp(team+' -'));
 assert.doesNotMatch(next,/BOS -|TBL -|OTT -/);
 const nextConfirmed=await send('/next_confirmed_combos');
 assert.match(nextConfirmed,/NYR - .* - Confirmed/);
 assert.doesNotMatch(nextConfirmed,/SJS -|TOR -|TBL -/);
 confirmedNext=false;
 assert.match(await send('Next Confirmed Combos'),/^No confirmed combos available at .* ET\.$/);
 assert.match(await send('Help'),/Next Confirmed Combos — confirmed combos at the next puck drop/);
});
