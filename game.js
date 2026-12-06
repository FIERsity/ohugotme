import {randomUUID} from 'node:crypto';

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const conflict = message => { throw new GameError(409, message); };
const filled = (count,value) => Array(count).fill(value);
const newRound = count => ({words:filled(count,null), votes:filled(count,false)});
const revealed = round => round.words.every(word => word !== null);
function newGame(count) {
  return {game:randomUUID(), positions:filled(count,0), rounds:[newRound(count)], ended:false, stoppedBy:null, again:filled(count,false)};
}
function nickname(value='') {
  if(typeof value!=='string' || value.trim().length>32 || /[\u0000-\u001f\u007f]/u.test(value))
    throw new GameError(400,'昵称请使用 32 个字符以内的单行文字');
  return value.trim();
}
export function createRoom(owner,name) {
  return {players:[owner], names:[nickname(name)], colors:[0], started:false, version:1, ...newGame(1)};
}
export function restoreRoom(room) {
  // Original two-person rooms began automatically when the second player joined.
  room.started ??= room.players.length>1;
  room.names ??= filled(room.players.length,'');
  room.colors ??= room.players.map((_,i)=>i);
  return room;
}
export function change(room, player, action, body) {
  const seat=room.players.indexOf(player), count=room.players.length;
  if(room.closed)conflict('这个房间已取消');
  if(action==='join'){
    if(seat>=0)return;
    if(room.ended)conflict('这局已经结束了');
    if(room.started)conflict('这局已经开始了');
    if(count>=4)conflict('四个座位都坐满了');
    const name=nickname(body.name);
    room.colors.push([0,1,2,3].find(color=>!room.colors.includes(color)));
    room.names.push(name);
    room.players.push(player);
    return;
  }
  if(seat<0)throw new GameError(403,'请先加入房间');
  if(body.game!==room.game)conflict('房间有新进展，已更新画面');
  if(!room.started){
    switch(action){
      case 'name': room.names[seat]=nickname(body.name);return;
      case 'leave':
        if(seat===0)conflict('房主可以取消房间');
        for(const list of [room.players,room.names,room.colors])list.splice(seat,1);
        return;
      case 'cancel':
      case 'start':
        if(seat!==0)throw new GameError(403,'只有房主可以操作');
        if(action==='cancel'){room.closed=true;return}
        if(count<2)conflict('至少需要两个人才能开始');
        Object.assign(room,newGame(count),{started:true});
        return;
      default: conflict('等房主开始游戏');
    }
  }
  const index=room.positions[seat];
  if(body.round!==index+1)conflict('房间有新进展，已更新画面');
  if((action==='again'||action==='unready') && room.ended){
    room.again[seat]=action==='again';
    if(room.again.every(Boolean))Object.assign(room,newGame(count));
    return;
  }
  if(room.ended)conflict('这一局已经结束了');
  const round=room.rounds[index];
  switch(action){
    case 'stop':
      room.ended=true;room.stoppedBy=seat;
      for(const pending of room.rounds)if(!revealed(pending))pending.words.fill(null);
      return;
    case 'submit':
      if(typeof body.word!=='string'||!body.word.trim())throw new GameError(400,'先写下你想到的词');
      if(round.words[seat]!==null && round.words[seat]!==body.word)conflict('这张纸条已经写好了');
      round.words[seat]=body.word;
      if(revealed(round) && round.words.every(word=>word.trim()===round.words[0].trim()))room.ended=true;
      return;
    case 'agree':
    case 'unvote':
      if(!revealed(round)||room.positions.some(p=>p!==index))conflict('已经有人进入下一轮');
      round.votes[seat]=action==='agree';
      if(round.votes.every(Boolean))room.ended=true;
      return;
    case 'next':
      if(!revealed(round))conflict('等所有人揭晓后再继续');
      round.votes.fill(false);room.positions[seat]++;
      room.rounds[index+1]??=newRound(count);
      return;
    default: throw new GameError(400,'无法识别这个操作');
  }
}
export function view(room,player){
  const seat=room.players.indexOf(player);
  if(room.closed)return {phase:'closed',version:room.version};
  if(seat<0){
    const phase=room.ended?'finished':room.started?'locked':room.players.length===4?'full':'invite';
    return {phase,version:room.version};
  }
  const members=room.names.map((name,i)=>({name:name||'玩家'+(room.colors[i]+1),color:room.colors[i]}));
  const base={seat,members,game:room.game,version:room.version};
  if(!room.started)return {...base,phase:'lobby',code:room.code};
  const index=room.positions[seat], round=room.rounds[index];
  const stopped=Number.isInteger(room.stoppedBy), open=revealed(round);
  const phase=stopped?'stopped':room.ended?'done':open?'reveal':round.words[seat]!==null?'wait':'write';
  const records=room.ended?room.rounds.filter(revealed):room.rounds.slice(0,index);
  return {
    ...base,phase,round:index+1,stoppedBy:room.stoppedBy,
    words:round.words.map((word,i)=>!stopped && (open||i===seat)?word:null),
    ready:round.words.map(word=>word!==null),positions:room.positions.slice(),
    votes:round.votes.slice(),again:room.again[seat],rematchVotes:room.again.slice(),
    history:records.map((r,i)=>({round:i+1,words:r.words.slice()})).reverse()
  };
}
