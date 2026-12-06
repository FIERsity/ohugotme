import { randomUUID } from 'node:crypto';

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const conflict = message => { throw new GameError(409, message); };
const newRound = () => ({ words: [null, null], votes: [false, false] });
const revealed = round => round.words.every(word => word !== null);
function newGame() {
  return { game: randomUUID(), positions: [0, 0], rounds: [newRound()], ended: false, stoppedBy: null, again: [false, false] };
}
export function createRoom(owner) {
  return { players: [owner], version: 1, ...newGame() };
}
export function change(room, player, action, body) {
  const seat = room.players.indexOf(player);
  if (room.closed) conflict('这个房间已取消');
  if (action === 'join') {
    if (seat >= 0) return;
    if (room.players.length === 2) conflict('房间已经有两个人了');
    room.players.push(player);
    return;
  }
  if (seat < 0) throw new GameError(403, '请先加入房间');
  if (action === 'cancel') {
    if (room.players.length !== 1 || body.game !== room.game) conflict('房间有新进展，已更新画面');
    room.closed = true;
    return;
  }
  if (room.players.length < 2) conflict('等朋友加入后再开始');
  const index = room.positions[seat];
  if (body.game !== room.game || body.round !== index + 1) conflict('房间有新进展，已更新画面');
  if ((action === 'again' || action === 'unready') && room.ended) {
    room.again[seat] = action === 'again';
    if (room.again.every(Boolean)) Object.assign(room, newGame());
    return;
  }
  if (room.ended) conflict('这一局已经结束了');
  const round = room.rounds[index];
  switch (action) {
    case 'stop': {
      room.ended = true;
      room.stoppedBy = seat;
      for (const pending of room.rounds) {
        if (!revealed(pending)) pending.words = [null, null];
      }
      break;
    }
    case 'submit': {
      if (typeof body.word !== 'string' || !body.word.trim()) throw new GameError(400, '先写下你想到的词');
      if (round.words[seat] !== null && round.words[seat] !== body.word) conflict('这张纸条已经写好了');
      round.words[seat] = body.word;
      if (revealed(round) && round.words[0].trim() === round.words[1].trim()) room.ended = true;
      break;
    }
    case 'agree':
    case 'unvote': {
      if (!revealed(round) || room.positions[1 - seat] !== index) conflict('对方已经进入下一轮');
      round.votes[seat] = action === 'agree';
      if (round.votes.every(Boolean)) room.ended = true;
      break;
    }
    case 'next': {
      if (!revealed(round)) conflict('等双方揭晓后再继续');
      round.votes = [false, false];
      room.positions[seat] += 1;
      room.rounds[index + 1] ??= newRound();
      break;
    }
    default: throw new GameError(400, '无法识别这个操作');
  }
}
export function view(room, player) {
  if (room.closed) return { phase: 'closed', version: room.version };
  const seat = room.players.indexOf(player);
  if (seat < 0) return { phase: room.players.length === 2 ? 'full' : 'invite' };
  if (room.players.length === 1) return { phase: 'lobby', seat, game: room.game, version: room.version };
  const index = room.positions[seat];
  const record = (r, i) => ({round:i+1, own:r.words[seat], other:r.words[1-seat]});
  if (Number.isInteger(room.stoppedBy)) {
    return {
      phase:'stopped', seat, game:room.game, version:room.version, round:index+1,
      byYou:room.stoppedBy === seat, again:room.again[seat], otherAgain:room.again[1-seat],
      history:room.rounds.filter(revealed).map(record).reverse()
    };
  }
  const round = room.rounds[index];
  const open = revealed(round);
  return {
    phase: room.ended ? 'done' : open ? 'reveal' : round.words[seat] !== null ? 'wait' : 'write',
    version: room.version, seat, game: room.game, round: index + 1,
    own: round.words[seat], other: open ? round.words[1 - seat] : null,
    otherReady: round.words[1 - seat] !== null, otherAhead: room.positions[1 - seat] > index,
    otherBehind: room.positions[1 - seat] < index,
    voted: round.votes[seat], otherVoted: round.votes[1 - seat],
    again: room.again[seat], otherAgain: room.again[1 - seat],
    history: room.rounds.slice(0, index).map(record).reverse()
  };
}
