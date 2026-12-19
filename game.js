import {randomUUID} from 'node:crypto';
import {emoji} from './public/emoji.js';
import {pets} from './public/animals.js';
import {validText, topicLimit, wordLimit} from './public/text.js';

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const conflict = message => { throw new GameError(409, message); };
const seats=[0,1,2,3];
const filled = (count,value) => Array(count).fill(value);
const newRound = count => ({words:filled(count,null), votes:filled(count,false)});
const revealed = round => round.words.every(word => word !== null);
function newGame(count) {
  return {game:randomUUID(), positions:filled(count,0), rounds:[newRound(count)], ended:false,
    startedAt:Date.now(), endedAt:null, stoppedBy:null, again:filled(count,false), readyUntil:filled(count,0)};
}
function finish(room) {
  room.ended=true;
  room.endedAt=Date.now();
}
function settings({topic='',noRepeat=false}) {
  if(!validText(topic,topicLimit)||typeof noRepeat!=='boolean')
    throw new GameError(400,`主题最多写 ${topicLimit} 个字，请勿换行`);
  return {topic:topic.trim(),noRepeat};
}
function nickname(value='') {
  if(typeof value!=='string' || value.trim().length>32 || /[\u0000-\u001f\u007f]/u.test(value))
    throw new GameError(400,'昵称请使用 32 个字符以内的单行文字');
  return value.trim();
}
function newLobby(count){
  return {...newGame(count),started:false,startedAt:null,rules:settings({})};
}
export function createRoom(owner,name) {
  return {players:[owner], names:[nickname(name)], colors:[0], animals:[0], version:1, ...newLobby(1)};
}
export function restoreRoom(room) {
  // Original two-person rooms began automatically when the second player joined.
  room.started ??= room.players.length>1;
  room.names ??= filled(room.players.length,'');
  room.colors ??= room.players.map((_,i)=>i);
  // Older rooms used one index for both the seat and its animal.
  room.animals ??= room.colors.slice();
  room.rules ??= settings({});
  room.readyUntil ??= filled(room.players.length,0);
  return room;
}

// Votes survive a brief reconnect. The final vote still requires an online table.
export const voteLifetime = 120_000;
export function expireVotes(room, away, now = Date.now()) {
  if (!room.ended) return false;
  let changed = false;
  for (const [seat, voted] of room.again.entries()) {
    if (voted && (room.readyUntil[seat] <= now || away.includes(seat))) {
      room.again[seat] = false;
      room.readyUntil[seat] = 0;
      changed = true;
    }
  }
  return changed;
}

// Room reactions are independent of each player's current round. A targeted
// reaction still requires a public note in the sender's own round.
export function reaction(room, player, body) {
  const sender=room.players.indexOf(player);
  if(sender<0)throw new GameError(403,'请先加入房间');
  const {game,round,target,code}=body;
  if(room.closed || game!==room.game)conflict('房间有新进展，已更新画面');
  if(!emoji.some(item=>item.code===code))throw new GameError(400,'请选择表情');
  if(target==='room'){
    const event={game,sender,target,code};
    // Lobby seats can be reassigned while a reaction is in transit.
    if(!room.started)event.lobbyVersion=room.version;
    return event;
  }
  if(!room.started || round!==room.positions[sender]+1 ||
    Number.isInteger(room.stoppedBy) || !revealed(room.rounds[round-1]))conflict('这轮纸条已收起');
  const validTarget=room.ended ? target===-1 : Number.isInteger(target)&&target>=0&&target<room.players.length;
  if(!validTarget)throw new GameError(400,'请选择纸条');
  return {game,round,sender,target,code};
}
export function change(room, player, action, body, offline = []) {
  const seat=room.players.indexOf(player), count=room.players.length;
  if(room.closed)conflict('这个房间已取消');
  if(action==='join'){
    if(seat>=0)return false;
    if(room.ended)conflict('这局已经结束了');
    if(room.started)conflict('这局已经开始了');
    if(count>=4)conflict('四个座位都坐满了');
    const name=nickname(body.name);
    const color=seats.find(c=>!room.colors.includes(c));
    room.colors.push(color);
    room.animals.push(room.animals.includes(color)?pets.findIndex((_,i)=>!room.animals.includes(i)):color);
    room.names.push(name);
    room.players.push(player);
    return;
  }
  if(seat<0)throw new GameError(403,'请先加入房间');
  if(body.game!==room.game)conflict('房间有新进展，已更新画面');
  if(!room.started){
    switch(action){
      case 'name': {
        const name=nickname(body.name);
        // Older clients select a seat color. The new picker only changes the animal.
        const legacy=body.animal===undefined && body.color!==undefined;
        const animal=legacy?body.color:body.animal===undefined?room.animals[seat]:body.animal;
        if(!Number.isInteger(animal)||!pets[animal]||(legacy&&!seats.includes(animal)))
          throw new GameError(400,'选一只小动物吧');
        if(room.animals[seat]===animal && room.names[seat]===name)return false;
        if(room.animals[seat]!==animal && room.animals.includes(animal))conflict('这只小动物刚被选走，换一只吧');
        if(legacy && !room.colors.includes(animal))room.colors[seat]=animal;
        room.animals[seat]=animal;
        room.names[seat]=name;
        return;
      }
      case 'leave':
        if(seat===0)conflict('房主可以取消房间');
        for(const list of [room.players,room.names,room.colors,room.animals])list.splice(seat,1);
        return;
      case 'cancel':
      case 'settings':
      case 'start':
        if(seat!==0)throw new GameError(403,'只有房主可以操作');
        if(action==='cancel'){room.closed=true;return}
        if(action==='settings'){
          const rules=settings(body);
          if(rules.topic===room.rules.topic && rules.noRepeat===room.rules.noRepeat)return false;
          room.rules=rules;
          return;
        }
        if(count<2)conflict('至少需要两个人才能开始');
        Object.assign(room,newGame(count),{started:true});
        return;
      default: conflict('等房主开始游戏');
    }
  }
  const index=room.positions[seat];
  if(body.round!==index+1)conflict('房间有新进展，已更新画面');
  if((action==='again'||action==='unready') && room.ended){
    const expired=expireVotes(room,[]);
    const ready=action==='again';
    if(room.again[seat]===ready)return expired;
    room.again[seat]=ready;
    room.readyUntil[seat]=ready ? Date.now()+voteLifetime : 0;
    if(room.again.every(Boolean)){
      if(offline.length)expireVotes(room,offline);
      else Object.assign(room,newLobby(count));
    }
    return;
  }
  const round=room.rounds[index];
  // A lost response can be retried after the last submission ended the game.
  if(action==='submit' && typeof body.word==='string' && round.words[seat]===body.word)return false;
  if(room.ended)conflict('这一局已经结束了');
  switch(action){
    case 'stop':
      finish(room);room.stoppedBy=seat;
      for(const pending of room.rounds)if(!revealed(pending))pending.words.fill(null);
      return;
    case 'submit':
      if(typeof body.word!=='string'||!body.word.trim())throw new GameError(400,'先写下你想到的词');
      if(!validText(body.word,wordLimit))throw new GameError(400,`纸条最多写 ${wordLimit} 个字，请勿换行`);
      if(round.words[seat]!==null && round.words[seat]!==body.word)conflict('这张纸条已经写好了');
      if(room.rules.noRepeat && room.rounds.slice(0,index).some(r=>r.words.some(word=>word.trim()===body.word.trim())))
        throw new GameError(400,'前几轮已经写过这个词了，换一个试试');
      round.words[seat]=body.word;
      if(revealed(round) && round.words.every(word=>word.trim()===round.words[0].trim()))finish(room);
      return;
    case 'agree':
    case 'unvote':
      if(!revealed(round)||room.positions.some(p=>p!==index))conflict('已经有人进入下一轮');
      if(round.votes[seat]===(action==='agree'))return false;
      round.votes[seat]=action==='agree';
      if(round.votes.every(Boolean))finish(room);
      return;
    case 'next':
      if(!revealed(round))conflict('等所有人揭晓后再继续');
      round.votes.fill(false);room.positions[seat]++;
      room.rounds[index+1]??=newRound(count);
      return;
    default: throw new GameError(400,'无法识别这个操作');
  }
}
export function view(room,player,from=0){
  const seat=room.players.indexOf(player);
  if(room.closed)return {phase:'closed',version:room.version};
  if(seat<0){
    const phase=room.ended?'finished':room.started?'locked':room.players.length===4?'full':'invite';
    return {phase,version:room.version};
  }
  const members=room.names.map((name,i)=>({
    name:name||pets[room.animals[i]].name, color:room.colors[i], animal:room.animals[i]
  }));
  const base={seat,members,game:room.game,version:room.version,rules:room.rules};
  if(!room.started)return {...base,phase:'lobby',code:room.code,ownName:room.names[seat]};
  const index=room.positions[seat], round=room.rounds[index];
  const stopped=Number.isInteger(room.stoppedBy), open=revealed(round);
  const phase=stopped?'stopped':room.ended?'done':open?'reveal':round.words[seat]!==null?'wait':'write';
  // Only the last round can be incomplete, including when players advance separately.
  const total=room.ended ? room.rounds.length-Number(!revealed(room.rounds.at(-1))) : index;
  const records=room.rounds.slice(from,total);
  return {
    ...base,phase,round:index+1,stoppedBy:room.stoppedBy,
    elapsedMs:room.startedAt && (!room.ended || room.endedAt) ? Math.max(0,(room.endedAt ?? Date.now())-room.startedAt) : null,
    words:round.words.map((word,i)=>!stopped && (open||i===seat)?word:null),
    ready:round.words.map(word=>word!==null),positions:room.positions.slice(),
    votes:round.votes.slice(),again:room.again[seat],rematchVotes:room.again.slice(),
    history:records.map((r,i)=>({round:from+i+1,words:r.words.slice()})).reverse()
  };
}
