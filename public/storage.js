export const livePhases = new Set(['lobby','write','wait','reveal']);
const lastRoomKey = 'paper.lastRoom';
export function storedName(){
  try{return localStorage.getItem('paper.nickname')||''}catch{return ''}
}
export function storeName(name){
  try{localStorage.setItem('paper.nickname',name)}catch{}
}
export function rememberRoom(s,roomId) {
  try {
    if(livePhases.has(s.phase) || s.phase==='done' || s.phase==='stopped') localStorage.setItem(lastRoomKey,roomId);
    else if(localStorage.getItem(lastRoomKey)===roomId) localStorage.removeItem(lastRoomKey);
  } catch {}
}
function draftKey(s,roomId){return 'paper:'+roomId+':'+s.game+':'+s.round}
export function draft(roomId,op,s,value) {
  try { const key=draftKey(s,roomId); if(op==='get')return sessionStorage.getItem(key)||''; if(op==='set')sessionStorage.setItem(key,value);else sessionStorage.removeItem(key); } catch {}
  return '';
}

export function lastRoom(){
  try { return localStorage.getItem(lastRoomKey); } catch { return null; }
}

export function soundEnabled(){
  try { return localStorage.getItem('paper.sound') !== 'off'; } catch { return true; }
}

export function storeSound(enabled){
  try { localStorage.setItem('paper.sound',enabled?'on':'off'); } catch {}
}
