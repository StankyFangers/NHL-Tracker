import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('nhlTracker', {
  kalshiSettings: () => ipcRenderer.invoke('kalshi:settings'),
  kalshiChoosePem: () => ipcRenderer.invoke('kalshi:choose-pem'),
  kalshiSave: (id:string,path:string) => ipcRenderer.invoke('kalshi:save',id,path),
  kalshiDisconnect: () => ipcRenderer.invoke('kalshi:disconnect'),
  kalshiCheck: () => ipcRenderer.invoke('kalshi:check'),
  kalshiHistory: (from:string) => ipcRenderer.invoke('kalshi:history',from),
  kalshiSyncPreview: () => ipcRenderer.invoke('kalshi:sync-preview'),
  kalshiSyncToday: (date:string) => ipcRenderer.invoke('kalshi:sync-today',date),
  kalshiCancel: () => ipcRenderer.invoke('kalshi:cancel'),
  saveLineComboPdf: (payload: {title:string;subtitle:string;lines:string[]}) => ipcRenderer.invoke('app:saveLineComboPdf',payload),
  score: (date?: string) => ipcRenderer.invoke('nhl:score', date),
  playByPlay: (gameId: number) => ipcRenderer.invoke('nhl:pbp', gameId),
  landing: (gameId: number) => ipcRenderer.invoke('nhl:landing', gameId),
  shiftcharts: (gameId: number) => ipcRenderer.invoke('nhl:shiftcharts', gameId),
  goalieTiers: (requests:{gameId?:number;team:string;date:string;name?:string}[]):Promise<({l5:{gaa:string|null;savePct:string|null};season:{gaa:string|null;savePct:string|null};poolSize:number}|null)[]> =>
    ipcRenderer.invoke('nhl:goalieTiers',requests),
  historicalGoalieForm: (gameId:number,team:string,date:string):Promise<{gaa:number|null;savePct:number|null}|null> =>
    ipcRenderer.invoke('nhl:historicalGoalieForm',gameId,team,date),
  boxscore: (gameId: number) => ipcRenderer.invoke('nhl:boxscore', gameId),
  roster: (team: string) => ipcRenderer.invoke('nhl:roster', team),
  playerSearch: (query: string) => ipcRenderer.invoke('nhl:playerSearch', query),
  playerById: (id: number) => ipcRenderer.invoke('nhl:playerById', id),
  devBetsRequest: (payload: {method:'GET'|'PUT'|'DELETE';bets?:unknown[];revision?:number;confirm?:string}) => ipcRenderer.invoke('dev-bets:request', payload),
  telegramOpenLink: (url:string) => ipcRenderer.invoke('telegram:open-link',url),
  telegramAccountRequest: (payload: {action:string;preferences?:unknown;date?:string;teams?:string[]}) => ipcRenderer.invoke('telegram-account:request',payload),
  liveAccountRequest: (payload: {action:string;username?:string;email?:string;login?:string;password?:string}) => ipcRenderer.invoke('live-account:request', payload),
  livePlayersRequest: (payload: {method:'GET'|'POST';id?:number;name?:string;team?:string}) => ipcRenderer.invoke('live-players:request', payload),
  liveChat: (request:{head?:boolean;after?:string;body?:string;nonce?:string})=>ipcRenderer.invoke('live-chat:request',request),
  liveWagersRequest: (payload: {method:'GET'|'POST'|'PATCH'|'DELETE';limit?:number;cursor?:string;id?:string;expectedUpdatedAt?:string;wager?:unknown;source?:'manual'|'kalshi'|'import';sourceExternalId?:string|null}) => ipcRenderer.invoke('live-wagers:request', payload),
  devAccountRequest: (payload: {action:string;username?:string;email?:string;login?:string;password?:string;setupKey?:string}) => ipcRenderer.invoke('dev-account:request', payload),
  registryPlayers: () => ipcRenderer.invoke('registry:players'),
  standings: () => ipcRenderer.invoke('nhl:standings'),
  clubStats: (team: string) => ipcRenderer.invoke('nhl:clubStats', team),
  confidenceTeamStats: (date:string,force=false) => ipcRenderer.invoke('stats:confidenceTeams',date,force),
  teamOpportunityStats: (date:string,force=false) => ipcRenderer.invoke('stats:teamOpportunities',date,force),
  dfoStartingGoalies: (date:string,force=false) => ipcRenderer.invoke('dfo:startingGoalies',date,force),
  dfoLines: (team: string) => ipcRenderer.invoke('dfo:lines', team),
  dfoPlayerStats: (team: string, names: string[]) => ipcRenderer.invoke('dfo:playerStats', team, names),
  dfoGoalieToi: (team: string, names: string[]) => ipcRenderer.invoke('dfo:goalieToi', team, names),
  notify: (title: string, body: string) => ipcRenderer.invoke('app:notify', { title, body }),
  lastUpdateResult: () => ipcRenderer.invoke('app:lastUpdateResult'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  cancelUpdate: () => ipcRenderer.invoke('app:cancelUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  onUpdateProgress: (callback:(value:any)=>void) => {
    const listener=(_event:Electron.IpcRendererEvent,value:any)=>callback(value)
    ipcRenderer.on('app:update-progress',listener)
    return ()=>ipcRenderer.removeListener('app:update-progress',listener)
  },
  updateInfo: () => ipcRenderer.invoke('app:updateInfo'),
  openUpdateUrl: (url: string) => ipcRenderer.invoke('app:openUpdateUrl', url)
})
