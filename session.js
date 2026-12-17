import {randomBytes} from 'node:crypto';
import {GameError, view} from './game.js';

export const presenceWindow = 15_000;
const reactionLifetime = 6000;
export const maxStreamsPerPlayer = 6;
export function cursor(params) {
  if (!params.has('version')) return null;
  return {
    version: Number(params.get('version')),
    game: params.get('game'),
    history: Number(params.get('history'))
  };
}

export class RoomSession {
  seen = new Map();
  disconnected = new Set();
  reactions = [];

  touch(player) {
    this.seen.set(player, Date.now());
    this.disconnected.delete(player);
  }

  absent(room, grace = false) {
    const now = Date.now();
    return room.players.flatMap((player, i) => {
      if (this.connected(player)) return [];
      const elapsed = now - (this.seen.get(player) || 0);
      if (elapsed >= presenceWindow || (!grace && this.disconnected.has(player))) return [i];
      return [];
    });
  }

  prune(room) {
    this.reactions = this.reactions.filter(event =>
      event.game === room.game && Date.now() - event.time < reactionLifetime);
    for (const player of this.seen.keys()) {
      if (!room.players.includes(player)) {
        this.seen.delete(player);
        this.disconnected.delete(player);
      }
    }
  }

  recordReaction(room, event) {
    this.prune(room);
    const now = Date.now();
    if (this.reactions.some(item => item.sender === event.sender && now - item.time < 600)) {
      throw new GameError(429, '慢一点，等表情发出去吧');
    }
    event.time = now;
    event.id = randomBytes(9).toString('base64url');
    this.reactions.push(event);
    return event;
  }

  state(room, player, known) {
    if (room.closed || !room.players.includes(player)) return view(room, player);
    const offline = this.absent(room);
    const transient = {offline};
    const events = this.reactions.filter(r => r.game === room.game && Date.now() - r.time < reactionLifetime);
    if (events.length) transient.reactions = events;
    const sameGame = known?.game === room.game;
    if (sameGame && known.version === room.version) {
      return {version: room.version, unchanged: true, ...transient};
    }
    const from = sameGame && Number.isSafeInteger(known.history) && known.history > 0 &&
      known.history <= room.rounds.length ? known.history : 0;
    const state = view(room, player, from);
    if (from) state.historyFrom = from;
    return Object.assign(state, transient);
  }

}
